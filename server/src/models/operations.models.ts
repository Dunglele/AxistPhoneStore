import mongoose from 'mongoose';
import type {
  DeviceStatus,
  OrderStatus,
  PaymentMethod,
  TrackingMode,
} from '../contracts/types.js';

const { Schema } = mongoose;
const Decimal128 = Schema.Types.Decimal128;

// 1. Device (`devices`)
export interface IDeviceCondition {
  grade: 'new' | 'like_new' | 'good' | 'fair' | 'damaged';
  batteryHealth?: number;
  screen?: string;
  body?: string;
  faceId?: boolean;
  replacedParts?: string[];
  notes?: string;
}

export interface IDevice extends mongoose.Document {
  sku: string;
  productId: mongoose.Types.ObjectId;
  branchId: string;
  locationId: string;
  imei?: string;
  secondaryImei?: string;
  serialNumber?: string;
  identifiers: string[];
  status: DeviceStatus;
  ownership: 'store' | 'customer';
  condition: IDeviceCondition;
  currentCost: mongoose.Types.Decimal128;
  reservedOrderId?: mongoose.Types.ObjectId;
  reservationExpiresAt?: Date;
  soldOrderId?: mongoose.Types.ObjectId;
  soldAt?: Date;
  warrantyExpiresAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const deviceConditionSchema = new Schema<IDeviceCondition>(
  {
    grade: { type: String, enum: ['new', 'like_new', 'good', 'fair', 'damaged'], default: 'new', required: true },
    batteryHealth: { type: Number, min: 0, max: 100 },
    screen: { type: String, trim: true },
    body: { type: String, trim: true },
    faceId: { type: Boolean },
    replacedParts: { type: [String], default: [] },
    notes: { type: String, trim: true },
  },
  { _id: false },
);

const deviceSchema = new Schema<IDevice>(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    locationId: { type: String, required: true, trim: true, uppercase: true },
    imei: { type: String, trim: true },
    secondaryImei: { type: String, trim: true },
    serialNumber: { type: String, trim: true, uppercase: true },
    identifiers: { type: [String], required: true },
    status: {
      type: String,
      enum: ['available', 'reserved', 'shipped', 'sold', 'quarantined', 'return_to_supplier', 'written_off'],
      default: 'available',
      required: true,
    },
    ownership: { type: String, enum: ['store', 'customer'], default: 'store', required: true },
    condition: { type: deviceConditionSchema, required: true },
    currentCost: { type: Decimal128, required: true },
    reservedOrderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    reservationExpiresAt: { type: Date },
    soldOrderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    soldAt: { type: Date },
    warrantyExpiresAt: { type: Date },
  },
  { collection: 'devices', timestamps: true, autoIndex: false },
);

export const Device = mongoose.model<IDevice>('Device', deviceSchema);

// 2. DeviceEvent (`device_events`)
export type DeviceEventType =
  | 'import'
  | 'reserve'
  | 'release'
  | 'ship'
  | 'sale'
  | 'delivery_failed'
  | 'return_received'
  | 'warranty_in'
  | 'warranty_out'
  | 'trade_in'
  | 'resale_approved'
  | 'stock_adjustment';

export interface IDeviceEvent extends mongoose.Document {
  deviceId: mongoose.Types.ObjectId;
  type: DeviceEventType;
  occurredAt: Date;
  actorId?: mongoose.Types.ObjectId;
  actorName?: string;
  sourceType: string;
  sourceId: string;
  sourceCode?: string;
  fromStatus?: DeviceStatus;
  toStatus?: DeviceStatus;
  branchId: string;
  locationId?: string;
  amount?: mongoose.Types.Decimal128;
  payload: Record<string, unknown>;
}

