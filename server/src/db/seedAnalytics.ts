import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';
import { DEFAULT_BRANCH_ID, DEFAULT_LOCATIONS } from '../contracts/types.js';
import { Customer, Product } from '../models/core.models.js';
import { User } from '../models/user.model.js';
import {
  Device,
  DeviceEvent,
  Order,
  Payment,
  TradeIn,
  Warranty,
} from '../models/operations.models.js';
import { addVnd, toDecimal128 } from '../utils/money.js';
import { seedDatabase } from './seed.js';

interface HistoricalOrderSpec {
  code: string;
  daysAgo: number;
  hourVn: number;
  channel: 'store' | 'online';
  paymentMethod: 'cash' | 'transfer' | 'cod';
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  items: Array<{
    sku: string;
    imei: string;
    price: string;
    cost: string;
    discount?: string;
  }>;
  refundAmount?: string;
}

const HISTORICAL_ORDERS: HistoricalOrderSpec[] = [
  {
    code: 'ORD-HIST-001',
    daysAgo: 26,
    hourVn: 10,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [{ sku: 'IP16PM-256-NAT', imei: '350990000000101', price: '34990000', cost: '29500000' }],
  },
  {
    code: 'ORD-HIST-002',
    daysAgo: 25,
    hourVn: 14,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [
      { sku: 'S25U-256-BLK', imei: '350990000000102', price: '33990000', cost: '27800000', discount: '500000' },
      { sku: 'AWU2-49-NAT', imei: '350990000000103', price: '22990000', cost: '19200000' },
    ],
  },
  {
    code: 'ORD-HIST-003',
    daysAgo: 24,
    hourVn: 16,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [{ sku: 'XM15U-512-BLK', imei: '350990000000104', price: '31990000', cost: '26200000' }],
  },
  {
    code: 'ORD-HIST-004',
    daysAgo: 22,
    hourVn: 11,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [
      { sku: 'IP16PM-512-DES', imei: '350990000000105', price: '40990000', cost: '34800000' },
      { sku: 'IPADAIRM3-256-BLU', imei: '350990000000106', price: '21490000', cost: '17900000' },
    ],
  },
  {
    code: 'ORD-HIST-005',
    daysAgo: 21,
    hourVn: 15,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [{ sku: 'IP15P-256-BLU-USED', imei: '350990000000107', price: '21990000', cost: '17100000' }],
    refundAmount: '3000000',
  },
  {
    code: 'ORD-HIST-006',
    daysAgo: 20,
    hourVn: 13,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [
      { sku: 'IP16PM-256-NAT', imei: '350990000000108', price: '34990000', cost: '29500000' },
      { sku: 'S25U-512-GRY', imei: '350990000000109', price: '37990000', cost: '31200000', discount: '1000000' },
    ],
  },
  {
    code: 'ORD-HIST-007',
    daysAgo: 19,
    hourVn: 18,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [{ sku: 'AWU2-49-BLK', imei: '350990000000110', price: '23490000', cost: '19600000' }],
  },
  {
    code: 'ORD-HIST-008',
    daysAgo: 17,
    hourVn: 10,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [
      { sku: 'IP16PM-512-DES', imei: '350990000000111', price: '40990000', cost: '34800000' },
      { sku: 'XM15U-512-WHT', imei: '350990000000112', price: '31990000', cost: '26200000' },
    ],
  },
  {
    code: 'ORD-HIST-009',
    daysAgo: 16,
    hourVn: 14,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [{ sku: 'IPADAIRM3-256-BLU', imei: '350990000000113', price: '21490000', cost: '17900000' }],
  },
  {
    code: 'ORD-HIST-010',
    daysAgo: 15,
    hourVn: 17,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [
      { sku: 'IP16PM-256-NAT', imei: '350990000000114', price: '34990000', cost: '29500000' },
      { sku: 'IP16PM-256-NAT', imei: '350990000000115', price: '34990000', cost: '29500000', discount: '500000' },
    ],
  },
  {
    code: 'ORD-HIST-011',
    daysAgo: 13,
    hourVn: 11,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [{ sku: 'S25U-256-BLK', imei: '350990000000116', price: '33990000', cost: '27800000' }],
    refundAmount: '8500000',
  },
  {
    code: 'ORD-HIST-012',
    daysAgo: 12,
    hourVn: 15,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [
      { sku: 'XM15U-512-BLK', imei: '350990000000117', price: '31990000', cost: '26200000' },
      { sku: 'AWU2-49-NAT', imei: '350990000000118', price: '22990000', cost: '19200000' },
    ],
  },
  {
    code: 'ORD-HIST-013',
    daysAgo: 11,
    hourVn: 19,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [{ sku: 'IP16PM-512-DES', imei: '350990000000119', price: '40990000', cost: '34800000' }],
  },
  {
    code: 'ORD-HIST-014',
    daysAgo: 10,
    hourVn: 10,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [
      { sku: 'S25U-512-GRY', imei: '350990000000120', price: '37990000', cost: '31200000' },
      { sku: 'IP15P-256-BLU-USED', imei: '350990000000121', price: '21990000', cost: '17100000' },
    ],
  },
  {
    code: 'ORD-HIST-015',
    daysAgo: 9,
    hourVn: 14,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [
      { sku: 'IP16PM-256-NAT', imei: '350990000000122', price: '34990000', cost: '29500000' },
      { sku: 'IPADAIRM3-256-BLU', imei: '350990000000123', price: '21490000', cost: '17900000' },
      { sku: 'AWU2-49-BLK', imei: '350990000000124', price: '23490000', cost: '19600000' },
    ],
  },
  {
    code: 'ORD-HIST-016',
    daysAgo: 8,
    hourVn: 16,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [{ sku: 'S25U-256-BLK', imei: '350990000000125', price: '33990000', cost: '27800000' }],
  },
  {
    code: 'ORD-HIST-017',
    daysAgo: 7,
    hourVn: 12,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [
      { sku: 'IP16PM-512-DES', imei: '350990000000126', price: '40990000', cost: '34800000', discount: '500000' },
      { sku: 'IP16PM-256-NAT', imei: '350990000000127', price: '34990000', cost: '29500000' },
    ],
  },
  {
    code: 'ORD-HIST-018',
    daysAgo: 6,
    hourVn: 15,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [{ sku: 'XM15U-512-WHT', imei: '350990000000128', price: '31990000', cost: '26200000' }],
    refundAmount: '6000000',
  },
  {
    code: 'ORD-HIST-019',
    daysAgo: 5,
    hourVn: 11,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [
      { sku: 'S25U-512-GRY', imei: '350990000000129', price: '37990000', cost: '31200000' },
      { sku: 'AWU2-49-NAT', imei: '350990000000130', price: '22990000', cost: '19200000' },
    ],
  },
  {
    code: 'ORD-HIST-020',
    daysAgo: 4,
    hourVn: 17,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [
      { sku: 'IP16PM-256-NAT', imei: '350990000000131', price: '34990000', cost: '29500000' },
      { sku: 'IPADAIRM3-256-BLU', imei: '350990000000132', price: '21490000', cost: '17900000' },
    ],
  },
  {
    code: 'ORD-HIST-021',
    daysAgo: 3,
    hourVn: 14,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [
      { sku: 'IP16PM-512-DES', imei: '350990000000133', price: '40990000', cost: '34800000' },
      { sku: 'S25U-256-BLK', imei: '350990000000134', price: '33990000', cost: '27800000' },
      { sku: 'IP15P-256-BLU-USED', imei: '350990000000135', price: '21990000', cost: '17100000' },
    ],
  },
  {
    code: 'ORD-HIST-022',
    daysAgo: 2,
    hourVn: 16,
    channel: 'store',
    paymentMethod: 'cash',
    customerEmail: 'customer@axist.vn',
    customerName: 'Đỗ Anh Tuấn',
    customerPhone: '0909123456',
    items: [
      { sku: 'XM15U-512-BLK', imei: '350990000000136', price: '31990000', cost: '26200000' },
      { sku: 'AWU2-49-BLK', imei: '350990000000137', price: '23490000', cost: '19600000' },
    ],
  },
  {
    code: 'ORD-HIST-023',
    daysAgo: 1,
    hourVn: 13,
    channel: 'online',
    paymentMethod: 'transfer',
    customerEmail: 'minhchau.nguyen@example.vn',
    customerName: 'Nguyễn Thị Minh Châu',
    customerPhone: '0918222333',
    items: [
      { sku: 'IP16PM-256-NAT', imei: '350990000000138', price: '34990000', cost: '29500000' },
      { sku: 'S25U-512-GRY', imei: '350990000000139', price: '37990000', cost: '31200000', discount: '1000000' },
    ],
    refundAmount: '4500000',
  },
  {
    code: 'ORD-HIST-024',
    daysAgo: 0,
    hourVn: 11,
    channel: 'store',
    paymentMethod: 'transfer',
    customerEmail: 'hoangnam.le@example.vn',
    customerName: 'Lê Hoàng Nam',
    customerPhone: '0938444555',
    items: [
      { sku: 'IP16PM-512-DES', imei: '350990000000140', price: '40990000', cost: '34800000' },
      { sku: 'IPADAIRM3-256-BLU', imei: '350990000000141', price: '21490000', cost: '17900000' },
    ],
  },
];

