import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  approveReturn,
  createReturn,
  getReturnById,
  inspectReturn,
  listReturns,
  rejectReturn,
} from '../services/returns.service.js';
import type { CreateReturnInput } from '../services/returns.service.js';

const router = Router();

function parsePositiveInt(val: unknown, fallback: number): number {
  const n = Number.parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

router.get(
  '/',
  requireToken,
  requirePermission(['returns:create', 'returns:approve', 'orders:read', 'warranties:manage']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listReturns({
        page: parsePositiveInt(req.query.page, 1),
        limit: parsePositiveInt(req.query.limit, 20),
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
        orderId: typeof req.query.orderId === 'string' ? req.query.orderId : undefined,
        deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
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
  requirePermission(['returns:create', 'returns:approve', 'orders:read', 'warranties:manage']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getReturnById(String(req.params.id));
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/',
  requireToken,
  requirePermission('returns:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await createReturn(
        (req.body ?? {}) as CreateReturnInput,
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
  '/:id/inspect',
  requireToken,
  requirePermission(['warranties:manage', 'returns:create']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await inspectReturn(
        String(req.params.id),
        (req.body ?? {}) as { condition?: string; passed?: unknown; notes?: string },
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
  '/:id/approve',
  requireToken,
  requirePermission('returns:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await approveReturn(
        String(req.params.id),
        (req.body ?? {}) as { approvedRefund?: string | number },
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
  '/:id/reject',
  requireToken,
  requirePermission('returns:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await rejectReturn(
        String(req.params.id),
        (req.body ?? {}) as { reason?: string },
        req.user!,
        req.requestId,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