const deviceEventSchema = new Schema<IDeviceEvent>(
  {
    deviceId: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    type: {
      type: String,
      enum: [
        'import',
        'reserve',
        'release',
        'ship',
        'sale',
        'delivery_failed',
        'return_received',
        'warranty_in',
        'warranty_out',
        'trade_in',
        'resale_approved',
        'stock_adjustment',
      ],
      required: true,
    },
    occurredAt: { type: Date, default: () => new Date(), required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    actorName: { type: String, trim: true },
    sourceType: { type: String, required: true, trim: true },
    sourceId: { type: String, required: true, trim: true },
    sourceCode: { type: String, trim: true },
    fromStatus: {
      type: String,
      enum: ['available', 'reserved', 'shipped', 'sold', 'quarantined', 'return_to_supplier', 'written_off'],
    },
    toStatus: {
      type: String,
      enum: ['available', 'reserved', 'shipped', 'sold', 'quarantined', 'return_to_supplier', 'written_off'],
    },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    locationId: { type: String, trim: true, uppercase: true },
    amount: { type: Decimal128 },
    payload: { type: Schema.Types.Mixed, default: {} },
  },
  { collection: 'device_events', timestamps: false, autoIndex: false },
);

export const DeviceEvent = mongoose.model<IDeviceEvent>('DeviceEvent', deviceEventSchema);

// 3. Inventory (`inventory`)
export interface IInventory extends mongoose.Document {
  sku: string;
  productId: mongoose.Types.ObjectId;
  trackingMode: TrackingMode;
  branchId: string;
  stock: number;
  reserved: number;
  shipped: number;
  quarantined: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const inventorySchema = new Schema<IInventory>(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    stock: { type: Number, default: 0, min: 0, required: true },
    reserved: { type: Number, default: 0, min: 0, required: true },
    shipped: { type: Number, default: 0, min: 0, required: true },
    quarantined: { type: Number, default: 0, min: 0, required: true },
  },
  { collection: 'inventory', timestamps: true, autoIndex: false },
);

export const Inventory = mongoose.model<IInventory>('Inventory', inventorySchema);

// 4. InventoryMovement (`inventory_movements`)
export interface IInventoryMovement extends mongoose.Document {
  sku: string;
  productId: mongoose.Types.ObjectId;
  branchId: string;
  type: 'import' | 'reserve' | 'release' | 'sale' | 'ship' | 'return' | 'adjustment';
  bucket: 'stock' | 'reserved' | 'shipped' | 'quarantined';
  delta: number;
  sourceType: string;
  sourceId: string;
  actorId?: mongoose.Types.ObjectId;
  notes?: string;
  occurredAt: Date;
}

const inventoryMovementSchema = new Schema<IInventoryMovement>(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    type: {
      type: String,
      enum: ['import', 'reserve', 'release', 'sale', 'ship', 'return', 'adjustment'],
      required: true,
    },
    bucket: {
      type: String,
      enum: ['stock', 'reserved', 'shipped', 'quarantined'],
      required: true,
    },
    delta: { type: Number, required: true },
    sourceType: { type: String, required: true },
    sourceId: { type: String, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String, trim: true },
    occurredAt: { type: Date, default: () => new Date(), required: true },
  },
  { collection: 'inventory_movements', timestamps: false, autoIndex: false },
);

export const InventoryMovement = mongoose.model<IInventoryMovement>(
  'InventoryMovement',
  inventoryMovementSchema,
);

// 5. PurchaseOrder (`purchase_orders`)
export interface IPurchaseOrderLine {
  sku: string;
  productName?: string;
  trackingMode: TrackingMode;
  orderedQty: number;
  receivedQty: number;
  expectedCost: mongoose.Types.Decimal128;
}

export interface IPurchaseOrder extends mongoose.Document {
  code: string;
  supplierId: mongoose.Types.ObjectId;
  branchId: string;
  status: 'draft' | 'approved' | 'partially_received' | 'received' | 'cancelled';
  lines: IPurchaseOrderLine[];
  totalExpectedCost: mongoose.Types.Decimal128;
  expectedDeliveryDate?: Date;
  createdBy: mongoose.Types.ObjectId;
  approvedBy?: mongoose.Types.ObjectId;
  approvedAt?: Date;
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const poLineSchema = new Schema<IPurchaseOrderLine>(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    productName: { type: String, trim: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    orderedQty: { type: Number, required: true, min: 1 },
    receivedQty: { type: Number, default: 0, min: 0, required: true },
    expectedCost: { type: Decimal128, required: true },
  },
  { _id: false },
);

const purchaseOrderSchema = new Schema<IPurchaseOrder>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    status: {
      type: String,
      enum: ['draft', 'approved', 'partially_received', 'received', 'cancelled'],
      default: 'draft',
      required: true,
    },
    lines: { type: [poLineSchema], required: true },
    totalExpectedCost: { type: Decimal128, required: true },
    expectedDeliveryDate: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },
    notes: { type: String, trim: true },
  },
  { collection: 'purchase_orders', timestamps: true, autoIndex: false },
);

