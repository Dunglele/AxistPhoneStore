import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  cancelOrder,
  createOrder,
  getOrderById,
  handoverOrder,
  listMyOrders,
  listOrders,
} from '../services/orders.service.js';
import type { CreateOrderInput } from '../services/orders.service.js';

const router = Router();

router.get(
  '/',
  requireToken,
  requirePermission(['orders:read', 'payments:capture']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listOrders(req.query, req.user!);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get('/mine', requireToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await listMyOrders(req.query, req.user!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const dto = await getOrderById(String(req.params.id), req.user!);
    res.json({ data: dto });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idemHeader = req.header('idempotency-key')?.trim() || undefined;
    const result = await createOrder(
      req.body as CreateOrderInput,
      req.user!,
      idemHeader,
      req.requestId,
    );
    res.status(result.statusCode).json({ data: result.data });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/handover',
  requireToken,
  requirePermission(['pos:sell', 'shipments:manage']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idemHeader = req.header('idempotency-key')?.trim() || undefined;
      const result = await handoverOrder(
        String(req.params.id),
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

router.post('/:id/cancel', requireToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idemHeader = req.header('idempotency-key')?.trim() || undefined;
    const result = await cancelOrder(
      String(req.params.id),
      (req.body ?? {}) as { reason?: string },
      req.user!,
      idemHeader,
      req.requestId,
    );
    res.status(result.statusCode).json({ data: result.data });
  } catch (err) {
    next(err);
  }
});

export default router;
