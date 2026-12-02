import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';
import { ExternalEvent, Outbox } from '../models/core.models.js';
import { Order, Payment, ReturnRecord, ShiftClosing, } from '../models/operations.models.js';
import { writeAuditLog } from '../utils/audit.js';
import { generateDocCode } from '../utils/codeGen.js';
import { checkIdempotency, hashPayload, saveIdempotency, } from '../utils/idempotency.js';
import { fromDecimal128, parseVndBigInt, toDecimal128 } from '../utils/money.js';
import { assertNoDangerousKeys } from '../utils/sanitize.js';
import { runInTransaction } from '../utils/transaction.js';
const VALID_PAYMENT_METHODS = ['cash', 'transfer', 'cod', 'card'];
const PAYABLE_ORDER_STATUSES = ['pending_payment', 'confirmed_cod'];
function isValidObjectId(id) {
    return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}
function isMongoDuplicateError(err) {
    return (typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        err.code === 11000);
}
function toPaymentDTO(doc, orderCode) {
    return {
        _id: String(doc._id),
        orderId: String(doc.orderId),
        orderCode,
        kind: doc.kind,
        status: doc.status,
        method: doc.method,
        amount: fromDecimal128(doc.amount),
        currency: doc.currency || 'VND',
        provider: doc.provider,
        providerTransactionId: doc.providerTransactionId,
        evidenceRef: doc.evidenceRef,
        shiftId: doc.shiftId ? String(doc.shiftId) : undefined,
        succeededAt: doc.succeededAt instanceof Date ? doc.succeededAt.toISOString() : undefined,
        createdBy: doc.createdBy ? String(doc.createdBy) : undefined,
        createdAt: doc.createdAt instanceof Date
            ? doc.createdAt.toISOString()
            : new Date().toISOString(),
    };
}
export async function listPayments(query) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;
    const filter = {};
    if (isValidObjectId(query.orderId)) {
        filter.orderId = new mongoose.Types.ObjectId(query.orderId);
    }
    if (query.kind === 'capture' || query.kind === 'refund') {
        filter.kind = query.kind;
    }
    if (query.status === 'pending' || query.status === 'succeeded' || query.status === 'failed') {
        filter.status = query.status;
    }
    if (typeof query.method === 'string' &&
        VALID_PAYMENT_METHODS.includes(query.method)) {
        filter.method = query.method;
    }
    const [docs, total] = await Promise.all([
        Payment.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        Payment.countDocuments(filter),
    ]);
    const orderIds = Array.from(new Set(docs.map((d) => String(d.orderId))));
    const orders = orderIds.length > 0
        ? await Order.find({ _id: { $in: orderIds } })
            .select('_id code')
            .lean()
        : [];
    const orderCodeMap = new Map(orders.map((o) => [String(o._id), o.code]));
    return {
        data: docs.map((d) => toPaymentDTO(d, orderCodeMap.get(String(d.orderId)))),
        pageInfo: {
            page,
            limit,
            total,
            hasNext: skip + docs.length < total,
        },
    };
}
export async function capturePayment(input, actor, idempotencyKey, requestId) {
    assertNoDangerousKeys(input, 4);
    if (!isValidObjectId(input.orderId)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Mã đơn hàng không hợp lệ.', {
            orderId: 'Mã đơn hàng không hợp lệ.',
        });
    }
    const actorScope = `user:${actor._id}`;
    const operation = 'payment:capture';
    const payloadHash = hashPayload(input);
    if (idempotencyKey) {
        const idem = await checkIdempotency({
            actorScope,
            operation,
            key: idempotencyKey,
            payloadHash,
        });
        if (idem.hit) {
            return { statusCode: idem.statusCode ?? 201, data: idem.response };
        }
    }
    const actorObjId = new mongoose.Types.ObjectId(actor._id);
    return runInTransaction(async (session) => {
        if (idempotencyKey) {
            const idem = await checkIdempotency({ actorScope, operation, key: idempotencyKey, payloadHash }, session);
            if (idem.hit) {
                return { statusCode: idem.statusCode ?? 201, data: idem.response };
            }
        }
        const order = await Order.findById(input.orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
        }
        if (!PAYABLE_ORDER_STATUSES.includes(order.status)) {
            throw new AppError(409, order.status === 'paid' || order.status === 'completed'
                ? 'ORDER_ALREADY_PAID'
                : 'ORDER_NOT_PAYABLE', `Đơn hàng ở trạng thái "${order.status}" không thể ghi nhận thu tiền.`);
        }
        const method = input.method && VALID_PAYMENT_METHODS.includes(input.method)
            ? input.method
            : order.paymentMethod;
        const evidenceRef = typeof input.evidenceRef === 'string' && input.evidenceRef.trim()
            ? input.evidenceRef.trim()
            : undefined;
        if (method === 'transfer' && !evidenceRef) {
            throw new AppError(422, 'EVIDENCE_REQUIRED', 'Thu tiền chuyển khoản bắt buộc phải nhập mã tham chiếu sao kê ngân hàng đã đối soát (evidenceRef).', { evidenceRef: 'Bắt buộc nhập mã tham chiếu chuyển khoản.' });
        }
        const totalBigInt = parseVndBigInt(fromDecimal128(order.total));
        const capturedBigInt = parseVndBigInt(fromDecimal128(order.financial.capturedAmount));
        const remainingBigInt = totalBigInt - capturedBigInt;
        if (remainingBigInt <= 0n) {
            throw new AppError(409, 'ORDER_ALREADY_PAID', 'Đơn hàng đã thu đủ tiền.');
        }
        const captureAmount = input.amount !== undefined
            ? parseVndBigInt(input.amount, { field: 'amount' })
            : remainingBigInt;
        if (captureAmount <= 0n) {
            throw new AppError(422, 'INVALID_AMOUNT', 'Số tiền thu phải lớn hơn 0đ.', {
                amount: 'Số tiền phải lớn hơn 0.',
            });
        }
        if (captureAmount > remainingBigInt) {
            throw new AppError(409, 'OVER_CAPTURE', `Số tiền thu (${captureAmount.toString()}đ) vượt quá số tiền còn phải thu (${remainingBigInt.toString()}đ).`, { amount: 'Vượt quá số tiền còn phải thu.' });
        }
        // Resolve open shift for cashier/branch
        let shiftDoc = null;
        if (input.shiftId && isValidObjectId(input.shiftId)) {
            shiftDoc = await ShiftClosing.findOne({
                _id: new mongoose.Types.ObjectId(input.shiftId),
                status: 'open',
            }).session(session);
        }
        else if (order.shiftId) {
            shiftDoc = await ShiftClosing.findOne({
                _id: order.shiftId,
                status: 'open',
            }).session(session);
        }
        else {
            shiftDoc = await ShiftClosing.findOne({
                cashierId: actorObjId,
                branchId: order.branchId,
                status: 'open',
            })
                .sort({ openedAt: -1 })
                .session(session);
            if (!shiftDoc) {
                shiftDoc = await ShiftClosing.findOne({
                    branchId: order.branchId,
                    status: 'open',
                })
                    .sort({ openedAt: -1 })
                    .session(session);
            }
        }
        const now = new Date();
        const provider = typeof input.provider === 'string' && input.provider.trim()
            ? input.provider.trim()
            : 'manual_pos';
        const providerTransactionId = typeof input.providerTransactionId === 'string' && input.providerTransactionId.trim()
            ? input.providerTransactionId.trim()
            : generateDocCode('TXN');
        let payment;
        try {
            const [createdPayment] = await Payment.create([
                {
                    orderId: order._id,
                    kind: 'capture',
                    status: 'succeeded',
                    method,
                    amount: toDecimal128(captureAmount),
                    currency: 'VND',
                    provider,
                    providerTransactionId,
                    ...(evidenceRef ? { evidenceRef } : {}),
                    ...(shiftDoc ? { shiftId: shiftDoc._id } : {}),
                    succeededAt: now,
                    createdBy: actorObjId,
                },
            ], { session });
            payment = createdPayment;
        }
        catch (err) {
            if (isMongoDuplicateError(err)) {
                throw new AppError(409, 'DUPLICATE_PAYMENT_TRANSACTION', 'Mã giao dịch thanh toán đã tồn tại trong hệ thống.');
            }
            throw err;
        }
        const newCaptured = capturedBigInt + captureAmount;
        const nextOrderStatus = newCaptured >= totalBigInt ? 'paid' : order.status;
        const updatedOrder = await Order.findOneAndUpdate({
            _id: order._id,
            status: { $in: [...PAYABLE_ORDER_STATUSES] },
        }, {
            $set: {
                'financial.capturedAmount': toDecimal128(newCaptured),
                status: nextOrderStatus,
            },
        }, { session, returnDocument: 'after' });
        if (!updatedOrder) {
            throw new AppError(409, 'ORDER_STATUS_CHANGED', 'Trạng thái đơn hàng đã thay đổi trong lúc xác nhận thanh toán.');
        }
        // Update open shift cash/transfer totals in same transaction
        if (shiftDoc && shiftDoc.status === 'open') {
            const openingCash = parseVndBigInt(fromDecimal128(shiftDoc.openingCash));
            let cashCaptured = parseVndBigInt(fromDecimal128(shiftDoc.cashCaptured));
            let transferCaptured = parseVndBigInt(fromDecimal128(shiftDoc.transferCaptured));
            const cashRefunded = parseVndBigInt(fromDecimal128(shiftDoc.cashRefunded));
            if (method === 'cash') {
                cashCaptured += captureAmount;
            }
            else {
                transferCaptured += captureAmount;
            }
            const expectedCash = openingCash + cashCaptured - cashRefunded;
            await ShiftClosing.updateOne({ _id: shiftDoc._id, status: 'open' }, {
                $set: {
                    cashCaptured: toDecimal128(cashCaptured),
                    transferCaptured: toDecimal128(transferCaptured),
                    expectedCash: toDecimal128(expectedCash, { allowNegative: true }),
                },
            }, { session });
        }
        const dto = {
            ...toPaymentDTO(payment.toObject(), order.code),
            orderStatus: nextOrderStatus,
        };
        await writeAuditLog({
            actorId: actor._id,
            action: 'payment.captured',
            targetType: 'payment',
            targetId: String(payment._id),
            requestId,
            changedFields: {
                orderId: String(order._id),
                orderCode: order.code,
                amount: captureAmount.toString(),
                method,
                nextOrderStatus,
            },
        }, session);
        if (idempotencyKey) {
            await saveIdempotency({
                actorScope,
                operation,
                key: idempotencyKey,
                payloadHash,
                statusCode: 201,
                response: dto,
            }, session);
        }
        return { statusCode: 201, data: dto };
    });
}
export function verifyWebhookSignature(payload, signatureHeader, rawBody) {
    if (!signatureHeader || typeof signatureHeader !== 'string')
        return false;
    const secret = process.env.PAYMENT_WEBHOOK_SECRET || 'dev-webhook-secret';
    const provided = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(provided))
        return false;
    const providedBuf = Buffer.from(provided, 'hex');
    const candidates = [];
    if (rawBody !== undefined) {
        candidates.push(crypto.createHmac('sha256', secret).update(rawBody).digest('hex'));
    }
    candidates.push(crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(payload ?? {}))
        .digest('hex'));
    for (const expected of candidates) {
        const expectedBuf = Buffer.from(expected, 'hex');
        if (expectedBuf.length === providedBuf.length &&
            crypto.timingSafeEqual(expectedBuf, providedBuf)) {
            return true;
        }
    }
    return false;
}
export async function processPaymentWebhook(input, signatureHeader, rawBody, requestId) {
    // 1. Verify HMAC-SHA256 signature BEFORE any database writes (T17!)
    if (!verifyWebhookSignature(input, signatureHeader, rawBody)) {
        throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Chữ ký webhook thanh toán (X-Webhook-Signature) không hợp lệ.');
    }
    assertNoDangerousKeys(input, 4);
    if (typeof input?.eventId !== 'string' || !input.eventId.trim()) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Thiếu eventId trong webhook.', {
            eventId: 'eventId là bắt buộc.',
        });
    }
    if (!input.orderId && !input.orderCode) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Webhook phải có orderId hoặc orderCode.', {
            orderId: 'Cần orderId hoặc orderCode.',
        });
    }
    const amountBigInt = parseVndBigInt(input.amount, { field: 'amount' });
    if (amountBigInt <= 0n) {
        throw new AppError(422, 'INVALID_AMOUNT', 'Số tiền webhook phải lớn hơn 0đ.', {
            amount: 'Số tiền phải > 0.',
        });
    }
    const eventId = input.eventId.trim();
    const source = typeof input.source === 'string' && input.source.trim()
        ? input.source.trim()
        : typeof input.provider === 'string' && input.provider.trim()
            ? input.provider.trim()
            : 'payment_gateway';
    const eventType = typeof input.eventType === 'string' && input.eventType.trim()
        ? input.eventType.trim()
        : 'payment.succeeded';
    const payloadHash = hashPayload(input);
    const handleExistingEvent = (existing) => {
        const storedHash = existing.payload?.payloadHash;
        if (storedHash && storedHash !== payloadHash) {
            throw new AppError(409, 'EVENT_PAYLOAD_MISMATCH', 'Webhook trùng eventId nhưng khác nội dung payload.');
        }
        return {
            statusCode: 200,
            body: {
                duplicate: true,
                status: 'already_processed',
                eventId,
            },
        };
    };
    try {
        return await runInTransaction(async (session) => {
            // 2. Deduplicate via ExternalEvent unique (source, eventId) (T16!)
            const existing = await ExternalEvent.findOne({ source, eventId })
                .session(session)
                .lean();
            if (existing) {
                return handleExistingEvent(existing);
            }
            const now = new Date();
            const [eventDoc] = await ExternalEvent.create([
                {
                    source,
                    eventId,
                    eventType,
                    payload: { ...input, payloadHash },
                    status: 'processed',
                    processedAt: now,
                },
            ], { session });
            // 3. Find order by orderId or orderCode
            const order = input.orderId && isValidObjectId(input.orderId)
                ? await Order.findById(input.orderId).session(session)
                : input.orderCode
                    ? await Order.findOne({ code: input.orderCode.trim().toUpperCase() }).session(session)
                    : null;
            if (!order) {
                await ExternalEvent.updateOne({ _id: eventDoc._id }, {
                    $set: {
                        status: 'failed',
                        'payload.rejected': true,
                        'payload.rejectionReason': 'ORDER_NOT_FOUND',
                    },
                }, { session });
                return {
                    statusCode: 404,
                    body: {
                        code: 'ORDER_NOT_FOUND',
                        message: 'Không tìm thấy đơn hàng tương ứng với webhook.',
                        eventId,
                    },
                };
            }
            const orderTotal = parseVndBigInt(fromDecimal128(order.total));
            const captured = parseVndBigInt(fromDecimal128(order.financial.capturedAmount));
            const method = input.method && VALID_PAYMENT_METHODS.includes(input.method)
                ? input.method
                : 'transfer';
            const providerTransactionId = typeof input.providerTransactionId === 'string' &&
                input.providerTransactionId.trim()
                ? input.providerTransactionId.trim()
                : `WH-${source}-${eventId}`;
            // 4. Late payment after order already cancelled -> NEVER resurrect order or re-reserve devices (T18!)
            if (order.status === 'cancelled') {
                const [latePayment] = await Payment.create([
                    {
                        orderId: order._id,
                        kind: 'capture',
                        status: 'succeeded',
                        method,
                        amount: toDecimal128(amountBigInt),
                        currency: 'VND',
                        provider: source,
                        providerTransactionId,
                        evidenceRef: `webhook:${eventId}`,
                        succeededAt: now,
                    },
                ], { session });
                // Record capturedAmount on cancelled order so reconciliation/refund obeys financial invariant
                await Order.updateOne({ _id: order._id, status: 'cancelled' }, {
                    $set: {
                        'financial.capturedAmount': toDecimal128(captured + amountBigInt),
                    },
                }, { session });
                await Outbox.create([
                    {
                        eventKey: `refund.reconcile_late_payment:${source}:${eventId}`,
                        topic: 'refund.reconcile_late_payment',
                        payload: {
                            orderId: String(order._id),
                            orderCode: order.code,
                            paymentId: String(latePayment._id),
                            amount: amountBigInt.toString(),
                            source,
                            eventId,
                        },
                        status: 'pending',
                        attempts: 0,
                        maxAttempts: 5,
                        nextAttemptAt: now,
                    },
                ], { session });
                await writeAuditLog({
                    action: 'payment.late_webhook_reconcile',
                    targetType: 'order',
                    targetId: String(order._id),
                    requestId,
                    changedFields: {
                        eventId,
                        source,
                        amount: amountBigInt.toString(),
                        orderStatus: 'cancelled',
                        paymentId: String(latePayment._id),
                    },
                }, session);
                return {
                    statusCode: 200,
                    body: {
                        processed: true,
                        status: 'late_payment_reconcile',
                        orderId: String(order._id),
                        orderStatus: 'cancelled',
                        paymentId: String(latePayment._id),
                    },
                };
            }
            // 5. Already paid/completed/shipped order -> ignore without double-capturing
            if (!PAYABLE_ORDER_STATUSES.includes(order.status)) {
                await ExternalEvent.updateOne({ _id: eventDoc._id }, { $set: { status: 'ignored', 'payload.ignoreReason': 'ORDER_ALREADY_PAID' } }, { session });
                return {
                    statusCode: 200,
                    body: {
                        processed: true,
                        status: 'order_already_paid',
                        orderId: String(order._id),
                        orderStatus: order.status,
                    },
                };
            }
            // 6. Validate amount matches order total (or remaining due); mismatch -> mark event failed/rejected & return 422 (T17!)
            const remainingDue = orderTotal - captured;
            if (amountBigInt !== orderTotal && amountBigInt !== remainingDue) {
                await ExternalEvent.updateOne({ _id: eventDoc._id }, {
                    $set: {
                        status: 'failed',
                        'payload.rejected': true,
                        'payload.rejectionReason': 'AMOUNT_MISMATCH',
                        'payload.expectedAmount': remainingDue.toString(),
                    },
                }, { session });
                await writeAuditLog({
                    action: 'payment.webhook_amount_mismatch',
                    targetType: 'order',
                    targetId: String(order._id),
                    requestId,
                    changedFields: {
                        eventId,
                        receivedAmount: amountBigInt.toString(),
                        expectedAmount: remainingDue.toString(),
                    },
                }, session);
                return {
                    statusCode: 422,
                    body: {
                        code: 'AMOUNT_MISMATCH',
                        message: `Số tiền webhook (${amountBigInt.toString()}đ) không khớp với tổng đơn hàng (${remainingDue.toString()}đ).`,
                        rejected: true,
                        eventId,
                    },
                };
            }
            // 7. Capture payment and transition order to `paid`
            const [payment] = await Payment.create([
                {
                    orderId: order._id,
                    kind: 'capture',
                    status: 'succeeded',
                    method,
                    amount: toDecimal128(amountBigInt),
                    currency: 'VND',
                    provider: source,
                    providerTransactionId,
                    evidenceRef: `webhook:${eventId}`,
                    succeededAt: now,
                },
            ], { session });
            const newCaptured = captured + amountBigInt;
            const updatedOrder = await Order.findOneAndUpdate({
                _id: order._id,
                status: { $in: [...PAYABLE_ORDER_STATUSES] },
            }, {
                $set: {
                    'financial.capturedAmount': toDecimal128(newCaptured),
                    status: newCaptured >= orderTotal ? 'paid' : order.status,
                },
            }, { session, returnDocument: 'after' });
            if (!updatedOrder) {
                throw new AppError(409, 'ORDER_STATUS_CHANGED', 'Trạng thái đơn hàng đã thay đổi trong lúc xử lý webhook.');
            }
            await writeAuditLog({
                action: 'payment.webhook_captured',
                targetType: 'payment',
                targetId: String(payment._id),
                requestId,
                changedFields: {
                    eventId,
                    source,
                    orderId: String(order._id),
                    orderCode: order.code,
                    amount: amountBigInt.toString(),
                    orderStatus: updatedOrder.status,
                },
            }, session);
            return {
                statusCode: 200,
                body: {
                    processed: true,
                    status: 'captured',
                    orderId: String(order._id),
                    orderStatus: updatedOrder.status,
                    paymentId: String(payment._id),
                },
            };
        });
    }
    catch (err) {
        // Handle concurrent duplicate webhook insert on unique (source, eventId)
        if (isMongoDuplicateError(err)) {
            const existing = await ExternalEvent.findOne({ source, eventId }).lean();
            if (existing) {
                return handleExistingEvent(existing);
            }
        }
        throw err;
    }
}
export async function createRefund(input, actor, idempotencyKey, requestId) {
    assertNoDangerousKeys(input, 4);
    if (!isValidObjectId(input.orderId)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Mã đơn hàng không hợp lệ.', {
            orderId: 'Mã đơn hàng không hợp lệ.',
        });
    }
    const amountBigInt = parseVndBigInt(input.amount, { field: 'amount' });
    if (amountBigInt <= 0n) {
        throw new AppError(422, 'INVALID_AMOUNT', 'Số tiền hoàn phải lớn hơn 0đ.', {
            amount: 'Số tiền hoàn phải > 0.',
        });
    }
    if (input.returnId && !isValidObjectId(input.returnId)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Mã phiếu trả hàng không hợp lệ.', {
            returnId: 'Mã phiếu trả hàng không hợp lệ.',
        });
    }
    const actorScope = `user:${actor._id}`;
    const operation = 'payment:refund';
    const payloadHash = hashPayload(input);
    if (idempotencyKey) {
        const idem = await checkIdempotency({
            actorScope,
            operation,
            key: idempotencyKey,
            payloadHash,
        });
        if (idem.hit) {
            return { statusCode: idem.statusCode ?? 202, data: idem.response };
        }
    }
    const actorObjId = new mongoose.Types.ObjectId(actor._id);
    return runInTransaction(async (session) => {
        if (idempotencyKey) {
            const idem = await checkIdempotency({ actorScope, operation, key: idempotencyKey, payloadHash }, session);
            if (idem.hit) {
                return { statusCode: idem.statusCode ?? 202, data: idem.response };
            }
        }
        const order = await Order.findById(input.orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
        }
        const captured = parseVndBigInt(fromDecimal128(order.financial.capturedAmount));
        const refunded = parseVndBigInt(fromDecimal128(order.financial.refundedAmount));
        const reserved = parseVndBigInt(fromDecimal128(order.financial.refundReserved));
        const available = captured - refunded - reserved;
        // Enforce refundedAmount + refundReserved + amount <= capturedAmount (T25!)
        if (available < amountBigInt) {
            throw new AppError(409, 'REFUND_LIMIT_EXCEEDED', `Số tiền yêu cầu hoàn (${amountBigInt.toString()}đ) vượt quá hạn mức có thể hoàn (${available.toString()}đ).`);
        }
        const newRefundReserved = reserved + amountBigInt;
        const updatedOrder = await Order.findOneAndUpdate({
            _id: order._id,
            $expr: {
                $lte: [
                    {
                        $add: [
                            '$financial.refundedAmount',
                            '$financial.refundReserved',
                            toDecimal128(amountBigInt),
                        ],
                    },
                    '$financial.capturedAmount',
                ],
            },
        }, {
            $set: {
                'financial.refundReserved': toDecimal128(newRefundReserved),
            },
        }, { session, returnDocument: 'after' });
        if (!updatedOrder) {
            throw new AppError(409, 'REFUND_LIMIT_EXCEEDED', 'Hạn mức hoàn tiền của đơn hàng đã bị vượt quá do giao dịch đồng thời.');
        }
        const now = new Date();
        const paymentId = new mongoose.Types.ObjectId();
        const method = input.method && VALID_PAYMENT_METHODS.includes(input.method)
            ? input.method
            : order.paymentMethod;
        let linkedReturn = null;
        if (input.returnId) {
            linkedReturn = await ReturnRecord.findById(input.returnId).session(session);
            if (!linkedReturn) {
                throw new AppError(404, 'RETURN_NOT_FOUND', 'Không tìm thấy phiếu đổi trả liên kết.');
            }
            if (String(linkedReturn.orderId) !== String(order._id)) {
                throw new AppError(422, 'RETURN_ORDER_MISMATCH', 'Phiếu đổi trả không thuộc đơn hàng được yêu cầu hoàn tiền.');
            }
            if (linkedReturn.status !== 'approved') {
                throw new AppError(409, 'INVALID_RETURN_STATUS', `Chỉ có thể tạo lệnh hoàn cho phiếu đổi trả ở trạng thái đã duyệt (hiện tại: ${linkedReturn.status}).`);
            }
            await ReturnRecord.updateOne({ _id: linkedReturn._id, status: 'approved' }, {
                $set: {
                    status: 'refund_pending',
                    refundPaymentId: paymentId,
                },
            }, { session });
        }
        let shiftId;
        if (input.shiftId && isValidObjectId(input.shiftId)) {
            const openShift = await ShiftClosing.findOne({
                _id: new mongoose.Types.ObjectId(input.shiftId),
                status: 'open',
            }).session(session);
            if (openShift)
                shiftId = openShift._id;
        }
        const [payment] = await Payment.create([
            {
                _id: paymentId,
                orderId: order._id,
                kind: 'refund',
                status: 'pending',
                method,
                amount: toDecimal128(amountBigInt),
                currency: 'VND',
                provider: typeof input.provider === 'string' && input.provider.trim()
                    ? input.provider.trim()
                    : 'manual_refund',
                providerTransactionId: generateDocCode('RFD'),
                evidenceRef: typeof input.evidenceRef === 'string' && input.evidenceRef.trim()
                    ? input.evidenceRef.trim()
                    : typeof input.reason === 'string' && input.reason.trim()
                        ? input.reason.trim()
                        : undefined,
                ...(shiftId ? { shiftId } : {}),
                createdBy: actorObjId,
            },
        ], { session });
        // Commit Outbox inside transaction (never call external gateway inside tx!)
        await Outbox.create([
            {
                eventKey: `payment.refund:${String(paymentId)}`,
                topic: 'payment.refund',
                payload: {
                    paymentId: String(paymentId),
                    orderId: String(order._id),
                    orderCode: order.code,
                    returnId: linkedReturn ? String(linkedReturn._id) : undefined,
                    amount: amountBigInt.toString(),
                    method,
                    reason: input.reason,
                },
                status: 'pending',
                attempts: 0,
                maxAttempts: 5,
                nextAttemptAt: now,
            },
        ], { session });
        const dto = toPaymentDTO(payment.toObject(), order.code);
        await writeAuditLog({
            actorId: actor._id,
            action: 'refund.requested',
            targetType: 'payment',
            targetId: String(paymentId),
            requestId,
            changedFields: {
                orderId: String(order._id),
                orderCode: order.code,
                amount: amountBigInt.toString(),
                returnId: linkedReturn ? String(linkedReturn._id) : undefined,
            },
        }, session);
        if (idempotencyKey) {
            await saveIdempotency({
                actorScope,
                operation,
                key: idempotencyKey,
                payloadHash,
                statusCode: 202,
                response: dto,
            }, session);
        }
        return { statusCode: 202, data: dto };
    });
}
export async function confirmRefund(paymentId, input, actor, requestId) {
    if (!isValidObjectId(paymentId)) {
        throw new AppError(400, 'INVALID_ID', 'Mã giao dịch hoàn tiền không hợp lệ.');
    }
    const outcome = input?.outcome || input?.status || 'succeeded';
    if (outcome !== 'succeeded' && outcome !== 'failed') {
        throw new AppError(422, 'VALIDATION_ERROR', 'Kết quả xác nhận hoàn tiền phải là "succeeded" hoặc "failed".', { outcome: 'Giá trị hợp lệ: succeeded | failed.' });
    }
    return runInTransaction(async (session) => {
        const payment = await Payment.findOne({
            _id: new mongoose.Types.ObjectId(paymentId),
            kind: 'refund',
        }).session(session);
        if (!payment) {
            throw new AppError(404, 'REFUND_NOT_FOUND', 'Không tìm thấy giao dịch hoàn tiền.');
        }
        if (payment.status !== 'pending') {
            throw new AppError(409, 'REFUND_ALREADY_FINALIZED', `Giao dịch hoàn tiền đã ở trạng thái "${payment.status}".`);
        }
        const order = await Order.findById(payment.orderId).session(session);
        if (!order) {
            throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng liên kết.');
        }
        const now = new Date();
        const amountBigInt = parseVndBigInt(fromDecimal128(payment.amount));
        const refunded = parseVndBigInt(fromDecimal128(order.financial.refundedAmount));
        const reserved = parseVndBigInt(fromDecimal128(order.financial.refundReserved));
        const updatePaymentFields = {
            status: outcome,
        };
        if (outcome === 'succeeded') {
            updatePaymentFields.succeededAt = now;
        }
        if (typeof input?.evidenceRef === 'string' && input.evidenceRef.trim()) {
            updatePaymentFields.evidenceRef = input.evidenceRef.trim();
        }
        const updatedPayment = await Payment.findOneAndUpdate({ _id: payment._id, kind: 'refund', status: 'pending' }, { $set: updatePaymentFields }, { session, returnDocument: 'after' });
        if (!updatedPayment) {
            throw new AppError(409, 'REFUND_ALREADY_FINALIZED', 'Giao dịch hoàn tiền đã được xử lý trước đó.');
        }
        const newReserved = reserved >= amountBigInt ? reserved - amountBigInt : 0n;
        if (outcome === 'succeeded') {
            const newRefunded = refunded + amountBigInt;
            await Order.updateOne({ _id: order._id }, {
                $set: {
                    'financial.refundReserved': toDecimal128(newReserved),
                    'financial.refundedAmount': toDecimal128(newRefunded),
                },
            }, { session });
            // Mark linked ReturnRecord completed if present
            await ReturnRecord.updateOne({ refundPaymentId: payment._id, status: 'refund_pending' }, { $set: { status: 'completed' } }, { session });
            // Update open shift cashRefunded if cash refund
            if (payment.method === 'cash') {
                const shiftDoc = payment.shiftId
                    ? await ShiftClosing.findOne({ _id: payment.shiftId, status: 'open' }).session(session)
                    : await ShiftClosing.findOne({
                        branchId: order.branchId,
                        status: 'open',
                    })
                        .sort({ openedAt: -1 })
                        .session(session);
                if (shiftDoc) {
                    const openingCash = parseVndBigInt(fromDecimal128(shiftDoc.openingCash));
                    const cashCaptured = parseVndBigInt(fromDecimal128(shiftDoc.cashCaptured));
                    const cashRefunded = parseVndBigInt(fromDecimal128(shiftDoc.cashRefunded)) + amountBigInt;
                    const expectedCash = openingCash + cashCaptured - cashRefunded;
                    await ShiftClosing.updateOne({ _id: shiftDoc._id, status: 'open' }, {
                        $set: {
                            cashRefunded: toDecimal128(cashRefunded),
                            expectedCash: toDecimal128(expectedCash, { allowNegative: true }),
                        },
                    }, { session });
                }
            }
        }
        else {
            // Failed refund: cleanly release refundReserved back to available refundable pool
            await Order.updateOne({ _id: order._id }, {
                $set: {
                    'financial.refundReserved': toDecimal128(newReserved),
                },
            }, { session });
            await ReturnRecord.updateOne({ refundPaymentId: payment._id, status: 'refund_pending' }, { $set: { status: 'approved' } }, { session });
        }
        await writeAuditLog({
            actorId: actor._id,
            action: `refund.${outcome}`,
            targetType: 'payment',
            targetId: String(payment._id),
            requestId,
            changedFields: {
                orderId: String(order._id),
                orderCode: order.code,
                amount: amountBigInt.toString(),
                outcome,
            },
        }, session);
        return toPaymentDTO(updatedPayment.toObject(), order.code);
    });
}