export const PurchaseOrder = mongoose.model<IPurchaseOrder>('PurchaseOrder', purchaseOrderSchema);

// 6. GoodsReceipt (`goods_receipts`)
export interface IGoodsReceiptLine {
  sku: string;
  trackingMode: TrackingMode;
  quantity: number;
  imeis?: string[];
  serialNumbers?: string[];
  unitCost: mongoose.Types.Decimal128;
  deviceIds?: mongoose.Types.ObjectId[];
}

export interface IGoodsReceipt extends mongoose.Document {
  code: string;
  purchaseOrderId: mongoose.Types.ObjectId;
  branchId: string;
  locationId: string;
  status: 'draft' | 'posted';
  lines: IGoodsReceiptLine[];
  totalCost: mongoose.Types.Decimal128;
  postedAt?: Date;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const grLineSchema = new Schema<IGoodsReceiptLine>(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    quantity: { type: Number, required: true, min: 1 },
    imeis: { type: [String], default: undefined },
    serialNumbers: { type: [String], default: undefined },
    unitCost: { type: Decimal128, required: true },
    deviceIds: { type: [Schema.Types.ObjectId], ref: 'Device', default: undefined },
  },
  { _id: false },
);

const goodsReceiptSchema = new Schema<IGoodsReceipt>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    purchaseOrderId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    locationId: { type: String, required: true, trim: true, uppercase: true },
    status: { type: String, enum: ['draft', 'posted'], default: 'posted', required: true },
    lines: { type: [grLineSchema], required: true },
    totalCost: { type: Decimal128, required: true },
    postedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'goods_receipts', timestamps: true, autoIndex: false },
);

export const GoodsReceipt = mongoose.model<IGoodsReceipt>('GoodsReceipt', goodsReceiptSchema);

// 7. Order (`orders`)
export interface IOrderItem {
  sku: string;
  productId: mongoose.Types.ObjectId;
  productName: string;
  trackingMode: TrackingMode;
  deviceIds: mongoose.Types.ObjectId[];
  imeis?: string[];
  quantity: number;
  unitPrice: mongoose.Types.Decimal128;
  discount: mongoose.Types.Decimal128;
  finalPrice: mongoose.Types.Decimal128;
  unitCosts: mongoose.Types.Decimal128[];
  warrantyMonths: number;
  promotionId?: mongoose.Types.ObjectId;
}

export interface IOrderFinancial {
  capturedAmount: mongoose.Types.Decimal128;
  refundedAmount: mongoose.Types.Decimal128;
  refundReserved: mongoose.Types.Decimal128;
}

export interface IOrder extends mongoose.Document {
  code: string;
  channel: 'store' | 'online';
  branchId: string;
  customerId?: mongoose.Types.ObjectId;
  customerName: string;
  customerPhone?: string;
  status: OrderStatus;
  currency: 'VND';
  items: IOrderItem[];
  subtotal: mongoose.Types.Decimal128;
  discountTotal: mongoose.Types.Decimal128;
  deliveryFee: mongoose.Types.Decimal128;
  total: mongoose.Types.Decimal128;
  paymentMethod: PaymentMethod;
  financial: IOrderFinancial;
  shippingAddress?: {
    recipient: string;
    phone: string;
    address: string;
    ward?: string;
    district?: string;
    city?: string;
  };
  reservationExpiresAt?: Date;
  fulfilledAt?: Date;
  shiftId?: mongoose.Types.ObjectId;
  tradeInId?: mongoose.Types.ObjectId;
  returnId?: mongoose.Types.ObjectId;
  promotionId?: mongoose.Types.ObjectId;
  promotionCode?: string;
  notes?: string;
  createdBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const orderItemSchema = new Schema<IOrderItem>(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true, trim: true },
    trackingMode: { type: String, enum: ['serialized', 'bulk'], required: true },
    deviceIds: { type: [Schema.Types.ObjectId], ref: 'Device', default: [] },
    imeis: { type: [String], default: [] },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Decimal128, required: true },
    discount: { type: Decimal128, required: true },
    finalPrice: { type: Decimal128, required: true },
    unitCosts: { type: [{ type: Decimal128 }], default: [] },
    warrantyMonths: { type: Number, default: 12, min: 0, required: true },
    promotionId: { type: Schema.Types.ObjectId, ref: 'Promotion' },
  },
  { _id: false },
);

