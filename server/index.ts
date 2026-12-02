import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { prepareLoginLimit } from './src/config/loginLimit.js';
import { connectDB, disconnectDB } from './src/config/db.js';
import apiRoutes from './src/routes/api.routes.js';
import { getRobotsTxt, getSitemapXml } from './src/controllers/seo.controller.js';
import { requestIdMiddleware } from './src/middlewares/requestId.js';
import { csrfProtection } from './src/middlewares/csrf.js';
import { errorHandler } from './src/middlewares/errorHandler.js';
import { runOutboxBatch, runReservationExpirySweep } from './src/workers/backgroundWorkers.js';

export const app = express();
const PORT = process.env.PORT || 5000;

// 1. Core Security & Ingress
app.use(helmet());
if (process.env.TRUSTED_PROXY_CIDRS) {
  app.set('trust proxy', process.env.TRUSTED_PROXY_CIDRS);
} else if (process.env.VERCEL) {
  app.set('trust proxy', 1);
}

// 2. Request Tracing
app.use(requestIdMiddleware);

// 3. CORS Configuration
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length <= 1 ? (allowedOrigins[0] || 'http://localhost:3000') : allowedOrigins,
    credentials: true,
  }),
);

// 4. Request Parsing (capture rawBody for HMAC webhook signature verification)
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: true }));

// 4b. Lazy DB bootstrap for Vercel Serverless Functions
let serverlessInitPromise: Promise<void> | null = null;
async function ensureServerlessReady(): Promise<void> {
  if (!serverlessInitPromise) {
    serverlessInitPromise = (async () => {
      await connectDB();
      await prepareLoginLimit();
    })().catch((err) => {
      serverlessInitPromise = null;
      throw err;
    });
  }
  await serverlessInitPromise;
}

app.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'AxistPhoneStore API',
    health: '/api/health',
    sitemap: '/sitemap.xml',
    robots: '/robots.txt',
  });
});

app.get('/sitemap.xml', (req, res, next) => {
  if (process.env.VERCEL) {
    void ensureServerlessReady().then(() => getSitemapXml(req, res, next), next);
    return;
  }
  void getSitemapXml(req, res, next);
});

app.get('/robots.txt', (req, res, next) => {
  if (process.env.VERCEL) {
    void ensureServerlessReady().then(() => getRobotsTxt(req, res, next), next);
    return;
  }
  void getRobotsTxt(req, res, next);
});

if (process.env.VERCEL) {
  app.use('/api', (req, _res, next) => {
    void ensureServerlessReady().then(
      () => next(),
      (err) => {
        if (req.path === '/health') {
          next();
          return;
        }
        next(err);
      },
    );
  });
}

// 5. API Routes & CSRF Protection
app.use('/api', csrfProtection);
app.use('/api', apiRoutes);

// 6. Global Error Handling
app.use(errorHandler);

export default app;

// 7. Server Initialization & Graceful Shutdown (skipped on Vercel Serverless)
if (import.meta.main && !process.env.VERCEL) {
  await connectDB();
  await prepareLoginLimit();

  const server = app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });

  const batchSize = Number(process.env.OUTBOX_BATCH_SIZE || 20);
  const workerIntervalMs = Number(process.env.WORKER_INTERVAL_MS || 30_000);
  const workerTimer = setInterval(() => {
    void runReservationExpirySweep(batchSize).catch((err) =>
      console.error('[worker] reservation expiry sweep failed:', err),
    );
    void runOutboxBatch(batchSize).catch((err) =>
      console.error('[worker] outbox batch failed:', err),
    );
  }, workerIntervalMs);

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    clearInterval(workerTimer);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
