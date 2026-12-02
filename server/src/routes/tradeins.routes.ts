import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  approveTradeIn,
  approveTradeInResale,
  cancelTradeIn,
  createTradeIn,
  getTradeInById,
  listTradeIns,
  purchaseTradeIn,
} from '../services/tradeins.service.js';
import type { CreateTradeInInput } from '../services/tradeins.service.js';

const router = Router();

function parsePositiveInt(val: unknown, fallback: number): number {
  const n = Number.parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

router.get(
  '/',
  requireToken,
  requirePermission(['tradeins:inspect', 'tradeins:approve', 'tradeins:purchase', 'orders:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listTradeIns({
        page: parsePositiveInt(req.query.page, 1),
        limit: parsePositiveInt(req.query.limit, 20),
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        origin: typeof req.query.origin === 'string' ? req.query.origin : undefined,
        imei: typeof req.query.imei === 'string' ? req.query.imei : undefined,
        sku: typeof req.query.sku === 'string' ? req.query.sku : undefined,
        branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:id',
  requireToken,
  requirePermission(['tradeins:inspect', 'tradeins:approve', 'tradeins:purchase', 'orders:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getTradeInById(String(req.params.id));
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/',
  requireToken,
  requirePermission('tradeins:inspect'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await createTradeIn(
        (req.body ?? {}) as CreateTradeInInput,
        req.user!,
        req.requestId,
      );
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/approve',
  requireToken,
  requirePermission('tradeins:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await approveTradeIn(
        String(req.params.id),
        (req.body ?? {}) as { approvedPrice?: string | number },
        req.user!,
        req.requestId,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/purchase',
  requireToken,
  requirePermission('tradeins:purchase'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('Idempotency-Key') ?? undefined;
      const result = await purchaseTradeIn(
        String(req.params.id),
        (req.body ?? {}) as { linkedOrderId?: string; notes?: string },
        req.user!,
        idempotencyKey,
        req.requestId,
      );
      if (result.replayed) {
        res.setHeader('X-Idempotent-Replayed', 'true');
      }
      res.status(result.statusCode).json(result.body);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/resale-approve',
  requireToken,
  requirePermission('tradeins:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await approveTradeInResale(
        String(req.params.id),
        (req.body ?? {}) as { resalePrice?: string | number; locationId?: string; notes?: string },
        req.user!,
        req.requestId,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/cancel',
  requireToken,
  requirePermission(['tradeins:inspect', 'tradeins:approve']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await cancelTradeIn(String(req.params.id), req.user!, req.requestId, 'cancelled');
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/reject',
  requireToken,
  requirePermission('tradeins:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await cancelTradeIn(String(req.params.id), req.user!, req.requestId, 'rejected');
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
