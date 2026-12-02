import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { prepareLoginLimit } from './src/config/loginLimit.js';
import { connectDB } from './src/config/db.js';
import apiRoutes from './src/routes/api.routes.js';
import { csrfProtection } from './src/middlewares/csrf.js';
import { errorHandler } from './src/middlewares/errorHandler.js';

export const app = express();
const PORT = process.env.PORT || 5000;

// 1. Core Security & Ingress
app.use(helmet());
if (process.env.TRUSTED_PROXY_CIDRS) app.set('trust proxy', process.env.TRUSTED_PROXY_CIDRS);

// 2. CORS Configuration
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:3000', credentials: true }));

// 3. Request Parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 4. API Routes & CSRF Protection
app.use('/api', csrfProtection);
app.use('/api', apiRoutes);

// 5. Global Error Handling
app.use(errorHandler);

// 6. Server Initialization
if (import.meta.main) {
  await connectDB();
  await prepareLoginLimit();
  app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });
}