export async function seedAnalyticsHistory(): Promise<{
  ordersAdded: number;
  paymentsAdded: number;
  devicesAdded: number;
  warrantiesAdded: number;
  tradeInsAdded: number;
}> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo analytics seed in production.');
  }

  await seedDatabase();

  const [salesUser, cashierUser, techUser, managerUser, customers, products] = await Promise.all([
    User.findOne({ email: 'sales@axist.vn' }).lean(),
    User.findOne({ email: 'cashier@axist.vn' }).lean(),
    User.findOne({ email: 'tech@axist.vn' }).lean(),
    User.findOne({ email: 'manager@axist.vn' }).lean(),
    Customer.find({}).lean(),
    Product.find({}).lean(),
  ]);

  if (!salesUser || !cashierUser || !techUser || !managerUser) {
    throw new Error('Demo staff accounts missing. Run base seed first.');
  }

  const customerByEmail = new Map(customers.map((c) => [c.emailNormalized ?? '', c]));
  const skuToProduct = new Map<string, { productId: mongoose.Types.ObjectId; productName: string }>();
  for (const prod of products) {
    for (const v of prod.variants) {
      skuToProduct.set(v.sku, { productId: prod._id, productName: prod.name });
    }
  }

  const now = new Date();
  let ordersAdded = 0;
  let paymentsAdded = 0;
  let devicesAdded = 0;

  for (const spec of HISTORICAL_ORDERS) {
    const existingOrder = await Order.findOne({ code: spec.code }).lean();
    if (existingOrder) continue;

    // Timestamp in Asia/Ho_Chi_Minh (+07:00) on (now - daysAgo)
    const vnAnchor = new Date(now.getTime() - spec.daysAgo * 86400_000);
    const vnParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(vnAnchor);
    const y = vnParts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = vnParts.find((p) => p.type === 'month')?.value ?? '12';
    const d = vnParts.find((p) => p.type === 'day')?.value ?? '01';
    const orderDate = new Date(
      `${y}-${m}-${d}T${String(spec.hourVn).padStart(2, '0')}:15:00.000+07:00`,
    );
    const warrantyEnd = new Date(orderDate.getTime() + 365 * 86400_000);

    const cust = customerByEmail.get(spec.customerEmail);
    const orderId = new mongoose.Types.ObjectId();

    let subtotal = '0';
    let discountTotal = '0';
    let total = '0';

    const orderItems: Array<{
      sku: string;
      productId: mongoose.Types.ObjectId;
      productName: string;
      trackingMode: 'serialized';
      deviceIds: mongoose.Types.ObjectId[];
      imeis: string[];
      quantity: number;
      unitPrice: mongoose.Types.Decimal128;
      discount: mongoose.Types.Decimal128;
      finalPrice: mongoose.Types.Decimal128;
      unitCosts: mongoose.Types.Decimal128[];
      warrantyMonths: number;
    }> = [];

    for (const item of spec.items) {
      const prodInfo = skuToProduct.get(item.sku);
      if (!prodInfo) continue;

      const deviceId = new mongoose.Types.ObjectId();
      const existingDev = await Device.findOne({ imei: item.imei }).lean();
      let resolvedDeviceId = deviceId;
      if (existingDev) {
        resolvedDeviceId = existingDev._id;
      } else {
        await Device.create({
          _id: deviceId,
          sku: item.sku,
          productId: prodInfo.productId,
          branchId: DEFAULT_BRANCH_ID,
          locationId: DEFAULT_LOCATIONS.SALES,
          imei: item.imei,
          identifiers: [`imei:${item.imei}`],
          status: 'sold',
          ownership: 'customer',
          condition: { grade: item.sku.endsWith('-USED') ? 'like_new' : 'new', batteryHealth: item.sku.endsWith('-USED') ? 92 : 100 },
          currentCost: toDecimal128(item.cost),
          soldOrderId: orderId,
          soldAt: orderDate,
          warrantyExpiresAt: warrantyEnd,
        });
        devicesAdded += 1;

        await DeviceEvent.create({
          deviceId,
          type: 'sale',
          occurredAt: orderDate,
          actorId: salesUser._id,
          actorName: salesUser.name,
          sourceType: 'order',
          sourceId: String(orderId),
          sourceCode: spec.code,
          fromStatus: 'reserved',
          toStatus: 'sold',
          branchId: DEFAULT_BRANCH_ID,
          locationId: DEFAULT_LOCATIONS.SALES,
          amount: toDecimal128(item.price),
        });
      }

      const disc = item.discount ?? '0';
      const finalPrice = String(BigInt(item.price) - BigInt(disc));
      subtotal = addVnd(subtotal, item.price);
      discountTotal = addVnd(discountTotal, disc);
      total = addVnd(total, finalPrice);

      orderItems.push({
        sku: item.sku,
        productId: prodInfo.productId,
        productName: prodInfo.productName,
        trackingMode: 'serialized',
        deviceIds: [resolvedDeviceId],
        imeis: [item.imei],
        quantity: 1,
        unitPrice: toDecimal128(item.price),
        discount: toDecimal128(disc),
        finalPrice: toDecimal128(finalPrice),
        unitCosts: [toDecimal128(item.cost)],
        warrantyMonths: 12,
      });
    }

    if (orderItems.length === 0) continue;

    const refundAmt = spec.refundAmount ?? '0';

    await Order.create({
      _id: orderId,
      code: spec.code,
      channel: spec.channel,
      branchId: DEFAULT_BRANCH_ID,
      customerId: cust?._id,
      customerName: spec.customerName,
      customerPhone: spec.customerPhone,
      status: 'completed',
      currency: 'VND',
      items: orderItems,
      subtotal: toDecimal128(subtotal),
      discountTotal: toDecimal128(discountTotal),
      deliveryFee: toDecimal128('0'),
      total: toDecimal128(total),
      paymentMethod: spec.paymentMethod,
      financial: {
        capturedAmount: toDecimal128(total),
        refundedAmount: toDecimal128(refundAmt),
        refundReserved: toDecimal128('0'),
      },
      fulfilledAt: orderDate,
      createdBy: salesUser._id,
      createdAt: orderDate,
      updatedAt: orderDate,
    });
    ordersAdded += 1;

    await Payment.create({
      orderId,
      kind: 'capture',
      status: 'succeeded',
      method: spec.paymentMethod,
      amount: toDecimal128(total),
      provider: spec.paymentMethod === 'cash' ? 'internal_cash' : 'bank_transfer',
      providerTransactionId: `TXN-${spec.code}-CAP`,
      evidenceRef: `EVD-${spec.code}`,
      succeededAt: orderDate,
      createdBy: cashierUser._id,
      createdAt: orderDate,
      updatedAt: orderDate,
    });
    paymentsAdded += 1;

    if (BigInt(refundAmt) > 0n) {
      const refundDate = new Date(orderDate.getTime() + 2 * 3600_000);
      await Payment.create({
        orderId,
        kind: 'refund',
        status: 'succeeded',
        method: 'transfer',
        amount: toDecimal128(refundAmt),
        provider: 'bank_transfer',
        providerTransactionId: `TXN-${spec.code}-REF`,
        evidenceRef: `REF-${spec.code}`,
        succeededAt: refundDate,
        createdBy: cashierUser._id,
        createdAt: refundDate,
        updatedAt: refundDate,
      });
      paymentsAdded += 1;
    }
  }

  // Add 3 extra historical trade-ins (purchased) so Trade-In KPI looks rich
  let tradeInsAdded = 0;
  const extraTradeIns = [
    { code: 'TRD-HIST-002', imei: '350990000000101', sku: 'IP16PM-256-NAT', name: 'iPhone 16 Pro Max', price: '22500000', daysAgo: 18 },
    { code: 'TRD-HIST-003', imei: '350990000000104', sku: 'XM15U-512-BLK', name: 'Xiaomi 15 Ultra', price: '19800000', daysAgo: 11 },
    { code: 'TRD-HIST-004', imei: '350990000000107', sku: 'IP15P-256-BLU-USED', name: 'iPhone 15 Pro Thu Cũ', price: '15500000', daysAgo: 5 },
  ];

  for (const ti of extraTradeIns) {
    const exists = await TradeIn.findOne({ code: ti.code }).lean();
    if (exists) continue;
    const dev = await Device.findOne({ imei: ti.imei }).lean();
    const purchasedAt = new Date(now.getTime() - ti.daysAgo * 86400_000);
    await TradeIn.create({
      code: ti.code,
      branchId: DEFAULT_BRANCH_ID,
      customerName: 'Khách thu cũ tại quầy',
      customerPhone: '0909888777',
      origin: 'external',
      sku: ti.sku,
      productName: ti.name,
      imei: ti.imei,
      deviceId: dev?._id,
      inspection: {
        batteryHealth: 91,
        screen: 'Đẹp 99%',
        body: 'Nguyên bản',
        faceId: true,
        functionalityOk: true,
        replacedParts: [],
      },
      proposedPrice: toDecimal128(ti.price),
      approvedPrice: toDecimal128(ti.price),
      resalePrice: toDecimal128(String(BigInt(ti.price) + 4500000n)),
      status: 'resale_ready',
      inspectedBy: techUser._id,
      approvedBy: managerUser._id,
      purchasedAt,
    });
    tradeInsAdded += 1;
  }

  // Add 2 extra warranties
  let warrantiesAdded = 0;
  const extraWarranties = [
    { code: 'WRT-HIST-002', imei: '350990000000102', issue: 'Kiểm tra cảm biến tiệm cận', status: 'completed' as const, daysAgo: 9 },
    { code: 'WRT-HIST-003', imei: '350990000000111', issue: 'Vệ sinh loa & cổng sạc USB-C', status: 'repairing' as const, daysAgo: 2 },
  ];
  for (const w of extraWarranties) {
    const exists = await Warranty.findOne({ code: w.code }).lean();
    if (exists) continue;
    const dev = await Device.findOne({ imei: w.imei }).lean();
    if (!dev) continue;
    const createdAt = new Date(now.getTime() - w.daysAgo * 86400_000);
    await Warranty.create({
      code: w.code,
      deviceId: dev._id,
      imei: dev.imei,
      sku: dev.sku,
      productName: 'Thiết bị chính hãng',
      customerName: 'Nguyễn Thị Minh Châu',
      customerPhone: '0918222333',
      orderId: dev.soldOrderId,
      inWarranty: true,
      warrantyExpiresAt: dev.warrantyExpiresAt,
      status: w.status,
      custodyStatus: w.status === 'completed' ? 'returned_to_customer' : 'store_custody',
      issueDescription: w.issue,
      accessories: ['Cáp sạc'],
      receivedBy: techUser._id,
      technicianId: techUser._id,
      createdAt,
      updatedAt: createdAt,
    });
    warrantiesAdded += 1;
  }

  return { ordersAdded, paymentsAdded, devicesAdded, warrantiesAdded, tradeInsAdded };
}

if (import.meta.main) {
  try {
    await connectDB();
    const res = await seedAnalyticsHistory();
    console.log('[seed:analytics] Completed successfully:', res);
  } catch (err) {
    console.error('[seed:analytics] Failed:', err);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}
