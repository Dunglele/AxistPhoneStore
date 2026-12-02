import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  getDeviceById,
  getDeviceEvents,
  listDevices,
  listInventory,
  reconcileInventory,
} from '../services/inventory.service.js';

const router = Router();

router.get(
  '/inventory',
  requireToken,
  requirePermission('inventory:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listInventory(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/inventory/reconcile',
  requireToken,
  requirePermission('inventory:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await reconcileInventory(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/devices',
  requireToken,
  requirePermission('inventory:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listDevices(req.query, req.user!);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/devices/:id',
  requireToken,
  requirePermission('inventory:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await getDeviceById(String(req.params.id), req.user!);
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/devices/:id/events',
  requireToken,
  requirePermission('inventory:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await getDeviceEvents(String(req.params.id), req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
