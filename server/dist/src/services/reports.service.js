import { AppError, hasRolePermission } from '../contracts/types.js';
import { Device, Inventory, Order, Payment, TradeIn, Warranty, } from '../models/operations.models.js';
import { addVnd, fromDecimal128, subVnd } from '../utils/money.js';
const VN_TZ = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 24 * 3600_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function formatVnDate(date) {
    const vn = new Date(date.getTime() + VN_OFFSET_MS);
    const y = vn.getUTCFullYear();
    const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
    const d = String(vn.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}
function validateYmd(value, field) {
    const trimmed = value.trim();
    const m = DATE_RE.exec(trimmed);
    if (!m) {
        throw new AppError(422, 'INVALID_DATE', `Ngày "${value}" phải theo định dạng YYYY-MM-DD.`, {
            [field]: 'Định dạng hợp lệ là YYYY-MM-DD.',
        });
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day) {
        throw new AppError(422, 'INVALID_DATE', `Ngày "${value}" không tồn tại trên lịch.`, {
            [field]: 'Ngày không hợp lệ.',
        });
    }
    return trimmed;
}
/**
 * Converts YYYY-MM-DD boundaries in Asia/Ho_Chi_Minh (+07:00) into [startUtc, endUtc).
 * Example: startDate='2026-11-18', endDate='2026-11-18'
 *   -> startUtc = 2026-11-17T17:00:00.000Z, endUtc = 2026-11-18T17:00:00.000Z (T33).
 */
export function getVietnamDateRangeUtc(startDate, endDate) {
    const todayVn = formatVnDate(new Date());
    const defaultStartVn = formatVnDate(new Date(Date.now() - 29 * DAY_MS));
    let resolvedStart;
    let resolvedEnd;
    if (startDate && endDate) {
        resolvedStart = validateYmd(startDate, 'startDate');
        resolvedEnd = validateYmd(endDate, 'endDate');
    }
    else if (startDate) {
        resolvedStart = validateYmd(startDate, 'startDate');
        resolvedEnd = resolvedStart > todayVn ? resolvedStart : todayVn;
    }
    else if (endDate) {
        resolvedEnd = validateYmd(endDate, 'endDate');
        const endMidnightUtc = new Date(`${resolvedEnd}T00:00:00.000+07:00`);
        resolvedStart = formatVnDate(new Date(endMidnightUtc.getTime() - 29 * DAY_MS));
    }
    else {
        resolvedStart = defaultStartVn;
        resolvedEnd = todayVn;
    }
    const startUtc = new Date(`${resolvedStart}T00:00:00.000+07:00`);
    const endDayStartUtc = new Date(`${resolvedEnd}T00:00:00.000+07:00`);
    const endUtc = new Date(endDayStartUtc.getTime() + DAY_MS);
    if (startUtc.getTime() >= endUtc.getTime()) {
        throw new AppError(422, 'INVALID_DATE_RANGE', 'Ngày bắt đầu (startDate) không được lớn hơn ngày kết thúc (endDate).', { startDate: 'startDate phải <= endDate.' });
    }
    return {
        startDate: resolvedStart,
        endDate: resolvedEnd,
        startUtc,
        endUtc,
        timezone: VN_TZ,
    };
}
async function runCashFlowPipeline(startUtc, endUtc, branchId) {
    const pipeline = [
        {
            $match: {
                status: 'succeeded',
                succeededAt: { $gte: startUtc, $lt: endUtc },
            },
        },
    ];
    if (branchId) {
        pipeline.push({
            $lookup: {
                from: 'orders',
                localField: 'orderId',
                foreignField: '_id',
                as: 'orderDoc',
            },
        }, { $unwind: '$orderDoc' }, { $match: { 'orderDoc.branchId': branchId } });
    }
    pipeline.push({
        $group: {
            _id: {
                $dateToString: {
                    format: '%Y-%m-%d',
                    date: '$succeededAt',
                    timezone: VN_TZ,
                },
            },
            captured: {
                $sum: {
                    $cond: [{ $eq: ['$kind', 'capture'] }, '$amount', 0],
                },
            },
            refunded: {
                $sum: {
                    $cond: [{ $eq: ['$kind', 'refund'] }, '$amount', 0],
                },
            },
            captureCount: {
                $sum: {
                    $cond: [{ $eq: ['$kind', 'capture'] }, 1, 0],
                },
            },
            refundCount: {
                $sum: {
                    $cond: [{ $eq: ['$kind', 'refund'] }, 1, 0],
                },
            },
        },
    }, { $sort: { _id: 1 } });
    return Payment.aggregate(pipeline);
}
export async function getCashFlowReport(query) {
    const range = query.date
        ? getVietnamDateRangeUtc(query.date, query.date)
        : getVietnamDateRangeUtc(query.startDate, query.endDate);
    const branchId = typeof query.branchId === 'string' && query.branchId.trim()
        ? query.branchId.trim().toUpperCase()
        : undefined;
    const rawRows = await runCashFlowPipeline(range.startUtc, range.endUtc, branchId);
    let totalCaptured = '0';
    let totalRefunded = '0';
    let captureCount = 0;
    let refundCount = 0;
    const data = rawRows.map((row) => {
        const captured = fromDecimal128(row.captured);
        const refunded = fromDecimal128(row.refunded);
        const netCash = subVnd(captured, refunded, { allowNegative: true });
        totalCaptured = addVnd(totalCaptured, captured);
        totalRefunded = addVnd(totalRefunded, refunded);
        captureCount += row.captureCount;
        refundCount += row.refundCount;
        return {
            _id: row._id,
            date: row._id,
            captured,
            refunded,
            netCash,
            captureCount: row.captureCount,
            refundCount: row.refundCount,
        };
    });
    const totalNetCash = subVnd(totalCaptured, totalRefunded, { allowNegative: true });
    return {
        period: {
            startDate: range.startDate,
            endDate: range.endDate,
            startUtc: range.startUtc.toISOString(),
            endUtc: range.endUtc.toISOString(),
            timezone: range.timezone,
        },
        ...(branchId ? { branchId } : {}),
        totals: {
            capturedCash: totalCaptured,
            refundedCash: totalRefunded,
            netCash: totalNetCash,
            captureCount,
            refundCount,
        },
        data,
    };
}
export async function getSummaryReport(query, user) {
    const range = query.date
        ? getVietnamDateRangeUtc(query.date, query.date)
        : getVietnamDateRangeUtc(query.startDate, query.endDate);
    const branchId = typeof query.branchId === 'string' && query.branchId.trim()
        ? query.branchId.trim().toUpperCase()
        : undefined;
    const canViewCost = hasRolePermission(user.roles, 'reports:cost', user.canViewCost);
    // 1. Orders Aggregation Pipeline (completed & delivered_pending_settlement in [startUtc, endUtc))
    const orderMatch = {
        status: { $in: ['completed', 'delivered_pending_settlement'] },
        $or: [
            { fulfilledAt: { $gte: range.startUtc, $lt: range.endUtc } },
            { fulfilledAt: null, createdAt: { $gte: range.startUtc, $lt: range.endUtc } },
        ],
    };
    if (branchId)
        orderMatch.branchId = branchId;
    const facetStages = {
        totals: [
            {
                $group: {
                    _id: null,
                    orderCount: { $sum: 1 },
                    salesRevenue: { $sum: '$total' },
                },
            },
        ],
        dailyRevenue: [
            {
                $group: {
                    _id: {
                        $dateToString: {
                            format: '%Y-%m-%d',
                            date: '$reportAt',
                            timezone: VN_TZ,
                        },
                    },
                    salesRevenue: { $sum: '$total' },
                    orderCount: { $sum: 1 },
                },
            },
            { $sort: { _id: 1 } },
        ],
        topProducts: [
            { $unwind: '$items' },
            {
                $group: {
                    _id: { sku: '$items.sku', productName: '$items.productName' },
                    quantity: { $sum: '$items.quantity' },
                    revenue: { $sum: '$items.finalPrice' },
                },
            },
            { $sort: { revenue: -1, quantity: -1 } },
            { $limit: 10 },
        ],
    };
    if (canViewCost) {
        facetStages.costTotals = [
            { $unwind: '$items' },
            {
                $project: {
                    itemCost: {
                        $cond: [
                            {
                                $and: [
                                    { $eq: ['$items.trackingMode', 'bulk'] },
                                    { $eq: [{ $size: { $ifNull: ['$items.unitCosts', []] } }, 1] },
                                ],
                            },
                            {
                                $multiply: [
                                    { $arrayElemAt: ['$items.unitCosts', 0] },
                                    '$items.quantity',
                                ],
                            },
                            { $sum: { $ifNull: ['$items.unitCosts', []] } },
                        ],
                    },
                },
            },
            {
                $group: {
                    _id: null,
                    totalCost: { $sum: '$itemCost' },
                },
            },
        ];
    }
    const orderPipeline = [
        { $match: orderMatch },
        {
            $addFields: {
                reportAt: { $ifNull: ['$fulfilledAt', '$createdAt'] },
            },
        },
        {
            $facet: facetStages,
        },
    ];
    // 2. Trade-in Aggregation Pipeline (explicitly separate from salesRevenue & refundedCash!)
    const tradeInMatch = {
        status: { $in: ['purchased', 'resale_ready'] },
        purchasedAt: { $gte: range.startUtc, $lt: range.endUtc },
    };
    if (branchId)
        tradeInMatch.branchId = branchId;
    // 3. Devices status & Inventory bucket aggregations
    const deviceBranchMatch = branchId ? { branchId } : {};
    // 4. Warranties aggregation
    const warrantyPipeline = [
        {
            $match: {
                createdAt: { $gte: range.startUtc, $lt: range.endUtc },
            },
        },
    ];
    if (branchId) {
        warrantyPipeline.push({
            $lookup: {
                from: 'devices',
                localField: 'deviceId',
                foreignField: '_id',
                as: 'deviceDoc',
            },
        }, { $unwind: '$deviceDoc' }, { $match: { 'deviceDoc.branchId': branchId } });
    }
    warrantyPipeline.push({ $count: 'count' });
    const [orderAggArr, cashRows, tradeInAggArr, warrantyAggArr, soldDevicesTotal, soldDevicesInPeriod, deviceStatusAgg, inventoryBucketAgg,] = await Promise.all([
        Order.aggregate(orderPipeline),
        runCashFlowPipeline(range.startUtc, range.endUtc, branchId),
        TradeIn.aggregate([
            { $match: tradeInMatch },
            {
                $group: {
                    _id: null,
                    tradeInCount: { $sum: 1 },
                    tradeInOutflow: {
                        $sum: { $ifNull: ['$approvedPrice', '$proposedPrice'] },
                    },
                },
            },
        ]),
        Warranty.aggregate(warrantyPipeline),
        Device.countDocuments({
            ...deviceBranchMatch,
            $or: [{ status: 'sold' }, { soldAt: { $exists: true } }],
        }),
        Device.countDocuments({
            ...deviceBranchMatch,
            soldAt: { $gte: range.startUtc, $lt: range.endUtc },
        }),
        Device.aggregate([
            { $match: deviceBranchMatch },
            { $group: { _id: '$status', count: { $sum: 1 } } },
        ]),
        Inventory.aggregate([
            { $match: deviceBranchMatch },
            {
                $group: {
                    _id: null,
                    stock: { $sum: '$stock' },
                    reserved: { $sum: '$reserved' },
                    shipped: { $sum: '$shipped' },
                    quarantined: { $sum: '$quarantined' },
                },
            },
        ]),
    ]);
    const orderFacet = orderAggArr[0];
    const salesRevenue = orderFacet?.totals[0]
        ? fromDecimal128(orderFacet.totals[0].salesRevenue)
        : '0';
    const orderCount = orderFacet?.totals[0]?.orderCount ?? 0;
    let capturedCash = '0';
    let refundedCash = '0';
    const dailyCash = cashRows.map((row) => {
        const captured = fromDecimal128(row.captured);
        const refunded = fromDecimal128(row.refunded);
        const netCash = subVnd(captured, refunded, { allowNegative: true });
        capturedCash = addVnd(capturedCash, captured);
        refundedCash = addVnd(refundedCash, refunded);
        return {
            _id: row._id,
            date: row._id,
            captured,
            refunded,
            netCash,
            captureCount: row.captureCount,
            refundCount: row.refundCount,
        };
    });
    const netCash = subVnd(capturedCash, refundedCash, { allowNegative: true });
    const tradeInRow = tradeInAggArr[0];
    const tradeInCount = tradeInRow?.tradeInCount ?? 0;
    const tradeInOutflow = tradeInRow ? fromDecimal128(tradeInRow.tradeInOutflow) : '0';
    const warrantyCount = warrantyAggArr[0]?.count ?? 0;
    const warrantyRate = soldDevicesTotal > 0 ? Math.round((warrantyCount / soldDevicesTotal) * 10000) / 100 : 0;
    const inventoryByStatus = {
        available: 0,
        reserved: 0,
        shipped: 0,
        sold: 0,
        quarantined: 0,
        return_to_supplier: 0,
        written_off: 0,
    };
    for (const row of deviceStatusAgg) {
        if (row._id in inventoryByStatus) {
            inventoryByStatus[row._id] = row.count;
        }
    }
    const bucketRow = inventoryBucketAgg[0];
    const inventoryBuckets = {
        stock: bucketRow?.stock ?? 0,
        reserved: bucketRow?.reserved ?? 0,
        shipped: bucketRow?.shipped ?? 0,
        quarantined: bucketRow?.quarantined ?? 0,
    };
    const dailyRevenue = (orderFacet?.dailyRevenue ?? []).map((d) => ({
        date: d._id,
        salesRevenue: fromDecimal128(d.salesRevenue),
        orderCount: d.orderCount,
    }));
    // Build unified chronological dailySeries (zero-filling dates for ranges <= 90 days so Bar & Area charts render smoothly)
    const revByDate = new Map(dailyRevenue.map((r) => [r.date, r]));
    const cashByDate = new Map(dailyCash.map((c) => [c.date, c]));
    const dailySeries = [];
    const totalDays = Math.round((range.endUtc.getTime() - range.startUtc.getTime()) / DAY_MS);
    if (totalDays > 0 && totalDays <= 90 && (revByDate.size > 0 || cashByDate.size > 0)) {
        for (let i = 0; i < totalDays; i += 1) {
            const dayDate = formatVnDate(new Date(range.startUtc.getTime() + i * DAY_MS));
            const rev = revByDate.get(dayDate);
            const cash = cashByDate.get(dayDate);
            dailySeries.push({
                date: dayDate,
                revenue: Number(rev?.salesRevenue ?? 0),
                captured: Number(cash?.captured ?? 0),
                refunded: Number(cash?.refunded ?? 0),
                orders: rev?.orderCount ?? 0,
            });
        }
    }
    else {
        const allDates = Array.from(new Set([...revByDate.keys(), ...cashByDate.keys()])).sort();
        for (const dayDate of allDates) {
            const rev = revByDate.get(dayDate);
            const cash = cashByDate.get(dayDate);
            dailySeries.push({
                date: dayDate,
                revenue: Number(rev?.salesRevenue ?? 0),
                captured: Number(cash?.captured ?? 0),
                refunded: Number(cash?.refunded ?? 0),
                orders: rev?.orderCount ?? 0,
            });
        }
    }
    const summary = {
        period: {
            startDate: range.startDate,
            endDate: range.endDate,
            startUtc: range.startUtc.toISOString(),
            endUtc: range.endUtc.toISOString(),
            timezone: range.timezone,
        },
        ...(branchId ? { branchId } : {}),
        salesRevenue,
        orderCount,
        capturedCash,
        refundedCash,
        netCash,
        tradeInOutflow,
        tradeInCount,
        warrantyCount,
        soldDevicesTotal,
        soldDevicesInPeriod,
        warrantyRate,
        warrantyRateDefinition: 'warranties_created_in_period / total_devices_sold_in_system (%)',
        topProducts: (orderFacet?.topProducts ?? []).map((p) => ({
            sku: p._id.sku,
            productName: p._id.productName,
            quantity: p.quantity,
            unitsSold: p.quantity,
            revenue: fromDecimal128(p.revenue),
        })),
        dailyRevenue,
        dailyCash,
        dailySeries,
        inventoryByStatus,
        inventoryBuckets,
    };
    // ONLY expose cost & gross profit when user holds reports:cost permission!
    if (canViewCost) {
        const totalCost = orderFacet?.costTotals[0]
            ? fromDecimal128(orderFacet.costTotals[0].totalCost)
            : '0';
        summary.totalCost = totalCost;
        summary.grossProfit = subVnd(salesRevenue, totalCost, { allowNegative: true });
    }
    return summary;
}
