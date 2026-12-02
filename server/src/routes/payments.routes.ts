import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  capturePayment,
  confirmRefund,
  createRefund,
  listPayments,
  processPaymentWebhook,
} from '../services/payments.service.js';
import type {
  CapturePaymentInput,
  ConfirmRefundInput,
  CreateRefundInput,
  PaymentWebhookInput,
} from '../services/payments.service.js';

const router = Router();

router.get(
  '/payments',
  requireToken,
  requirePermission(['orders:read', 'payments:capture', 'payments:refund']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await listPayments(req.query);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/payments/capture',
  requireToken,
  requirePermission('payments:capture'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idemHeader = req.header('idempotency-key')?.trim() || undefined;
      const result = await capturePayment(
        req.body as CapturePaymentInput,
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

// Public webhook endpoint secured by HMAC-SHA256 X-Webhook-Signature
router.post('/payments/webhook', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const signature = req.header('x-webhook-signature');
    const rawBody = (req as Request & { rawBody?: Buffer | string }).rawBody;
    const result = await processPaymentWebhook(
      req.body as PaymentWebhookInput,
      signature,
      rawBody,
      req.requestId,
    );
    res.status(result.statusCode).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/refunds',
  requireToken,
  requirePermission('payments:refund'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idemHeader = req.header('idempotency-key')?.trim() || undefined;
      const result = await createRefund(
        req.body as CreateRefundInput,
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

router.post(
  '/refunds/:id/confirm',
  requireToken,
  requirePermission('payments:refund'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await confirmRefund(
        String(req.params.id),
        (req.body ?? {}) as ConfirmRefundInput,
        req.user!,
        req.requestId,
      );
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
