export type UserRole =
  | 'admin'
  | 'manager'
  | 'sales'
  | 'warehouse'
  | 'technician'
  | 'cashier'
  | 'customer';

export const ALL_ROLES: readonly UserRole[] = [
  'admin',
  'manager',
  'sales',
  'warehouse',
  'technician',
  'cashier',
  'customer',
] as const;

export const STAFF_ROLES: readonly UserRole[] = [
  'admin',
  'manager',
  'sales',
  'warehouse',
  'technician',
  'cashier',
] as const;

export type TrackingMode = 'serialized' | 'bulk';

export type AttributeType = 'string' | 'number' | 'boolean' | 'enum' | 'array';

export interface CategoryAttributeDef {
  key: string;
  label: string;
  type: AttributeType;
  required: boolean;
  unit?: string;
  options?: string[];
  filterable: boolean;
  displayOrder?: number;
}

export interface CategoryDTO {
  _id: string;
  code: string;
  name: string;
  slug: string;
  description?: string;
  iconUrl?: string;
  trackingMode: TrackingMode;
  attributes: CategoryAttributeDef[];
  active: boolean;
  schemaVersion: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductVariantDTO {
  sku: string;
  name?: string;
  color: string;
  colorHex?: string;
  storageGb?: number;
  ramGb?: number;
  conditionGrade?: 'new' | 'used_a' | 'used_b';
  price: string; // integer VND string
  originalPrice?: string;
  warrantyMonths: number;
  images: string[];
  active: boolean;
}

export interface ProductSeoDTO {
  focusKeyword?: string;
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: string;
  canonicalUrl?: string;
  noindex?: boolean;
}

export interface ProductDTO {
  _id: string;
  name: string;
  slug: string;
  categoryId: string;
  categoryName?: string;
  brand: string;
  trackingMode: TrackingMode;
  violator?: string;
  tagline?: string;
  description?: string;
  isFeatured?: boolean;
  cardTheme?: 'light' | 'dark';
  specifications: Record<string, unknown>;
  variants: ProductVariantDTO[];
  seo?: ProductSeoDTO;
  minPrice?: string;
  availableStock?: number;
  active: boolean;
  schemaVersion: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SkuProjectionDTO {
  productId: string;
  productName: string;
  brand: string;
  categoryId: string;
  trackingMode: TrackingMode;
  sku: string;
  color: string;
  colorHex?: string;
  storageGb?: number;
  price: string;
  warrantyMonths: number;
  image?: string;
  active: boolean;
  availableStock: number;
}

export type DeviceStatus =
  | 'available'
  | 'reserved'
  | 'shipped'
  | 'sold'
  | 'quarantined'
  | 'return_to_supplier'
  | 'written_off';

export interface DeviceConditionDTO {
  grade: 'new' | 'like_new' | 'good' | 'fair' | 'damaged';
  batteryHealth?: number;
  screen?: string;
  body?: string;
  faceId?: boolean;
  replacedParts?: string[];
  notes?: string;
}

export interface DeviceDTO {
  _id: string;
  sku: string;
  productId: string;
  productName?: string;
  branchId: string;
  locationId: string;
  imei?: string;
  secondaryImei?: string;
  serialNumber?: string;
  identifiers: string[];
  status: DeviceStatus;
  ownership: 'store' | 'customer';
  condition: DeviceConditionDTO;
  currentCost?: string; // restricted by cost permission
  reservedOrderId?: string;
  reservationExpiresAt?: string;
  soldOrderId?: string;
  soldAt?: string;
  warrantyExpiresAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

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

export interface DeviceEventDTO {
  _id: string;
  deviceId: string;
  type: DeviceEventType;
  occurredAt: string;
  actorId?: string;
  actorName?: string;
  sourceType: string;
  sourceId: string;
  sourceCode?: string;
  fromStatus?: DeviceStatus;
  toStatus?: DeviceStatus;
  branchId: string;
  locationId?: string;
  amount?: string;
  payload: Record<string, unknown>;
}

export interface InventoryDTO {
  _id: string;
  sku: string;
  productId: string;
  productName?: string;
  brand?: string;
  trackingMode: TrackingMode;
  branchId: string;
  stock: number;
  reserved: number;
  shipped: number;
  quarantined: number;
  updatedAt?: string;
}

export type OrderChannel = 'store' | 'online';

export type OrderStatus =
  | 'pending_payment'
  | 'confirmed_cod'
  | 'paid'
  | 'shipped'
  | 'delivered_pending_settlement'
  | 'completed'
  | 'returning'
  | 'cancelled';

export type PaymentMethod = 'cash' | 'transfer' | 'cod' | 'card';

export interface OrderItemDTO {
  sku: string;
  productId: string;
  productName: string;
  trackingMode: TrackingMode;
  deviceIds: string[];
  imeis?: string[];
  quantity: number;
  unitPrice: string;
  discount: string;
  finalPrice: string;
  unitCosts?: string[]; // restricted
  warrantyMonths: number;
  promotionId?: string;
}

export interface OrderFinancialDTO {
  capturedAmount: string;
  refundedAmount: string;
  refundReserved: string;
}

export interface OrderDTO {
  _id: string;
  code: string;
  channel: OrderChannel;
  branchId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  status: OrderStatus;
  currency: 'VND';
  items: OrderItemDTO[];
  subtotal: string;
  discountTotal: string;
  deliveryFee: string;
  total: string;
  paymentMethod: PaymentMethod;
  financial: OrderFinancialDTO;
  shippingAddress?: {
    recipient: string;
    phone: string;
    address: string;
    ward?: string;
    district?: string;
    city?: string;
  };
  reservationExpiresAt?: string;
  fulfilledAt?: string;
  shiftId?: string;
  tradeInId?: string;
  returnId?: string;
  notes?: string;
  allowedActions?: string[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerAddressDTO {
  label: string;
  recipient: string;
  phone: string;
  address: string;
  isDefault?: boolean;
}

export interface CustomerDTO {
  _id: string;
  fullName: string;
  phoneNormalized?: string;
  emailNormalized?: string;
  addresses: CustomerAddressDTO[];
  notes?: string;
  orderCount?: number;
  totalSpent?: string;
  createdAt?: string;
}

export interface SupplierDTO {
  _id: string;
  code: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  paymentTerms?: string;
  active: boolean;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'approved'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderLineDTO {
  sku: string;
  productName?: string;
  trackingMode: TrackingMode;
  orderedQty: number;
  receivedQty: number;
  expectedCost: string;
}

export interface PurchaseOrderDTO {
  _id: string;
  code: string;
  supplierId: string;
  supplierName?: string;
  branchId: string;
  status: PurchaseOrderStatus;
  lines: PurchaseOrderLineDTO[];
  totalExpectedCost: string;
  expectedDeliveryDate?: string;
  createdBy: string;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  createdAt: string;
}

export interface GoodsReceiptLineDTO {
  sku: string;
  trackingMode: TrackingMode;
  quantity: number;
  imeis?: string[];
  serialNumbers?: string[];
  unitCost: string;
  deviceIds?: string[];
}

export interface GoodsReceiptDTO {
  _id: string;
  code: string;
  purchaseOrderId: string;
  purchaseOrderCode?: string;
  branchId: string;
  locationId: string;
  status: 'draft' | 'posted';
  lines: GoodsReceiptLineDTO[];
  totalCost: string;
  postedAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface PaymentDTO {
  _id: string;
  orderId: string;
  orderCode?: string;
  kind: 'capture' | 'refund';
  status: 'pending' | 'succeeded' | 'failed';
  method: PaymentMethod;
  amount: string;
  provider: string;
  providerTransactionId: string;
  evidenceRef?: string;
  shiftId?: string;
  succeededAt?: string;
  createdBy?: string;
  createdAt: string;
}

export type WarrantyStatus =
  | 'received'
  | 'diagnosing'
  | 'waiting_customer_approval'
  | 'repairing'
  | 'sent_to_brand'
  | 'ready_for_pickup'
  | 'completed'
  | 'rejected';

export interface WarrantyDTO {
  _id: string;
  code: string;
  deviceId: string;
  imei?: string;
  sku: string;
  productName?: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  orderId?: string;
  orderCode?: string;
  inWarranty: boolean;
  warrantyExpiresAt?: string;
  status: WarrantyStatus;
  issueDescription: string;
  accessories: string[];
  diagnosis?: string;
  estimatedFee?: string;
  approvedFee?: string;
  resolutionNotes?: string;
  replacementImei?: string;
  receivedBy?: string;
  technicianId?: string;
  handedOverAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type TradeInStatus =
  | 'inspected'
  | 'quoted'
  | 'approved'
  | 'purchased'
  | 'resale_ready'
  | 'rejected'
  | 'cancelled';

export interface TradeInDTO {
  _id: string;
  code: string;
  branchId: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  origin: 'store_sold' | 'external';
  sku: string;
  productName?: string;
  imei: string;
  deviceId?: string;
  inspection: {
    batteryHealth: number;
    screen: string;
    body: string;
    faceId: boolean;
    functionalityOk: boolean;
    replacedParts: string[];
    notes?: string;
  };
  proposedPrice: string;
  approvedPrice?: string;
  resalePrice?: string;
  status: TradeInStatus;
  linkedOrderId?: string;
  inspectedBy: string;
  approvedBy?: string;
  purchasedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type ReturnStatus =
  | 'requested'
  | 'inspected'
  | 'approved'
  | 'refund_pending'
  | 'completed'
  | 'rejected';

export interface ReturnDTO {
  _id: string;
  code: string;
  orderId: string;
  orderCode?: string;
  deviceId: string;
  imei?: string;
  sku: string;
  reason: string;
  type: 'refund' | 'exchange';
  status: ReturnStatus;
  inspection?: {
    condition: string;
    passed: boolean;
    notes?: string;
  };
  approvedRefund: string;
  refundPaymentId?: string;
  exchangeOrderId?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
}

export type ShipmentStatus =
  | 'created'
  | 'in_transit'
  | 'delivered'
  | 'failed'
  | 'returning'
  | 'returned';

export interface ShipmentDTO {
  _id: string;
  code: string;
  orderId: string;
  orderCode?: string;
  carrier: string;
  trackingCode: string;
  status: ShipmentStatus;
  imeis: string[];
  codAmount: string;
  codSettled: boolean;
  codSettledAt?: string;
  deliveredAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockCountDifferenceDTO {
  imei?: string;
  sku: string;
  expectedStatus: string;
  actualStatus: string;
  reason?: string;
}

export interface StockCountDTO {
  _id: string;
  code: string;
  branchId: string;
  locationId: string;
  cutoffAt: string;
  status: 'draft' | 'submitted' | 'approved' | 'posted' | 'rejected';
  expectedCount: number;
  scannedCount: number;
  differences: StockCountDifferenceDTO[];
  createdBy: string;
  approvedBy?: string;
  postedAt?: string;
  createdAt: string;
}

export interface ShiftClosingDTO {
  _id: string;
  code: string;
  branchId: string;
  cashierId: string;
  cashierName?: string;
  status: 'open' | 'closed' | 'approved';
  openedAt: string;
  closedAt?: string;
  openingCash: string;
  expectedCash: string;
  actualCash?: string;
  cashCaptured: string;
  transferCaptured: string;
  cashRefunded: string;
  discrepancy?: string;
  discrepancyReason?: string;
  approvedBy?: string;
  formulaVersion: number;
}

export interface PromotionDTO {
  _id: string;
  code: string;
  name: string;
  type: 'fixed' | 'percent';
  value: string;
  maxDiscount?: string;
  minOrderTotal?: string;
  applicableSkus?: string[];
  startAt: string;
  endAt: string;
  quota: number;
  reservedCount: number;
  usedCount: number;
  active: boolean;
  approvedBy?: string;
}

export interface UserDTO {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  roles: UserRole[];
  canViewCost?: boolean;
  customerId?: string;
  savedProductIds?: string[];
  active: boolean;
  sessionVersion: number;
  createdAt?: string;
}

export interface AccountProfileDTO {
  user: UserDTO;
  customer: CustomerDTO | null;
  stats: {
    totalOrders: number;
    activeOrders: number;
    completedOrders: number;
    totalSpent: string;
    warrantyCount: number;
    savedCount: number;
  };
}

export interface DeviceWarrantyLookupDTO {
  imei: string;
  sku: string;
  productName: string;
  status: DeviceStatus;
  orderCode?: string;
  soldAt?: string;
  warrantyMonths?: number;
  warrantyExpiresAt?: string;
  inWarranty: boolean;
  condition?: DeviceConditionDTO;
  warrantyTickets: Array<{
    _id: string;
    code: string;
    status: WarrantyStatus;
    issueDescription: string;
    diagnosis?: string;
    inWarranty: boolean;
    createdAt?: string;
  }>;
}

export interface HeroCarouselConfigDTO {
  mode: 'random' | 'custom';
  images: string[];
  imageOpacity: number;
  scrimOpacity: number;
  autoplayMs: number;
  heroTitle?: string;
  heroSubtitle?: string;
  updatedAt?: string;
}

export type ShelfCardIconName =
  | 'none'
  | 'check-circle'
  | 'scan-line'
  | 'shield-check'
  | 'refresh-cw'
  | 'truck'
  | 'sparkles'
  | 'award'
  | 'credit-card'
  | 'headphones'
  | 'smartphone'
  | 'zap'
  | 'gift'
  | 'tag';

export interface ShelfEditorialCardDTO {
  id: string;
  size: 'default' | 'wide' | 'half';
  theme: 'light' | 'dark';
  backgroundColor?: string;
  textColor?: string;
  icon?: ShelfCardIconName;
  iconColor?: string;
  eyebrow?: string;
  eyebrowTone?: 'default' | 'orange';
  title: string;
  description?: string;
  priceText?: string;
  imageSrc?: string;
  imageAlt?: string;
  to?: string;
  indicator?: 'chevron' | 'plus' | 'external';
}

export interface ShelfCardSlotDTO {
  id: string;
  kind: 'editorial' | 'stack';
  card?: ShelfEditorialCardDTO;
  stackCards?: ShelfEditorialCardDTO[];
}

export type ShelfProductSource = 'none' | 'featured' | 'all' | 'used' | 'category' | 'manual';

export interface StorefrontShelfDTO {
  id: string;
  enabled: boolean;
  mainTitle: string;
  secondaryTitle?: string;
  actionLabel?: string;
  actionTo?: string;
  scrollStep?: number;
  productSource: ShelfProductSource;
  productCardStyle: 'editorial' | 'product';
  productEditorialTheme?: 'auto' | 'light' | 'dark';
  categoryId?: string;
  productIds?: string[];
  productLimit?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  leadingSlots: ShelfCardSlotDTO[];
  trailingSlots: ShelfCardSlotDTO[];
}

export interface RelatedShelfConfigDTO {
  enabled: boolean;
  mainTitle: string;
  secondaryTemplate: string;
  fallbackSecondary: string;
  actionLabel: string;
  limit: number;
}

export interface StorefrontShelvesConfigDTO {
  shelves: StorefrontShelfDTO[];
  relatedShelf: RelatedShelfConfigDTO;
  updatedAt?: string;
}

export type SeoTitleSeparator = '—' | '|' | '·' | '-' | '»';

export interface SeoPageMetaDTO {
  key: 'home' | 'products' | 'about' | 'contact';
  path: string;
  label: string;
  focusKeyword?: string;
  metaTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  noindex?: boolean;
  nofollow?: boolean;
}

export interface SeoOrganizationDTO {
  name: string;
  legalName?: string;
  logoUrl?: string;
  phone?: string;
  email?: string;
  streetAddress?: string;
  city?: string;
  country?: string;
  sameAs: string[];
}

export interface SeoRedirectRuleDTO {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: 301 | 302;
  enabled: boolean;
}

export interface SeoConfigDTO {
  siteName: string;
  titleSeparator: SeoTitleSeparator;
  titleTemplate: string;
  siteUrl: string;
  defaultTitle: string;
  defaultDescription: string;
  defaultKeywords: string;
  defaultOgImage: string;
  twitterCard: 'summary_large_image' | 'summary';
  twitterHandle?: string;
  locale: string;
  robotsIndex: boolean;
  robotsFollow: boolean;
  robotsTxtExtra?: string;
  googleSiteVerification?: string;
  bingSiteVerification?: string;
  enableSitemap: boolean;
  enableProductSchema: boolean;
  enableOrganizationSchema: boolean;
  organization: SeoOrganizationDTO;
  pages: SeoPageMetaDTO[];
  redirects: SeoRedirectRuleDTO[];
  updatedAt?: string;
}

export interface SeoAuditProductItemDTO {
  _id: string;
  name: string;
  slug: string;
  brand: string;
  minPrice: string;
  score: number;
  status: 'good' | 'ok' | 'poor';
  hasCustomSeo: boolean;
  focusKeyword: string;
  metaTitle: string;
  metaDescription: string;
  noindex: boolean;
  issues: string[];
}

export interface SeoAuditDTO {
  overallScore: number;
  summary: {
    totalProducts: number;
    goodProducts: number;
    okProducts: number;
    poorProducts: number;
    missingMetaDesc: number;
    missingKeyword: number;
    missingImage: number;
    indexedUrls: number;
  };
  globalChecks: Array<{
    id: string;
    status: 'pass' | 'warn' | 'fail';
    label: string;
    detail: string;
  }>;
  productAudits: SeoAuditProductItemDTO[];
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  requestId?: string;
}

export interface PageInfo {
  page: number;
  limit: number;
  total: number;
  hasNext: boolean;
  nextCursor?: string | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  pageInfo: PageInfo;
}

export interface ReportSummaryDTO {
  period: { startDate: string; endDate: string; timezone: string };
  salesRevenue: string;
  grossProfit?: string;
  totalCost?: string;
  orderCount: number;
  capturedCash: string;
  refundedCash: string;
  netCash: string;
  tradeInOutflow: string;
  tradeInCount: number;
  warrantyCount: number;
  warrantyRate: number;
  dailySeries: Array<{
    date: string;
    revenue: number;
    captured: number;
    refunded: number;
    orders: number;
  }>;
  topProducts: Array<{
    sku: string;
    productName: string;
    unitsSold: number;
    revenue: string;
  }>;
  inventoryByStatus: Record<string, number>;
}