const orderFinancialSchema = new Schema<IOrderFinancial>(
  {
    capturedAmount: { type: Decimal128, required: true },
    refundedAmount: { type: Decimal128, required: true },
    refundReserved: { type: Decimal128, required: true },
  },
  { _id: false },
);

const orderSchema = new Schema<IOrder>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    channel: { type: String, enum: ['store', 'online'], required: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, trim: true },
    status: {
      type: String,
      enum: [
        'pending_payment',
        'confirmed_cod',
        'paid',
        'shipped',
        'delivered_pending_settlement',
        'completed',
        'returning',
        'cancelled',
      ],
      required: true,
    },
    currency: { type: String, enum: ['VND'], default: 'VND', required: true },
    items: { type: [orderItemSchema], required: true },
    subtotal: { type: Decimal128, required: true },
    discountTotal: { type: Decimal128, required: true },
    deliveryFee: { type: Decimal128, required: true },
    total: { type: Decimal128, required: true },
    paymentMethod: { type: String, enum: ['cash', 'transfer', 'cod', 'card'], required: true },
    financial: { type: orderFinancialSchema, required: true },
    shippingAddress: {
      type: {
        recipient: { type: String, required: true },
        phone: { type: String, required: true },
        address: { type: String, required: true },
        ward: { type: String },
        district: { type: String },
        city: { type: String },
      },
      _id: false,
      default: undefined,
    },
    reservationExpiresAt: { type: Date },
    fulfilledAt: { type: Date },
    shiftId: { type: Schema.Types.ObjectId, ref: 'ShiftClosing' },
    tradeInId: { type: Schema.Types.ObjectId, ref: 'TradeIn' },
    returnId: { type: Schema.Types.ObjectId, ref: 'ReturnRecord' },
    promotionId: { type: Schema.Types.ObjectId, ref: 'Promotion' },
    promotionCode: { type: String, trim: true, uppercase: true },
    notes: { type: String, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'orders', timestamps: true, autoIndex: false },
);

export const Order = mongoose.model<IOrder>('Order', orderSchema);

// 8. Payment (`payments`)
export interface IPayment extends mongoose.Document {
  orderId: mongoose.Types.ObjectId;
  kind: 'capture' | 'refund';
  status: 'pending' | 'succeeded' | 'failed';
  method: PaymentMethod;
  amount: mongoose.Types.Decimal128;
  currency: 'VND';
  provider: string;
  providerTransactionId: string;
  evidenceRef?: string;
  shiftId?: mongoose.Types.ObjectId;
  succeededAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    kind: { type: String, enum: ['capture', 'refund'], required: true },
    status: { type: String, enum: ['pending', 'succeeded', 'failed'], required: true },
    method: { type: String, enum: ['cash', 'transfer', 'cod', 'card'], required: true },
    amount: { type: Decimal128, required: true },
    currency: { type: String, enum: ['VND'], default: 'VND', required: true },
    provider: { type: String, required: true, trim: true },
    providerTransactionId: { type: String, required: true, trim: true },
    evidenceRef: { type: String, trim: true },
    shiftId: { type: Schema.Types.ObjectId, ref: 'ShiftClosing' },
    succeededAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'payments', timestamps: true, autoIndex: false },
);

