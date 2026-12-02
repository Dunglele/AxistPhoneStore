import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  approveShift,
  closeShift,
  getCurrentShift,
  listShifts,
  openShift,
} from '../services/shifts.service.js';
import type { CloseShiftInput, OpenShiftInput } from '../services/shifts.service.js';

const router = Router();

router.get(
  '/',
  requireToken,
  requirePermission(['shifts:manage', 'shifts:approve', 'reports:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listShifts(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/current',
  requireToken,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await getCurrentShift(req.user!, req.query.branchId);
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/open',
  requireToken,
  requirePermission('shifts:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await openShift(
        (req.body ?? {}) as OpenShiftInput,
        req.user!,
        req.requestId,
      );
      res.status(201).json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/close',
  requireToken,
  requirePermission('shifts:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await closeShift(
        String(req.params.id),
        req.body as CloseShiftInput,
        req.user!,
        req.requestId,
      );
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/approve',
  requireToken,
  requirePermission('shifts:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await approveShift(String(req.params.id), req.user!, req.requestId);
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
