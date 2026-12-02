import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  createStockCount,
  getStockCountById,
  listStockCounts,
  postStockCount,
  submitStockCount,
} from '../services/stockcounts.service.js';
import type { CreateStockCountInput, PostStockCountInput } from '../services/stockcounts.service.js';

const router = Router();

function parsePositiveInt(val: unknown, fallback: number): number {
  const n = Number.parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

router.get(
  '/',
  requireToken,
  requirePermission(['stockcounts:create', 'stockcounts:approve', 'inventory:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listStockCounts({
        page: parsePositiveInt(req.query.page, 1),
        limit: parsePositiveInt(req.query.limit, 20),
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
        locationId: typeof req.query.locationId === 'string' ? req.query.locationId : undefined,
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
  requirePermission(['stockcounts:create', 'stockcounts:approve', 'inventory:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getStockCountById(String(req.params.id));
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/',
  requireToken,
  requirePermission('stockcounts:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await createStockCount(
        (req.body ?? {}) as CreateStockCountInput,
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
  '/:id/submit',
  requireToken,
  requirePermission('stockcounts:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await submitStockCount(String(req.params.id), req.user!, req.requestId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/post',
  requireToken,
  requirePermission('stockcounts:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await postStockCount(
        String(req.params.id),
        (req.body ?? {}) as PostStockCountInput,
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
