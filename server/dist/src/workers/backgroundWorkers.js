import { Outbox } from '../models/core.models.js';
import { Device, DeviceEvent, Inventory, InventoryMovement, Order, Promotion, } from '../models/operations.models.js';
import { writeAuditLog } from '../utils/audit.js';
import { toDecimal128 } from '../utils/money.js';
import { runInTransaction } from '../utils/transaction.js';
const OUTBOX_LEASE_MS = 30_000;
const DEFAULT_MAX_ATTEMPTS = 5;
/**
 * Sweeps overdue `pending_payment` orders whose reservation expired (`reservationExpiresAt <= now`).
 * Each order is processed inside an isolated snapshot transaction that re-verifies
 * `status === 'pending_payment'` AND `financial.capturedAmount === 0` so a concurrent
 * payment capture can NEVER have its devices released (T18 / T19).
 */
export async function runReservationExpirySweep(limit = 20, nowOverride) {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const now = nowOverride ?? new Date();
    const candidates = await Order.find({
        status: 'pending_payment',
        reservationExpiresAt: { $lte: now },
    })
        .sort({ reservationExpiresAt: 1, _id: 1 })
        .limit(safeLimit)
        .select('_id')
        .lean();
    let expired = 0;
    let skipped = 0;
    const errors = [];
    for (const candidate of candidates) {
        const orderIdStr = String(candidate._id);
        try {
            const didExpire = await runInTransaction(async (session) => {
                // Atomic conditional claim: MUST still be pending_payment, expired, and zero capturedAmount
                const order = await Order.findOneAndUpdate({
                    _id: candidate._id,
                    status: 'pending_payment',
                    reservationExpiresAt: { $lte: now },
                    $expr: {
                        $eq: ['$financial.capturedAmount', toDecimal128(0)],
                    },
                }, {
                    $set: {
                        status: 'cancelled',
                    },
                }, { session, returnDocument: 'before' });
                if (!order) {
                    // Order was concurrently paid, cancelled, or no longer eligible
                    return false;
                }
                const sortedItems = [...order.items].sort((a, b) => a.sku.localeCompare(b.sku));
                for (const item of sortedItems) {
                    if (item.trackingMode === 'serialized') {
                        let releasedCount = 0;
                        for (const devId of item.deviceIds) {
                            // Release ONLY devices still held by this exact order
                            const released = await Device.findOneAndUpdate({
                                _id: devId,
                                reservedOrderId: order._id,
                                status: 'reserved',
                            }, {
                                $set: { status: 'available' },
                                $unset: { reservedOrderId: '', reservationExpiresAt: '' },
                            }, { session, returnDocument: 'after' });
                            if (released) {
                                releasedCount += 1;
                                // Idempotent via unique index (deviceId, sourceType, sourceId, type) (T19!)
                                await DeviceEvent.create([
                                    {
                                        deviceId: released._id,
                                        type: 'release',
                                        occurredAt: now,
                                        sourceType: 'order_expiry',
                                        sourceId: String(order._id),
                                        sourceCode: order.code,
                                        fromStatus: 'reserved',
                                        toStatus: 'available',
                                        branchId: order.branchId,
                                        locationId: released.locationId,
                                        payload: {
                                            orderId: String(order._id),
                                            orderCode: order.code,
                                            reason: 'reservation_expired',
                                        },
                                    },
                                ], { session });
                            }
                        }
                        if (releasedCount > 0) {
                            await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, reserved: { $gte: releasedCount } }, { $inc: { reserved: -releasedCount, stock: releasedCount } }, { session });
                        }
                    }
                    else {
                        const invUpdate = await Inventory.updateOne({ sku: item.sku, branchId: order.branchId, reserved: { $gte: item.quantity } }, { $inc: { reserved: -item.quantity, stock: item.quantity } }, { session });
                        if (invUpdate.matchedCount === 1) {
                            await InventoryMovement.create([
                                {
                                    sku: item.sku,
                                    productId: item.productId,
                                    branchId: order.branchId,
                                    type: 'release',
                                    bucket: 'stock',
                                    delta: item.quantity,
                                    sourceType: 'order_expiry',
                                    sourceId: String(order._id),
                                    notes: `Tự động nhả tồn do hết hạn giữ chỗ đơn ${order.code}`,
                                    occurredAt: now,
                                },
                            ], { session });
                        }
                    }
                }
                // Restore reserved promotion quota if applicable
                if (order.promotionId) {
                    await Promotion.updateOne({ _id: order.promotionId, reservedCount: { $gte: 1 } }, { $inc: { reservedCount: -1 } }, { session });
                }
                await writeAuditLog({
                    action: 'order.expired',
                    targetType: 'order',
                    targetId: String(order._id),
                    changedFields: {
                        code: order.code,
                        previousStatus: 'pending_payment',
                        status: 'cancelled',
                        reason: 'reservation_expired',
                    },
                }, session);
                return true;
            });
            if (didExpire) {
                expired += 1;
            }
            else {
                skipped += 1;
            }
        }
        catch (err) {
            errors.push({
                orderId: orderIdStr,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }
    return {
        scanned: candidates.length,
        expired,
        skipped,
        errors,
    };
}
async function defaultOutboxHandler(message) {
    // Simulated external integration adapter (payment/notification/reconciliation).
    // Runs strictly OUTSIDE MongoDB transactions.
    if (message.payload && message.payload.simulateError === true) {
        throw new Error(typeof message.payload.errorMessage === 'string'
            ? message.payload.errorMessage
            : 'Simulated outbox delivery error');
    }
}
/**
 * Claims up to `batchSize` pending or lease-expired outbox entries atomically via
 * `findOneAndUpdate`, processes them outside any DB transaction, and updates status
 * to `sent`, scheduled retry (`pending` with exponential backoff), or `dead_letter`
 * after `maxAttempts` (default 5).
 */
export async function runOutboxBatch(batchSize = 20, handler = defaultOutboxHandler) {
    const safeBatch = Math.max(1, Math.min(200, Math.floor(batchSize)));
    let claimed = 0;
    let sent = 0;
    let retried = 0;
    let deadLettered = 0;
    for (let i = 0; i < safeBatch; i += 1) {
        const now = new Date();
        const leaseUntil = new Date(now.getTime() + OUTBOX_LEASE_MS);
        const msg = await Outbox.findOneAndUpdate({
            $or: [
                { status: 'pending', nextAttemptAt: { $lte: now } },
                { status: 'processing', leaseUntil: { $lte: now } },
            ],
        }, {
            $set: {
                status: 'processing',
                leaseUntil,
            },
            $inc: {
                attempts: 1,
            },
        }, {
            sort: { nextAttemptAt: 1, _id: 1 },
            returnDocument: 'after',
        });
        if (!msg) {
            break;
        }
        claimed += 1;
        try {
            await handler(msg);
            await Outbox.updateOne({ _id: msg._id }, {
                $set: { status: 'sent' },
                $unset: { leaseUntil: '', lastError: '' },
            });
            sent += 1;
        }
        catch (err) {
            const errorMessage = err instanceof Error ? err.message : String(err);
            const maxAttempts = Number(msg.maxAttempts || DEFAULT_MAX_ATTEMPTS);
            if (msg.attempts >= maxAttempts) {
                await Outbox.updateOne({ _id: msg._id }, {
                    $set: {
                        status: 'dead_letter',
                        lastError: errorMessage,
                    },
                    $unset: { leaseUntil: '' },
                });
                deadLettered += 1;
            }
            else {
                // Exponential backoff: 2s, 4s, 8s, 16s... capped at 1 hour
                const backoffMs = Math.min(3_600_000, 1000 * 2 ** msg.attempts);
                await Outbox.updateOne({ _id: msg._id }, {
                    $set: {
                        status: 'pending',
                        nextAttemptAt: new Date(Date.now() + backoffMs),
                        lastError: errorMessage,
                    },
                    $unset: { leaseUntil: '' },
                });
                retried += 1;
            }
        }
    }
    return {
        claimed,
        sent,
        retried,
        deadLettered,
    };
}