export const Payment = mongoose.model<IPayment>('Payment', paymentSchema);

// 9. Warranty (`warranties`)
export interface IWarranty extends mongoose.Document {
  code: string;
  deviceId: mongoose.Types.ObjectId;
  imei?: string;
  sku: string;
  productName?: string;
  customerId?: mongoose.Types.ObjectId;
  customerName: string;
  customerPhone: string;
  orderId?: mongoose.Types.ObjectId;
  orderCode?: string;
  inWarranty: boolean;
  warrantyExpiresAt?: Date;
  status:
    | 'received'
    | 'diagnosing'
    | 'waiting_customer_approval'
    | 'repairing'
    | 'sent_to_brand'
    | 'ready_for_pickup'
    | 'completed'
    | 'rejected';
  custodyStatus: 'store_custody' | 'returned_to_customer';
  issueDescription: string;
  accessories: string[];
  diagnosis?: string;
  estimatedFee?: mongoose.Types.Decimal128;
  approvedFee?: mongoose.Types.Decimal128;
  resolutionNotes?: string;
  replacementImei?: string;
  receivedBy?: mongoose.Types.ObjectId;
  technicianId?: mongoose.Types.ObjectId;
  handedOverAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const warrantySchema = new Schema<IWarranty>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    deviceId: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    imei: { type: String, trim: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    productName: { type: String, trim: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    orderCode: { type: String, trim: true },
    inWarranty: { type: Boolean, required: true },
    warrantyExpiresAt: { type: Date },
    status: {
      type: String,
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
      default: 'received',
      required: true,
    },
    custodyStatus: {
      type: String,
      enum: ['store_custody', 'returned_to_customer'],
      default: 'store_custody',
      required: true,
    },
    issueDescription: { type: String, required: true, trim: true },
    accessories: { type: [String], default: [] },
    diagnosis: { type: String, trim: true },
    estimatedFee: { type: Decimal128 },
    approvedFee: { type: Decimal128 },
    resolutionNotes: { type: String, trim: true },
    replacementImei: { type: String, trim: true },
    receivedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    technicianId: { type: Schema.Types.ObjectId, ref: 'User' },
    handedOverAt: { type: Date },
  },
  { collection: 'warranties', timestamps: true, autoIndex: false },
);

export const Warranty = mongoose.model<IWarranty>('Warranty', warrantySchema);

// 10. TradeIn (`trade_ins`)
export interface ITradeIn extends mongoose.Document {
  code: string;
  branchId: string;
  customerId?: mongoose.Types.ObjectId;
  customerName: string;
  customerPhone: string;
  origin: 'store_sold' | 'external';
  sku: string;
  productName?: string;
  imei: string;
  deviceId?: mongoose.Types.ObjectId;
  inspection: {
    batteryHealth: number;
    screen: string;
    body: string;
    faceId: boolean;
    functionalityOk: boolean;
    replacedParts: string[];
    notes?: string;
  };
  proposedPrice: mongoose.Types.Decimal128;
  approvedPrice?: mongoose.Types.Decimal128;
  resalePrice?: mongoose.Types.Decimal128;
  status: 'inspected' | 'quoted' | 'approved' | 'purchased' | 'resale_ready' | 'rejected' | 'cancelled';
  linkedOrderId?: mongoose.Types.ObjectId;
  inspectedBy: mongoose.Types.ObjectId;
  approvedBy?: mongoose.Types.ObjectId;
  purchasedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const tradeInSchema = new Schema<ITradeIn>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true },
    origin: { type: String, enum: ['store_sold', 'external'], required: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    productName: { type: String, trim: true },
    imei: { type: String, required: true, trim: true },
    deviceId: { type: Schema.Types.ObjectId, ref: 'Device' },
    inspection: {
      type: {
        batteryHealth: { type: Number, required: true, min: 0, max: 100 },
        screen: { type: String, required: true },
        body: { type: String, required: true },
        faceId: { type: Boolean, required: true },
        functionalityOk: { type: Boolean, required: true },
        replacedParts: { type: [String], default: [] },
        notes: { type: String },
      },
      _id: false,
      required: true,
    },
    proposedPrice: { type: Decimal128, required: true },
    approvedPrice: { type: Decimal128 },
    resalePrice: { type: Decimal128 },
    status: {
      type: String,
      enum: ['inspected', 'quoted', 'approved', 'purchased', 'resale_ready', 'rejected', 'cancelled'],
      default: 'inspected',
      required: true,
    },
    linkedOrderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    inspectedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    purchasedAt: { type: Date },
  },
  { collection: 'trade_ins', timestamps: true, autoIndex: false },
);

