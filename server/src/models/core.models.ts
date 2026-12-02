import mongoose from 'mongoose';
import type { AttributeType, TrackingMode } from '../contracts/types.js';

const { Schema } = mongoose;
const Decimal128 = Schema.Types.Decimal128;

// 1. Branch (`branches`)
export interface IBranch extends mongoose.Document {
  code: string;
  name: string;
  address?: string;
  phone?: string;
  active: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const branchSchema = new Schema<IBranch>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true },
    phone: { type: String, trim: true },
    active: { type: Boolean, default: true, required: true },
  },
  { collection: 'branches', timestamps: true, autoIndex: false },
);

export const Branch = mongoose.model<IBranch>('Branch', branchSchema);

// 2. Location (`locations`)
export interface ILocation extends mongoose.Document {
  code: string;
  branchId: string;
  name: string;
  kind: 'sales' | 'storage' | 'quarantine';
  active: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const locationSchema = new Schema<ILocation>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['sales', 'storage', 'quarantine'], required: true },
    active: { type: Boolean, default: true, required: true },
  },
  { collection: 'locations', timestamps: true, autoIndex: false },
);

export const Location = mongoose.model<ILocation>('Location', locationSchema);

// 3. Category (`categories`)
export interface ICategoryAttribute {
  key: string;
  label: string;
  type: AttributeType;
  required: boolean;
  unit?: string;
  options?: string[];
  filterable: boolean;
  displayOrder?: number;
}

export interface ICategory extends mongoose.Document {
  code: string;
  name: string;
  slug: string;
  description?: string;
  iconUrl?: string;
  trackingMode: TrackingMode;
  attributes: ICategoryAttribute[];
  active: boolean;
  schemaVersion: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const categoryAttributeSchema = new Schema<ICategoryAttribute>(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    type: { type: String, enum: ['string', 'number', 'boolean', 'enum', 'array'], required: true },
    required: { type: Boolean, default: false, required: true },
    unit: { type: String, trim: true },
    options: { type: [String], default: undefined },
    filterable: { type: Boolean, default: false, required: true },
    displayOrder: { type: Number, default: 0 },
  },
  { _id: false },
);

const categorySchema = new Schema<ICategory>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    description: { type: String, trim: true },
    iconUrl: { type: String, trim: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    attributes: { type: [categoryAttributeSchema], default: [] },
    active: { type: Boolean, default: true, required: true },
    schemaVersion: { type: Number, default: 1, min: 1, required: true },
  },
  { collection: 'categories', timestamps: true, autoIndex: false },
);

export const Category = mongoose.model<ICategory>('Category', categorySchema);

// 4. Product (`products`)
export interface IProductVariant {
  sku: string;
  name?: string;
  color: string;
  colorHex?: string;
  storageGb?: number;
  ramGb?: number;
  conditionGrade?: 'new' | 'used_a' | 'used_b';
  price: mongoose.Types.Decimal128;
  originalPrice?: mongoose.Types.Decimal128;
  warrantyMonths: number;
  images: string[];
  active: boolean;
}

export interface IProductSeo {
  focusKeyword?: string;
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: string;
  canonicalUrl?: string;
  noindex?: boolean;
}

export interface IProduct extends mongoose.Document {
  name: string;
  slug: string;
  categoryId: mongoose.Types.ObjectId;
  brand: string;
  trackingMode: TrackingMode;
  violator?: string;
  tagline?: string;
  description?: string;
  isFeatured: boolean;
  cardTheme: 'light' | 'dark';
  specifications: Record<string, unknown>;
  variants: IProductVariant[];
  seo?: IProductSeo;
  minPrice: mongoose.Types.Decimal128;
  active: boolean;
  schemaVersion: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const productVariantSchema = new Schema<IProductVariant>(
  {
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
  },
  { _id: false },
);

const productSeoSchema = new Schema<IProductSeo>(
  {
    focusKeyword: { type: String, trim: true, maxlength: 100 },
    metaTitle: { type: String, trim: true, maxlength: 120 },
    metaDescription: { type: String, trim: true, maxlength: 320 },
    ogImage: { type: String, trim: true },
    canonicalUrl: { type: String, trim: true, maxlength: 300 },
    noindex: { type: Boolean, default: false },
  },
  { _id: false },
);

const productSchema = new Schema<IProduct>(
  {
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
    seo: { type: productSeoSchema, default: undefined },
    minPrice: { type: Decimal128, required: true },
    active: { type: Boolean, default: true, required: true },
    schemaVersion: { type: Number, default: 1, min: 1, required: true },
  },
  { collection: 'products', timestamps: true, autoIndex: false, minimize: false },
);

export const Product = mongoose.model<IProduct>('Product', productSchema);

// 5. Customer (`customers`)
export interface ICustomerAddress {
  label: string;
  recipient: string;
  phone: string;
  address: string;
  isDefault?: boolean;
}

export interface ICustomer extends mongoose.Document {
  fullName: string;
  phoneNormalized?: string;
  emailNormalized?: string;
  addresses: ICustomerAddress[];
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const customerAddressSchema = new Schema<ICustomerAddress>(
  {
    label: { type: String, required: true, trim: true },
    recipient: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
  },
  { _id: false },
);

const customerSchema = new Schema<ICustomer>(
  {
    fullName: { type: String, required: true, trim: true },
    phoneNormalized: { type: String, trim: true },
    emailNormalized: { type: String, trim: true, lowercase: true },
    addresses: { type: [customerAddressSchema], default: [] },
    notes: { type: String, trim: true },
  },
  { collection: 'customers', timestamps: true, autoIndex: false },
);

export const Customer = mongoose.model<ICustomer>('Customer', customerSchema);

// 6. Supplier (`suppliers`)
export interface ISupplier extends mongoose.Document {
  code: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  paymentTerms?: string;
  active: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const supplierSchema = new Schema<ISupplier>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    contactName: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, trim: true },
    paymentTerms: { type: String, trim: true },
    active: { type: Boolean, default: true, required: true },
  },
  { collection: 'suppliers', timestamps: true, autoIndex: false },
);

