import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';
import { ALL_ROLES } from '../contracts/types.js';
export const MIGRATION_VERSION = 'v1_g5_core_validators_and_indexes';
const DEVICE_STATUSES = [
    'available',
    'reserved',
    'shipped',
    'sold',
    'quarantined',
    'return_to_supplier',
    'written_off',
];
const NON_RESERVED_DEVICE_STATUSES = DEVICE_STATUSES.filter((s) => s !== 'reserved');
const ORDER_STATUSES = [
    'pending_payment',
    'confirmed_cod',
    'paid',
    'shipped',
    'delivered_pending_settlement',
    'completed',
    'returning',
    'cancelled',
];
const PAYMENT_METHODS = ['cash', 'transfer', 'cod', 'card'];
const VALIDATORS = [
    {
        collection: 'categories',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: ['code', 'name', 'slug', 'trackingMode', 'attributes', 'active', 'schemaVersion'],
                properties: {
                    code: { bsonType: 'string', minLength: 1, maxLength: 64 },
                    name: { bsonType: 'string', minLength: 1, maxLength: 120 },
                    slug: { bsonType: 'string', minLength: 1, maxLength: 120 },
                    trackingMode: { enum: ['serialized', 'bulk'] },
                    active: { bsonType: 'bool' },
                    schemaVersion: { bsonType: ['int', 'long'], minimum: 1 },
                    attributes: {
                        bsonType: 'array',
                        maxItems: 50,
                        items: {
                            bsonType: 'object',
                            required: ['key', 'label', 'type', 'required'],
                            properties: {
                                key: { bsonType: 'string', minLength: 1, maxLength: 50 },
                                label: { bsonType: 'string', minLength: 1, maxLength: 100 },
                                type: { enum: ['string', 'number', 'boolean', 'enum', 'array'] },
                                required: { bsonType: 'bool' },
                                filterable: { bsonType: 'bool' },
                                unit: { bsonType: 'string' },
                                options: { bsonType: 'array', items: { bsonType: 'string' } },
                            },
                        },
                    },
                },
            },
        },
    },
    {
        collection: 'products',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'name',
                    'slug',
                    'categoryId',
                    'brand',
                    'trackingMode',
                    'specifications',
                    'variants',
                    'minPrice',
                    'active',
                    'schemaVersion',
                ],
                properties: {
                    name: { bsonType: 'string', minLength: 1, maxLength: 200 },
                    slug: { bsonType: 'string', minLength: 1, maxLength: 160 },
                    categoryId: { bsonType: 'objectId' },
                    brand: { bsonType: 'string', minLength: 1, maxLength: 100 },
                    trackingMode: { enum: ['serialized', 'bulk'] },
                    specifications: { bsonType: 'object' },
                    minPrice: { bsonType: 'decimal', minimum: 0 },
                    active: { bsonType: 'bool' },
                    schemaVersion: { bsonType: ['int', 'long'], minimum: 1 },
                    variants: {
                        bsonType: 'array',
                        minItems: 1,
                        maxItems: 100,
                        items: {
                            bsonType: 'object',
                            required: ['sku', 'color', 'price', 'warrantyMonths', 'active'],
                            properties: {
                                sku: { bsonType: 'string', minLength: 2, maxLength: 64 },
                                color: { bsonType: 'string', minLength: 1, maxLength: 60 },
                                price: { bsonType: 'decimal', minimum: 0 },
                                originalPrice: { bsonType: 'decimal', minimum: 0 },
                                warrantyMonths: { bsonType: ['int', 'long'], minimum: 0 },
                                active: { bsonType: 'bool' },
                            },
                        },
                    },
                },
            },
        },
    },
    {
        collection: 'devices',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'sku',
                    'productId',
                    'branchId',
                    'locationId',
                    'identifiers',
                    'status',
                    'ownership',
                    'condition',
                    'currentCost',
                ],
                properties: {
                    sku: { bsonType: 'string', minLength: 2, maxLength: 64 },
                    productId: { bsonType: 'objectId' },
                    branchId: { bsonType: 'string', minLength: 1 },
                    locationId: { bsonType: 'string', minLength: 1 },
                    imei: { bsonType: 'string', pattern: '^[0-9]{15}$' },
                    secondaryImei: { bsonType: 'string', pattern: '^[0-9]{15}$' },
                    serialNumber: { bsonType: 'string', minLength: 3, maxLength: 64 },
                    identifiers: {
                        bsonType: 'array',
                        minItems: 1,
                        items: { bsonType: 'string', minLength: 4 },
                    },
                    status: { enum: DEVICE_STATUSES },
                    ownership: { enum: ['store', 'customer'] },
                    condition: {
                        bsonType: 'object',
                        required: ['grade'],
                        properties: {
                            grade: { enum: ['new', 'like_new', 'good', 'fair', 'damaged'] },
                            batteryHealth: { bsonType: ['int', 'long', 'double'], minimum: 0, maximum: 100 },
                        },
                    },
                    currentCost: { bsonType: 'decimal', minimum: 0 },
                    reservedOrderId: { bsonType: 'objectId' },
                    reservationExpiresAt: { bsonType: 'date' },
                    soldOrderId: { bsonType: 'objectId' },
                    soldAt: { bsonType: 'date' },
                    warrantyExpiresAt: { bsonType: 'date' },
                },
                allOf: [
                    {
                        anyOf: [
                            {
                                properties: { status: { enum: ['reserved'] } },
                                required: ['reservedOrderId', 'reservationExpiresAt'],
                            },
                            {
                                properties: { status: { enum: NON_RESERVED_DEVICE_STATUSES } },
                                not: {
                                    anyOf: [
                                        { required: ['reservedOrderId'] },
                                        { required: ['reservationExpiresAt'] },
                                    ],
                                },
                            },
                        ],
                    },
                ],
            },
        },
    },
    {
        collection: 'inventory',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'sku',
                    'productId',
                    'trackingMode',
                    'branchId',
                    'stock',
                    'reserved',
                    'shipped',
                    'quarantined',
                ],
                properties: {
                    sku: { bsonType: 'string', minLength: 2, maxLength: 64 },
                    productId: { bsonType: 'objectId' },
                    trackingMode: { enum: ['serialized', 'bulk'] },
                    branchId: { bsonType: 'string', minLength: 1 },
                    stock: { bsonType: ['int', 'long'], minimum: 0 },
                    reserved: { bsonType: ['int', 'long'], minimum: 0 },
                    shipped: { bsonType: ['int', 'long'], minimum: 0 },
                    quarantined: { bsonType: ['int', 'long'], minimum: 0 },
                },
            },
        },
    },
    {
        collection: 'orders',
        validator: {
            $and: [
                {
                    $jsonSchema: {
                        bsonType: 'object',
                        required: [
                            'code',
                            'channel',
                            'branchId',
                            'customerName',
                            'status',
                            'currency',
                            'items',
                            'subtotal',
                            'discountTotal',
                            'deliveryFee',
                            'total',
                            'paymentMethod',
                            'financial',
                        ],
                        properties: {
                            code: { bsonType: 'string', minLength: 3 },
                            channel: { enum: ['store', 'online'] },
                            branchId: { bsonType: 'string', minLength: 1 },
                            customerName: { bsonType: 'string', minLength: 1 },
                            status: { enum: ORDER_STATUSES },
                            currency: { enum: ['VND'] },
                            paymentMethod: { enum: PAYMENT_METHODS },
                            subtotal: { bsonType: 'decimal', minimum: 0 },
                            discountTotal: { bsonType: 'decimal', minimum: 0 },
                            deliveryFee: { bsonType: 'decimal', minimum: 0 },
                            total: { bsonType: 'decimal', minimum: 0 },
                            financial: {
                                bsonType: 'object',
                                required: ['capturedAmount', 'refundedAmount', 'refundReserved'],
                                properties: {
                                    capturedAmount: { bsonType: 'decimal', minimum: 0 },
                                    refundedAmount: { bsonType: 'decimal', minimum: 0 },
                                    refundReserved: { bsonType: 'decimal', minimum: 0 },
                                },
                            },
                            items: {
                                bsonType: 'array',
                                minItems: 1,
                                maxItems: 50,
                                items: {
                                    bsonType: 'object',
                                    required: [
                                        'sku',
                                        'productId',
                                        'productName',
                                        'trackingMode',
                                        'quantity',
                                        'unitPrice',
                                        'discount',
                                        'finalPrice',
                                        'warrantyMonths',
                                    ],
                                    properties: {
                                        sku: { bsonType: 'string', minLength: 2 },
                                        productId: { bsonType: 'objectId' },
                                        productName: { bsonType: 'string', minLength: 1 },
                                        trackingMode: { enum: ['serialized', 'bulk'] },
                                        deviceIds: {
                                            bsonType: 'array',
                                            maxItems: 10,
                                            items: { bsonType: 'objectId' },
                                        },
                                        quantity: { bsonType: ['int', 'long'], minimum: 1 },
                                        unitPrice: { bsonType: 'decimal', minimum: 0 },
                                        discount: { bsonType: 'decimal', minimum: 0 },
                                        finalPrice: { bsonType: 'decimal', minimum: 0 },
                                        warrantyMonths: { bsonType: ['int', 'long'], minimum: 0 },
                                    },
                                },
                            },
                        },
                    },
                },
                {
                    $expr: {
                        $lte: [
                            {
                                $sum: {
                                    $map: {
                                        input: { $ifNull: ['$items', []] },
                                        as: 'it',
                                        in: { $size: { $ifNull: ['$$it.deviceIds', []] } },
                                    },
                                },
                            },
                            10,
                        ],
                    },
                },
                {
                    $expr: {
                        $lte: [
                            { $add: ['$financial.refundedAmount', '$financial.refundReserved'] },
                            '$financial.capturedAmount',
                        ],
                    },
                },
            ],
        },
    },
    {
        collection: 'payments',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'orderId',
                    'kind',
                    'status',
                    'method',
                    'amount',
                    'currency',
                    'provider',
                    'providerTransactionId',
                ],
                properties: {
                    orderId: { bsonType: 'objectId' },
                    kind: { enum: ['capture', 'refund'] },
                    status: { enum: ['pending', 'succeeded', 'failed'] },
                    method: { enum: PAYMENT_METHODS },
                    amount: { bsonType: 'decimal', minimum: 0 },
                    currency: { enum: ['VND'] },
                    provider: { bsonType: 'string', minLength: 1 },
                    providerTransactionId: { bsonType: 'string', minLength: 1 },
                },
            },
        },
    },
    {
        collection: 'returns',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'code',
                    'orderId',
                    'deviceId',
                    'sku',
                    'reason',
                    'type',
                    'status',
                    'approvedRefund',
                    'createdBy',
                ],
                properties: {
                    code: { bsonType: 'string', minLength: 3 },
                    orderId: { bsonType: 'objectId' },
                    deviceId: { bsonType: 'objectId' },
                    sku: { bsonType: 'string', minLength: 2 },
                    reason: { bsonType: 'string', minLength: 1 },
                    type: { enum: ['refund', 'exchange'] },
                    status: {
                        enum: ['requested', 'inspected', 'approved', 'refund_pending', 'completed', 'rejected'],
                    },
                    approvedRefund: { bsonType: 'decimal', minimum: 0 },
                    createdBy: { bsonType: 'objectId' },
                },
            },
        },
    },
    {
        collection: 'warranties',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'code',
                    'deviceId',
                    'sku',
                    'customerName',
                    'customerPhone',
                    'inWarranty',
                    'status',
                    'custodyStatus',
                    'issueDescription',
                ],
                properties: {
                    code: { bsonType: 'string', minLength: 3 },
                    deviceId: { bsonType: 'objectId' },
                    sku: { bsonType: 'string', minLength: 2 },
                    customerName: { bsonType: 'string', minLength: 1 },
                    customerPhone: { bsonType: 'string', minLength: 1 },
                    inWarranty: { bsonType: 'bool' },
                    status: {
                        enum: [
                            'received',
                            'diagnosing',
                            'waiting_customer_approval',
                            'repairing',
                            'sent_to_brand',
                            'ready_for_pickup',
                            'completed',
                            'rejected',
                        ],
                    },
                    custodyStatus: { enum: ['store_custody', 'returned_to_customer'] },
                    issueDescription: { bsonType: 'string', minLength: 1 },
                    estimatedFee: { bsonType: 'decimal', minimum: 0 },
                    approvedFee: { bsonType: 'decimal', minimum: 0 },
                },
            },
        },
    },
    {
        collection: 'trade_ins',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'code',
                    'branchId',
                    'customerName',
                    'customerPhone',
                    'origin',
                    'sku',
                    'imei',
                    'inspection',
                    'proposedPrice',
                    'status',
                    'inspectedBy',
                ],
                properties: {
                    code: { bsonType: 'string', minLength: 3 },
                    branchId: { bsonType: 'string', minLength: 1 },
                    origin: { enum: ['store_sold', 'external'] },
                    sku: { bsonType: 'string', minLength: 2 },
                    imei: { bsonType: 'string', pattern: '^[0-9]{15}$' },
                    proposedPrice: { bsonType: 'decimal', minimum: 0 },
                    approvedPrice: { bsonType: 'decimal', minimum: 0 },
                    resalePrice: { bsonType: 'decimal', minimum: 0 },
                    status: {
                        enum: ['inspected', 'quoted', 'approved', 'purchased', 'resale_ready', 'rejected', 'cancelled'],
                    },
                    inspectedBy: { bsonType: 'objectId' },
                },
            },
        },
    },
    {
        collection: 'promotions',
        validator: {
            $and: [
                {
                    $jsonSchema: {
                        bsonType: 'object',
                        required: [
                            'code',
                            'name',
                            'type',
                            'value',
                            'startAt',
                            'endAt',
                            'quota',
                            'reservedCount',
                            'usedCount',
                            'active',
                        ],
                        properties: {
                            code: { bsonType: 'string', minLength: 2 },
                            name: { bsonType: 'string', minLength: 1 },
                            type: { enum: ['fixed', 'percent'] },
                            value: { bsonType: 'decimal', minimum: 0 },
                            maxDiscount: { bsonType: 'decimal', minimum: 0 },
                            minOrderTotal: { bsonType: 'decimal', minimum: 0 },
                            startAt: { bsonType: 'date' },
                            endAt: { bsonType: 'date' },
                            quota: { bsonType: ['int', 'long'], minimum: 0 },
                            reservedCount: { bsonType: ['int', 'long'], minimum: 0 },
                            usedCount: { bsonType: ['int', 'long'], minimum: 0 },
                            active: { bsonType: 'bool' },
                        },
                    },
                },
                {
                    $expr: {
                        $lte: [{ $add: ['$reservedCount', '$usedCount'] }, '$quota'],
                    },
                },
                {
                    $expr: {
                        $lt: ['$startAt', '$endAt'],
                    },
                },
            ],
        },
    },
    {
        collection: 'users',
        validator: {
            $jsonSchema: {
                bsonType: 'object',
                required: [
                    'name',
                    'email',
                    'passwordHash',
                    'role',
                    'roles',
                    'canViewCost',
                    'active',
                    'sessionVersion',
                ],
                properties: {
                    name: { bsonType: 'string', minLength: 1, maxLength: 100 },
                    email: { bsonType: 'string', minLength: 3, maxLength: 254 },
                    passwordHash: { bsonType: 'string', minLength: 20 },
                    role: { enum: [...ALL_ROLES] },
                    roles: {
                        bsonType: 'array',
                        minItems: 1,
                        items: { enum: [...ALL_ROLES] },
                    },
                    canViewCost: { bsonType: 'bool' },
                    active: { bsonType: 'bool' },
                    sessionVersion: { bsonType: ['int', 'long'], minimum: 1 },
                },
            },
        },
    },
];
const INDEXES = [
    // categories
    { collection: 'categories', spec: { code: 1 }, options: { unique: true, name: 'uq_categories_code' } },
    { collection: 'categories', spec: { slug: 1 }, options: { unique: true, name: 'uq_categories_slug' } },
    // products
    { collection: 'products', spec: { slug: 1 }, options: { unique: true, name: 'uq_products_slug' } },
    {
        collection: 'products',
        spec: { 'variants.sku': 1 },
        options: {
            unique: true,
            partialFilterExpression: { 'variants.sku': { $type: 'string' } },
            name: 'uq_products_variants_sku',
        },
    },
    {
        collection: 'products',
        spec: { 'specifications.$**': 1 },
        options: { name: 'idx_products_specs_wildcard' },
    },
    {
        collection: 'products',
        spec: { categoryId: 1, brand: 1, active: 1 },
        options: { name: 'idx_products_cat_brand_active' },
    },
    {
        collection: 'products',
        spec: { active: 1, minPrice: 1, _id: -1 },
        options: { name: 'idx_products_active_minPrice' },
    },
    // devices
    {
        collection: 'devices',
        spec: { identifiers: 1 },
        options: { unique: true, name: 'uq_devices_identifiers' },
    },
    {
        collection: 'devices',
        spec: { imei: 1 },
        options: {
            unique: true,
            partialFilterExpression: { imei: { $type: 'string' } },
            name: 'uq_devices_imei_partial',
        },
    },
    {
        collection: 'devices',
        spec: { sku: 1, branchId: 1, status: 1, _id: 1 },
        options: { name: 'idx_devices_sku_branch_status_id' },
    },
    {
        collection: 'devices',
        spec: { reservedOrderId: 1 },
        options: { sparse: true, name: 'idx_devices_reservedOrderId_sparse' },
    },
    // device_events
    {
        collection: 'device_events',
        spec: { deviceId: 1, occurredAt: -1, _id: -1 },
        options: { name: 'idx_device_events_timeline' },
    },
    {
        collection: 'device_events',
        spec: { deviceId: 1, sourceType: 1, sourceId: 1, type: 1 },
        options: { unique: true, name: 'uq_device_events_source' },
    },
    // inventory & inventory_movements
    {
        collection: 'inventory',
        spec: { sku: 1, branchId: 1 },
        options: { unique: true, name: 'uq_inventory_sku_branch' },
    },
    {
        collection: 'inventory_movements',
        spec: { sku: 1, branchId: 1, occurredAt: -1 },
        options: { name: 'idx_inventory_movements_sku_branch_time' },
    },
    // orders
    { collection: 'orders', spec: { code: 1 }, options: { unique: true, name: 'uq_orders_code' } },
    {
        collection: 'orders',
        spec: { customerId: 1, createdAt: -1, _id: -1 },
        options: { name: 'idx_orders_customer_created' },
    },
    {
        collection: 'orders',
        spec: { status: 1, reservationExpiresAt: 1 },
        options: { name: 'idx_orders_status_reservationExpires' },
    },
    // customers
    {
        collection: 'customers',
        spec: { emailNormalized: 1 },
        options: {
            unique: true,
            partialFilterExpression: { emailNormalized: { $type: 'string' } },
            name: 'uq_customers_email_partial',
        },
    },
    {
        collection: 'customers',
        spec: { phoneNormalized: 1 },
        options: {
            unique: true,
            partialFilterExpression: { phoneNormalized: { $type: 'string' } },
            name: 'uq_customers_phone_partial',
        },
    },
    // master data
    { collection: 'branches', spec: { code: 1 }, options: { unique: true, name: 'uq_branches_code' } },
    {
        collection: 'locations',
        spec: { branchId: 1, code: 1 },
        options: { unique: true, name: 'uq_locations_branch_code' },
    },
    { collection: 'suppliers', spec: { code: 1 }, options: { unique: true, name: 'uq_suppliers_code' } },
    // purchasing & receipts
    {
        collection: 'purchase_orders',
        spec: { code: 1 },
        options: { unique: true, name: 'uq_purchase_orders_code' },
    },
    {
        collection: 'goods_receipts',
        spec: { code: 1 },
        options: { unique: true, name: 'uq_goods_receipts_code' },
    },
    // payments
    {
        collection: 'payments',
        spec: { provider: 1, providerTransactionId: 1 },
        options: { unique: true, name: 'uq_payments_provider_tx' },
    },
    {
        collection: 'payments',
        spec: { status: 1, succeededAt: 1 },
        options: { name: 'idx_payments_status_succeededAt' },
    },
    {
        collection: 'payments',
        spec: { orderId: 1, createdAt: -1 },
        options: { name: 'idx_payments_order_created' },
    },
    // returns
    { collection: 'returns', spec: { code: 1 }, options: { unique: true, name: 'uq_returns_code' } },
    {
        collection: 'returns',
        spec: { deviceId: 1 },
        options: {
            unique: true,
            partialFilterExpression: {
                status: { $in: ['requested', 'inspected', 'approved', 'refund_pending'] },
            },
            name: 'uq_returns_open_device_partial',
        },
    },
    // shipments
    {
        collection: 'shipments',
        spec: { carrier: 1, trackingCode: 1 },
        options: { unique: true, name: 'uq_shipments_carrier_tracking' },
    },
    { collection: 'shipments', spec: { code: 1 }, options: { unique: true, name: 'uq_shipments_code' } },
    // warranties
    { collection: 'warranties', spec: { code: 1 }, options: { unique: true, name: 'uq_warranties_code' } },
    {
        collection: 'warranties',
        spec: { deviceId: 1, createdAt: -1 },
        options: { name: 'idx_warranties_device_created' },
    },
    // trade_ins
    { collection: 'trade_ins', spec: { code: 1 }, options: { unique: true, name: 'uq_trade_ins_code' } },
    {
        collection: 'trade_ins',
        spec: { imei: 1, createdAt: -1 },
        options: { name: 'idx_trade_ins_imei_created' },
    },
    // promotions
    { collection: 'promotions', spec: { code: 1 }, options: { unique: true, name: 'uq_promotions_code' } },
    // stock_counts & shift_closings
    { collection: 'stock_counts', spec: { code: 1 }, options: { unique: true, name: 'uq_stock_counts_code' } },
    {
        collection: 'shift_closings',
        spec: { code: 1 },
        options: { unique: true, name: 'uq_shift_closings_code' },
    },
    {
        collection: 'shift_closings',
        spec: { cashierId: 1, status: 1 },
        options: { name: 'idx_shift_closings_cashier_status' },
    },
    // audit_logs
    { collection: 'audit_logs', spec: { occurredAt: -1 }, options: { name: 'idx_audit_logs_occurredAt' } },
    {
        collection: 'audit_logs',
        spec: { targetType: 1, targetId: 1, occurredAt: -1 },
        options: { name: 'idx_audit_logs_target' },
    },
    // external_events
    {
        collection: 'external_events',
        spec: { source: 1, eventId: 1 },
        options: { unique: true, name: 'uq_external_events_source_event' },
    },
    // outbox
    { collection: 'outbox', spec: { eventKey: 1 }, options: { unique: true, name: 'uq_outbox_eventKey' } },
    {
        collection: 'outbox',
        spec: { status: 1, nextAttemptAt: 1, leaseUntil: 1 },
        options: { name: 'idx_outbox_poll' },
    },
    // idempotency_keys
    {
        collection: 'idempotency_keys',
        spec: { actorScope: 1, operation: 1, key: 1 },
        options: { unique: true, name: 'uq_idempotency_actor_op_key' },
    },
    {
        collection: 'idempotency_keys',
        spec: { expiresAt: 1 },
        options: { expireAfterSeconds: 0, name: 'ttl_idempotency_expiresAt' },
    },
    // users
    { collection: 'users', spec: { email: 1 }, options: { unique: true, name: 'email_1' } },
    // store_settings
    { collection: 'store_settings', spec: { key: 1 }, options: { unique: true, name: 'uq_store_settings_key' } },
];
const EXTRA_COLLECTIONS = [
    'branches',
    'locations',
    'customers',
    'suppliers',
    'device_events',
    'inventory_movements',
    'purchase_orders',
    'goods_receipts',
    'shipments',
    'stock_counts',
    'shift_closings',
    'audit_logs',
    'external_events',
    'outbox',
    'idempotency_keys',
    'store_settings',
    'schema_migrations',
];
async function ensureCollection(db, name, validator) {
    const existing = await db.listCollections({ name }, { nameOnly: true }).toArray();
    if (existing.length === 0) {
        try {
            if (validator) {
                await db.createCollection(name, {
                    validator,
                    validationLevel: 'strict',
                    validationAction: 'error',
                });
            }
            else {
                await db.createCollection(name);
            }
            return;
        }
        catch (err) {
            const code = typeof err === 'object' && err !== null && 'code' in err
                ? err.code
                : undefined;
            // 48 = NamespaceExists (e.g. Mongoose autoCreate raced with createCollection)
            if (code !== 48) {
                throw err;
            }
        }
    }
    if (validator) {
        await db.command({
            collMod: name,
            validator,
            validationLevel: 'strict',
            validationAction: 'error',
        });
    }
}
async function createIndexIdempotent(db, def) {
    const coll = db.collection(def.collection);
    try {
        await coll.createIndex(def.spec, def.options);
    }
    catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err
            ? err.code
            : undefined;
        // 85 = IndexOptionsConflict, 86 = IndexKeySpecsConflict
        if (code === 85 || code === 86) {
            const existingIndexes = await coll.indexes();
            const targetKeyJson = JSON.stringify(def.spec);
            for (const idx of existingIndexes) {
                if (idx.name &&
                    idx.name !== '_id_' &&
                    (idx.name === def.options?.name || JSON.stringify(idx.key) === targetKeyJson)) {
                    await coll.dropIndex(idx.name);
                }
            }
            await coll.createIndex(def.spec, def.options);
            return;
        }
        throw err;
    }
}
export async function runMigrations(db) {
    const targetDb = db || mongoose.connection.db;
    if (!targetDb) {
        throw new Error('MongoDB connection must be established before running migrations.');
    }
    for (const v of VALIDATORS) {
        await ensureCollection(targetDb, v.collection, v.validator);
    }
    for (const name of EXTRA_COLLECTIONS) {
        await ensureCollection(targetDb, name);
    }
    for (const idx of INDEXES) {
        await createIndexIdempotent(targetDb, idx);
    }
    await targetDb.collection('schema_migrations').updateOne({ version: MIGRATION_VERSION }, {
        $set: {
            version: MIGRATION_VERSION,
            validatorsApplied: VALIDATORS.length,
            indexesEnsured: INDEXES.length,
            appliedAt: new Date(),
        },
    }, { upsert: true });
    return {
        version: MIGRATION_VERSION,
        validatorsApplied: VALIDATORS.length,
        indexesEnsured: INDEXES.length,
    };
}
if (import.meta.main) {
    try {
        await connectDB();
        const res = await runMigrations();
        console.log(`[migrate] Applied ${res.version}: ${res.validatorsApplied} strict validators, ${res.indexesEnsured} indexes.`);
    }
    catch (err) {
        console.error('[migrate] Failed:', err);
        process.exitCode = 1;
    }
    finally {
        await disconnectDB();
    }
}
