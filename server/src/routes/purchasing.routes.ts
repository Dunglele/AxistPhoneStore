import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  approvePurchaseOrder,
  createPurchaseOrder,
  listGoodsReceipts,
  listPurchaseOrders,
  postGoodsReceipt,
} from '../services/purchasing.service.js';
import type {
  CreatePurchaseOrderInput,
  PostGoodsReceiptInput,
} from '../services/purchasing.service.js';

const router = Router();

router.get(
  '/purchase-orders',
  requireToken,
  requirePermission(['purchasing:create', 'purchasing:approve', 'receipts:post', 'inventory:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listPurchaseOrders(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/purchase-orders',
  requireToken,
  requirePermission('purchasing:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await createPurchaseOrder(
        req.body as CreatePurchaseOrderInput,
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
  '/purchase-orders/:id/approve',
  requireToken,
  requirePermission('purchasing:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await approvePurchaseOrder(String(req.params.id), req.user!, req.requestId);
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/goods-receipts',
  requireToken,
  requirePermission(['receipts:post', 'purchasing:create', 'purchasing:approve', 'inventory:read']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listGoodsReceipts(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/goods-receipts/post',
  requireToken,
  requirePermission('receipts:post'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idemHeader = req.header('idempotency-key')?.trim() || undefined;
      const result = await postGoodsReceipt(
        req.body as PostGoodsReceiptInput,
        req.user!,
        idemHeader,
        req.requestId,
      );
      res.status(result.statusCode).json({ data: result.data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