export const Supplier = mongoose.model<ISupplier>('Supplier', supplierSchema);

// 7. AuditLog (`audit_logs`)
export interface IAuditLog extends mongoose.Document {
  actorId?: string;
  action: string;
  targetType: string;
  targetId: string;
  requestId?: string;
  changedFields?: Record<string, unknown>;
  occurredAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: String },
    action: { type: String, required: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    requestId: { type: String },
    changedFields: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: () => new Date(), required: true },
  },
  { collection: 'audit_logs', timestamps: false, autoIndex: false },
);

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);

// 8. IdempotencyKey (`idempotency_keys`)
export interface IIdempotencyKey extends mongoose.Document {
  actorScope: string;
  operation: string;
  key: string;
  payloadHash: string;
  statusCode: number;
  response: unknown;
  expiresAt: Date;
  createdAt?: Date;
}

const idempotencyKeySchema = new Schema<IIdempotencyKey>(
  {
    actorScope: { type: String, required: true },
    operation: { type: String, required: true },
    key: { type: String, required: true },
    payloadHash: { type: String, required: true },
    statusCode: { type: Number, required: true },
    response: { type: Schema.Types.Mixed, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'idempotency_keys', timestamps: { createdAt: true, updatedAt: false }, autoIndex: false },
);

export const IdempotencyKey = mongoose.model<IIdempotencyKey>('IdempotencyKey', idempotencyKeySchema);

// 9. ExternalEvent (`external_events`)
export interface IExternalEvent extends mongoose.Document {
  source: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  status: 'processed' | 'ignored' | 'failed';
  processedAt: Date;
}

const externalEventSchema = new Schema<IExternalEvent>(
  {
    source: { type: String, required: true },
    eventId: { type: String, required: true },
    eventType: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['processed', 'ignored', 'failed'], default: 'processed', required: true },
    processedAt: { type: Date, default: () => new Date(), required: true },
  },
  { collection: 'external_events', timestamps: false, autoIndex: false },
);

export const ExternalEvent = mongoose.model<IExternalEvent>('ExternalEvent', externalEventSchema);

// 10. Outbox (`outbox`)
export interface IOutbox extends mongoose.Document {
  eventKey: string;
  topic: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'processing' | 'sent' | 'dead_letter';
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  leaseUntil?: Date;
  lastError?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const outboxSchema = new Schema<IOutbox>(
  {
    eventKey: { type: String, required: true },
    topic: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['pending', 'processing', 'sent', 'dead_letter'], default: 'pending', required: true },
    attempts: { type: Number, default: 0, min: 0, required: true },
    maxAttempts: { type: Number, default: 5, min: 1, required: true },
    nextAttemptAt: { type: Date, default: () => new Date(), required: true },
    leaseUntil: { type: Date },
    lastError: { type: String },
  },
  { collection: 'outbox', timestamps: true, autoIndex: false },
);

export const Outbox = mongoose.model<IOutbox>('Outbox', outboxSchema);

// 11. StoreSetting (`store_settings`) — storefront appearance & hero carousel config
export interface IHeroCarouselConfig {
  mode: 'random' | 'custom';
  images: string[];
  imageOpacity: number;
  scrimOpacity: number;
  autoplayMs: number;
  heroTitle?: string;
  heroSubtitle?: string;
}

export interface IStoreSetting extends mongoose.Document {
  key: string;
  heroCarousel?: IHeroCarouselConfig;
  shelvesConfig?: Record<string, unknown>;
  seoConfig?: Record<string, unknown>;
  updatedBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const heroCarouselSchema = new Schema<IHeroCarouselConfig>(
  {
    mode: { type: String, enum: ['random', 'custom'], default: 'random', required: true },
    images: { type: [String], default: [] },
    imageOpacity: { type: Number, default: 0.34, min: 0.05, max: 1, required: true },
    scrimOpacity: { type: Number, default: 0.72, min: 0, max: 0.95, required: true },
    autoplayMs: { type: Number, default: 5500, min: 2500, max: 15000, required: true },
    heroTitle: { type: String, trim: true, maxlength: 80 },
    heroSubtitle: { type: String, trim: true, maxlength: 220 },
  },
  { _id: false },
);

const storeSettingSchema = new Schema<IStoreSetting>(
  {
    key: { type: String, required: true, trim: true },
    heroCarousel: { type: heroCarouselSchema },
    shelvesConfig: { type: Schema.Types.Mixed },
    seoConfig: { type: Schema.Types.Mixed },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'store_settings', timestamps: true, autoIndex: false, minimize: false },
);

export const StoreSetting = mongoose.model<IStoreSetting>('StoreSetting', storeSettingSchema);
