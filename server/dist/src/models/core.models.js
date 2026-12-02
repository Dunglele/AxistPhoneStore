import mongoose from 'mongoose';
const { Schema } = mongoose;
const Decimal128 = Schema.Types.Decimal128;
const branchSchema = new Schema({
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true },
    phone: { type: String, trim: true },
    active: { type: Boolean, default: true, required: true },
}, { collection: 'branches', timestamps: true, autoIndex: false });
export const Branch = mongoose.model('Branch', branchSchema);
const locationSchema = new Schema({
    code: { type: String, required: true, trim: true, uppercase: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['sales', 'storage', 'quarantine'], required: true },
    active: { type: Boolean, default: true, required: true },
}, { collection: 'locations', timestamps: true, autoIndex: false });
export const Location = mongoose.model('Location', locationSchema);
const categoryAttributeSchema = new Schema({
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    type: { type: String, enum: ['string', 'number', 'boolean', 'enum', 'array'], required: true },
    required: { type: Boolean, default: false, required: true },
    unit: { type: String, trim: true },
    options: { type: [String], default: undefined },
    filterable: { type: Boolean, default: false, required: true },
    displayOrder: { type: Number, default: 0 },
}, { _id: false });
const categorySchema = new Schema({
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    description: { type: String, trim: true },
    iconUrl: { type: String, trim: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    attributes: { type: [categoryAttributeSchema], default: [] },
    active: { type: Boolean, default: true, required: true },
    schemaVersion: { type: Number, default: 1, min: 1, required: true },
}, { collection: 'categories', timestamps: true, autoIndex: false });
export const Category = mongoose.model('Category', categorySchema);
const productVariantSchema = new Schema({
    sku: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, trim: true },
    color: { type: String, required: true, trim: true },
    colorHex: { type: String, trim: true },
    storageGb: { type: Number },
    ramGb: { type: Number },
    conditionGrade: { type: String, enum: ['new', 'used_a', 'used_b'] },
    price: { type: Decimal128, required: true },
    originalPrice: { type: Decimal128 },
    warrantyMonths: { type: Number, default: 12, min: 0, required: true },
    images: { type: [String], default: [] },
    active: { type: Boolean, default: true, required: true },
}, { _id: false });
const productSchema = new Schema({
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    brand: { type: String, required: true, trim: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    violator: { type: String, trim: true },
    tagline: { type: String, trim: true },
    description: { type: String, trim: true },
    isFeatured: { type: Boolean, default: false, required: true },
    cardTheme: { type: String, enum: ['light', 'dark'], default: 'light', required: true },
    specifications: { type: Schema.Types.Mixed, default: {} },
    variants: { type: [productVariantSchema], required: true },
    minPrice: { type: Decimal128, required: true },
    active: { type: Boolean, default: true, required: true },
    schemaVersion: { type: Number, default: 1, min: 1, required: true },
}, { collection: 'products', timestamps: true, autoIndex: false, minimize: false });
export const Product = mongoose.model('Product', productSchema);
const customerAddressSchema = new Schema({
    label: { type: String, required: true, trim: true },
    recipient: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
}, { _id: false });
const customerSchema = new Schema({
    fullName: { type: String, required: true, trim: true },
    phoneNormalized: { type: String, trim: true },
    emailNormalized: { type: String, trim: true, lowercase: true },
    addresses: { type: [customerAddressSchema], default: [] },
    notes: { type: String, trim: true },
}, { collection: 'customers', timestamps: true, autoIndex: false });
export const Customer = mongoose.model('Customer', customerSchema);
const supplierSchema = new Schema({
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    contactName: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    paymentTerms: { type: String, trim: true },
    active: { type: Boolean, default: true, required: true },
}, { collection: 'suppliers', timestamps: true, autoIndex: false });
export const Supplier = mongoose.model('Supplier', supplierSchema);
const auditLogSchema = new Schema({
    actorId: { type: String },
    action: { type: String, required: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    requestId: { type: String },
    changedFields: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: () => new Date(), required: true },
}, { collection: 'audit_logs', timestamps: false, autoIndex: false });
export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
const idempotencyKeySchema = new Schema({
    actorScope: { type: String, required: true },
    operation: { type: String, required: true },
    key: { type: String, required: true },
    payloadHash: { type: String, required: true },
    statusCode: { type: Number, required: true },
    response: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true },
}, { collection: 'idempotency_keys', timestamps: { createdAt: true, updatedAt: false }, autoIndex: false });
export const IdempotencyKey = mongoose.model('IdempotencyKey', idempotencyKeySchema);
const externalEventSchema = new Schema({
    source: { type: String, required: true },
    eventId: { type: String, required: true },
    eventType: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['processed', 'ignored', 'failed'], default: 'processed', required: true },
    processedAt: { type: Date, default: () => new Date(), required: true },
}, { collection: 'external_events', timestamps: false, autoIndex: false });
export const ExternalEvent = mongoose.model('ExternalEvent', externalEventSchema);
const outboxSchema = new Schema({
    eventKey: { type: String, required: true },
    topic: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['pending', 'processing', 'sent', 'dead_letter'], default: 'pending', required: true },
    attempts: { type: Number, default: 0, min: 0, required: true },
    maxAttempts: { type: Number, default: 5, min: 1, required: true },
    nextAttemptAt: { type: Date, default: () => new Date(), required: true },
    leaseUntil: { type: Date },
    lastError: { type: String },
}, { collection: 'outbox', timestamps: true, autoIndex: false });
export const Outbox = mongoose.model('Outbox', outboxSchema);
const heroCarouselSchema = new Schema({
    mode: { type: String, enum: ['random', 'custom'], default: 'random', required: true },
    images: { type: [String], default: [] },
    imageOpacity: { type: Number, default: 0.34, min: 0.05, max: 1, required: true },
    scrimOpacity: { type: Number, default: 0.72, min: 0, max: 0.95, required: true },
    autoplayMs: { type: Number, default: 5500, min: 2500, max: 15000, required: true },
    heroTitle: { type: String, trim: true, maxlength: 80 },
    heroSubtitle: { type: String, trim: true, maxlength: 220 },
}, { _id: false });
const storeSettingSchema = new Schema({
    key: { type: String, required: true, trim: true },
    heroCarousel: { type: heroCarouselSchema },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { collection: 'store_settings', timestamps: true, autoIndex: false });
export const StoreSetting = mongoose.model('StoreSetting', storeSettingSchema);