export const TradeIn = mongoose.model<ITradeIn>('TradeIn', tradeInSchema);

// 11. ReturnRecord (`returns`)
export interface IReturnRecord extends mongoose.Document {
  code: string;
  orderId: mongoose.Types.ObjectId;
  deviceId: mongoose.Types.ObjectId;
  imei?: string;
  sku: string;
  reason: string;
  type: 'refund' | 'exchange';
  status: 'requested' | 'inspected' | 'approved' | 'refund_pending' | 'completed' | 'rejected';
  inspection?: {
    condition: string;
    passed: boolean;
    notes?: string;
  };
  approvedRefund: mongoose.Types.Decimal128;
  refundPaymentId?: mongoose.Types.ObjectId;
  exchangeOrderId?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  approvedBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const returnRecordSchema = new Schema<IReturnRecord>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    deviceId: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    imei: { type: String, trim: true },
    sku: { type: String, required: true, trim: true, uppercase: true },
    reason: { type: String, required: true, trim: true },
    type: { type: String, enum: ['refund', 'exchange'], required: true },
    status: {
      type: String,
      enum: ['requested', 'inspected', 'approved', 'refund_pending', 'completed', 'rejected'],
      default: 'requested',
      required: true,
    },
    inspection: {
      type: {
        condition: { type: String, required: true },
        passed: { type: Boolean, required: true },
        notes: { type: String },
      },
      _id: false,
      default: undefined,
    },
    approvedRefund: { type: Decimal128, required: true },
    refundPaymentId: { type: Schema.Types.ObjectId, ref: 'Payment' },
    exchangeOrderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'returns', timestamps: true, autoIndex: false },
);

export const ReturnRecord = mongoose.model<IReturnRecord>('ReturnRecord', returnRecordSchema);

// 12. Shipment (`shipments`)
export interface IShipment extends mongoose.Document {
  code: string;
  orderId: mongoose.Types.ObjectId;
  carrier: string;
  trackingCode: string;
  status: 'created' | 'in_transit' | 'delivered' | 'failed' | 'returning' | 'returned';
  imeis: string[];
  deviceIds: mongoose.Types.ObjectId[];
  codAmount: mongoose.Types.Decimal128;
  codSettled: boolean;
  codSettledAt?: Date;
  deliveredAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const shipmentSchema = new Schema<IShipment>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    carrier: { type: String, required: true, trim: true },
    trackingCode: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['created', 'in_transit', 'delivered', 'failed', 'returning', 'returned'],
      default: 'created',
      required: true,
    },
    imeis: { type: [String], default: [] },
    deviceIds: { type: [Schema.Types.ObjectId], ref: 'Device', default: [] },
    codAmount: { type: Decimal128, required: true },
    codSettled: { type: Boolean, default: false, required: true },
    codSettledAt: { type: Date },
    deliveredAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'shipments', timestamps: true, autoIndex: false },
);

export const Shipment = mongoose.model<IShipment>('Shipment', shipmentSchema);

