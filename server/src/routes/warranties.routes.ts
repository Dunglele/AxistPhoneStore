import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { hasRolePermission } from '../contracts/types.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  createWarranty,
  getWarrantyById,
  listMyWarranties,
  listWarranties,
  updateWarranty,
} from '../services/warranties.service.js';
import type { CreateWarrantyInput, UpdateWarrantyInput } from '../services/warranties.service.js';

const router = Router();

function parsePositiveInt(val: unknown, fallback: number): number {
  const n = Number.parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

router.get(
  '/',
  requireToken,
  requirePermission(['warranties:manage', 'orders:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listWarranties({
        page: parsePositiveInt(req.query.page, 1),
        limit: parsePositiveInt(req.query.limit, 20),
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        inWarranty: typeof req.query.inWarranty === 'string' ? req.query.inWarranty : undefined,
        imei: typeof req.query.imei === 'string' ? req.query.imei : undefined,
        deviceId: typeof req.query.deviceId === 'string' ? req.query.deviceId : undefined,
        customerId: typeof req.query.customerId === 'string' ? req.query.customerId : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get('/mine', requireToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await listMyWarranties(req.user!, {
      page: parsePositiveInt(req.query.page, 1),
      limit: parsePositiveInt(req.query.limit, 20),
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const canReadAny =
      hasRolePermission(user.roles, 'warranties:manage', user.canViewCost) ||
      hasRolePermission(user.roles, 'orders:read', user.canViewCost);
    const data = await getWarrantyById(String(req.params.id), user, canReadAny);
    res.status(200).json({ data });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireToken,
  requirePermission('warranties:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await createWarranty(
        (req.body ?? {}) as CreateWarrantyInput,
        req.user!,
        req.requestId,
      );
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/:id',
  requireToken,
  requirePermission('warranties:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await updateWarranty(
        String(req.params.id),
        (req.body ?? {}) as UpdateWarrantyInput,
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
