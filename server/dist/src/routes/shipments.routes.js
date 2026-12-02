import crypto from 'node:crypto';
import { Router } from 'express';
import { AppError } from '../contracts/types.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { createShipment, getShipmentById, listShipments, processShippingEvent, settleShipmentCod, } from '../services/shipments.service.js';
function parsePositiveInt(val, fallback) {
    const n = Number.parseInt(String(val ?? ''), 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}
function timingSafeSecretMatch(provided, expected) {
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length)
        return false;
    return crypto.timingSafeEqual(a, b);
}
/**
 * Allows either a valid X-Shipping-Secret header OR an authenticated user with shipments:manage.
 */
export const requireShippingAuth = (req, res, next) => {
    const secretHeader = req.header('X-Shipping-Secret');
    if (typeof secretHeader === 'string' && secretHeader.length > 0) {
        const expectedSecret = process.env.SHIPPING_WEBHOOK_SECRET || 'dev-shipping-secret';
        if (timingSafeSecretMatch(secretHeader, expectedSecret)) {
            next();
            return;
        }
        next(new AppError(401, 'INVALID_WEBHOOK_SECRET', 'X-Shipping-Secret không hợp lệ.'));
        return;
    }
    requireToken(req, res, (tokenErr) => {
        if (tokenErr) {
            next(tokenErr);
            return;
        }
        requirePermission('shipments:manage')(req, res, next);
    });
};
export const handleListShipments = async (req, res, next) => {
    try {
        const result = await listShipments({
            page: parsePositiveInt(req.query.page, 1),
            limit: parsePositiveInt(req.query.limit, 20),
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            orderId: typeof req.query.orderId === 'string' ? req.query.orderId : undefined,
            carrier: typeof req.query.carrier === 'string' ? req.query.carrier : undefined,
            trackingCode: typeof req.query.trackingCode === 'string' ? req.query.trackingCode : undefined,
            codSettled: typeof req.query.codSettled === 'string' ? req.query.codSettled : undefined,
            q: typeof req.query.q === 'string' ? req.query.q : undefined,
        });
        res.status(200).json(result);
    }
    catch (err) {
        next(err);
    }
};
export const handleGetShipment = async (req, res, next) => {
    try {
        const data = await getShipmentById(String(req.params.id));
        res.status(200).json({ data });
    }
    catch (err) {
        next(err);
    }
};
export const handleCreateShipment = async (req, res, next) => {
    try {
        const data = await createShipment((req.body ?? {}), req.user, req.requestId);
        res.status(201).json({ data });
    }
    catch (err) {
        next(err);
    }
};
export const handleShippingEvent = async (req, res, next) => {
    try {
        const result = await processShippingEvent((req.body ?? {}), req.user, req.requestId);
        res.status(200).json(result);
    }
    catch (err) {
        next(err);
    }
};
export const handleSettleCod = async (req, res, next) => {
    try {
        const result = await settleShipmentCod(String(req.params.id), (req.body ?? {}), req.user, req.requestId);
        res.status(200).json({ data: result.shipment, paymentId: result.paymentId, orderStatus: result.orderStatus });
    }
    catch (err) {
        next(err);
    }
};
// Sub-router for mounting at `/shipments` if preferred
export const shipmentsSubRouter = Router();
shipmentsSubRouter.get('/', requireToken, requirePermission(['shipments:manage', 'orders:read', 'payments:capture']), handleListShipments);
shipmentsSubRouter.get('/:id', requireToken, requirePermission(['shipments:manage', 'orders:read', 'payments:capture']), handleGetShipment);
shipmentsSubRouter.post('/', requireToken, requirePermission('shipments:manage'), handleCreateShipment);
shipmentsSubRouter.post('/:id/settle-cod', requireToken, requirePermission(['payments:capture', 'shipments:manage']), handleSettleCod);
// Default router for mounting at `/` (handles both `/shipments/*` and `/shipping/events`, matching master.routes.ts)
const router = Router();
router.use('/shipments', shipmentsSubRouter);
router.post('/shipping/events', requireShippingAuth, handleShippingEvent);
export default router;