// 13. Promotion (`promotions`)
export interface IPromotion extends mongoose.Document {
  code: string;
  name: string;
  type: 'fixed' | 'percent';
  value: mongoose.Types.Decimal128;
  maxDiscount?: mongoose.Types.Decimal128;
  minOrderTotal?: mongoose.Types.Decimal128;
  applicableSkus?: string[];
  startAt: Date;
  endAt: Date;
  quota: number;
  reservedCount: number;
  usedCount: number;
  active: boolean;
  approvedBy?: mongoose.Types.ObjectId;
  createdBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const promotionSchema = new Schema<IPromotion>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['fixed', 'percent'], required: true },
    value: { type: Decimal128, required: true },
    maxDiscount: { type: Decimal128 },
    minOrderTotal: { type: Decimal128 },
    applicableSkus: { type: [String], default: undefined },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    quota: { type: Number, required: true, min: 0 },
    reservedCount: { type: Number, default: 0, min: 0, required: true },
    usedCount: { type: Number, default: 0, min: 0, required: true },
    active: { type: Boolean, default: true, required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { collection: 'promotions', timestamps: true, autoIndex: false },
);

export const Promotion = mongoose.model<IPromotion>('Promotion', promotionSchema);

// 14. StockCount (`stock_counts`)
export interface IStockCountDifference {
  imei?: string;
  sku: string;
  expectedStatus: string;
  actualStatus: string;
  reason?: string;
}

export interface IStockCount extends mongoose.Document {
  code: string;
  branchId: string;
  locationId: string;
  cutoffAt: Date;
  status: 'draft' | 'submitted' | 'approved' | 'posted' | 'rejected';
  expectedCount: number;
  scannedCount: number;
  scannedImeis: string[];
  differences: IStockCountDifference[];
  createdBy: mongoose.Types.ObjectId;
  approvedBy?: mongoose.Types.ObjectId;
  postedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const stockCountDiffSchema = new Schema<IStockCountDifference>(
  {
    imei: { type: String },
    sku: { type: String, required: true },
    expectedStatus: { type: String, required: true },
    actualStatus: { type: String, required: true },
    reason: { type: String },
  },
  { _id: false },
);

const stockCountSchema = new Schema<IStockCount>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    locationId: { type: String, required: true, trim: true, uppercase: true },
    cutoffAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['draft', 'submitted', 'approved', 'posted', 'rejected'],
      default: 'draft',
      required: true,
    },
    expectedCount: { type: Number, default: 0, min: 0, required: true },
    scannedCount: { type: Number, default: 0, min: 0, required: true },
    scannedImeis: { type: [String], default: [] },
    differences: { type: [stockCountDiffSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    postedAt: { type: Date },
  },
  { collection: 'stock_counts', timestamps: true, autoIndex: false },
);

export const StockCount = mongoose.model<IStockCount>('StockCount', stockCountSchema);

// 15. ShiftClosing (`shift_closings`)
export interface IShiftClosing extends mongoose.Document {
  code: string;
  branchId: string;
  cashierId: mongoose.Types.ObjectId;
  status: 'open' | 'closed' | 'approved';
  openedAt: Date;
  closedAt?: Date;
  openingCash: mongoose.Types.Decimal128;
  expectedCash: mongoose.Types.Decimal128;
  actualCash?: mongoose.Types.Decimal128;
  cashCaptured: mongoose.Types.Decimal128;
  transferCaptured: mongoose.Types.Decimal128;
  cashRefunded: mongoose.Types.Decimal128;
  discrepancy?: mongoose.Types.Decimal128;
  discrepancyReason?: string;
  approvedBy?: mongoose.Types.ObjectId;
  formulaVersion: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const shiftClosingSchema = new Schema<IShiftClosing>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    branchId: { type: String, required: true, trim: true, uppercase: true },
    cashierId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['open', 'closed', 'approved'], default: 'open', required: true },
    openedAt: { type: Date, default: () => new Date(), required: true },
    closedAt: { type: Date },
    openingCash: { type: Decimal128, required: true },
    expectedCash: { type: Decimal128, required: true },
    actualCash: { type: Decimal128 },
    cashCaptured: { type: Decimal128, required: true },
    transferCaptured: { type: Decimal128, required: true },
    cashRefunded: { type: Decimal128, required: true },
    discrepancy: { type: Decimal128 },
    discrepancyReason: { type: String, trim: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    formulaVersion: { type: Number, default: 1, min: 1, required: true },
  },
  { collection: 'shift_closings', timestamps: true, autoIndex: false },
);

export const ShiftClosing = mongoose.model<IShiftClosing>('ShiftClosing', shiftClosingSchema);
