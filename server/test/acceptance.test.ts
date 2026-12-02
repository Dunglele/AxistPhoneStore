import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import mongoose from 'mongoose';

// Deterministic secrets for isolated test process before importing Express app
process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(48).toString('hex');
process.env.PAYMENT_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || 'test-hmac-secret-axist-2026';
process.env.SHIPPING_WEBHOOK_SECRET = process.env.SHIPPING_WEBHOOK_SECRET || 'test-shipping-secret-axist-2026';

const { app } = await import('../index.js');
const { runMigrations } = await import('../src/db/migrate.js');
const { seedDatabase } = await import('../src/db/seed.js');
const { Category, Outbox, Product, Supplier } = await import('../src/models/core.models.js');
const {
  Device,
  Inventory,
  Order,
  Payment,
  Promotion,
  ReturnRecord,
  ShiftClosing,
  TradeIn,
} = await import('../src/models/operations.models.js');
const { toDecimal128, fromDecimal128 } = await import('../src/utils/money.js');
const { runOutboxBatch, runReservationExpirySweep } = await import('../src/workers/backgroundWorkers.js');

const TEST_MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/?replicaSet=rs0';
const UNIQUE_DB_NAME = `axist_acceptance_${crypto.randomUUID().replaceAll('-', '')}`;

let server: Server;
let baseUrl: string;

interface TokenBundle {
  token: string;
  cookie: string;
  user: {
    _id: string;
    email: string;
    role: string;
    roles: string[];
    customerId?: string;
    sessionVersion: number;
  };
}

const tokens = new Map<string, TokenBundle>();

interface ApiResponse<T = Record<string, unknown>> {
  status: number;
  headers: Headers;
  body: T;
}

async function api<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    cookie?: string;
    headers?: Record<string, string>;
    skipCsrf?: boolean;
  } = {},
): Promise<ApiResponse<T>> {
  const method = options.method ?? (options.body !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {
    ...options.headers,
  };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (!options.skipCsrf && !headers['X-Requested-With']) {
    headers['X-Requested-With'] = 'mern-client';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  } else if (options.cookie) {
    headers.cookie = options.cookie;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body:
      options.body !== undefined
        ? typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body)
        : undefined,
  });

  const text = await res.text();
  let parsed: unknown = {};
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }

  return {
    status: res.status,
    headers: res.headers,
    body: parsed as T,
  };
}

async function loginAs(email: string, password = 'Axist@2026'): Promise<TokenBundle> {
  const res = await api<{ token: string; user: TokenBundle['user'] }>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Expected login 200 for ${email}, got ${res.status}: ${JSON.stringify(res.body)}`);
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0] ?? '';
  return { token: res.body.token, cookie, user: res.body.user };
}

function signWebhookPayload(rawJson: string, secret = process.env.PAYMENT_WEBHOOK_SECRET!): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(rawJson).digest('hex')}`;
}

async function assertInventoryReconciled(context: string): Promise<void> {
  const adminToken = tokens.get('admin')!.token;
  const res = await api<{
    ok: boolean;
    checkedSkus: number;
    discrepancies: unknown[];
  }>('/inventory/reconcile', { token: adminToken });
  assert.equal(res.status, 200, `${context}: reconcile HTTP status`);
  assert.equal(
    res.body.ok,
    true,
    `${context}: inventory reconciliation discrepancies: ${JSON.stringify(res.body.discrepancies)}`,
  );
  assert.deepEqual(res.body.discrepancies, []);
}

before(async () => {
  await mongoose.connect(TEST_MONGO_URI, {
    dbName: UNIQUE_DB_NAME,
    maxPoolSize: 50,
  });

  const mig = await runMigrations();
  assert.ok(mig.validatorsApplied >= 11, 'Expected >= 11 native validators');
  assert.ok(mig.indexesEnsured >= 40, 'Expected >= 40 indexes');

  await seedDatabase();

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}/api`;

  // Login each seeded role once and cache tokens (keeps bcrypt overhead & rate-limit low)
  const roleEmails: Array<[string, string]> = [
    ['admin', 'admin@axist.vn'],
    ['manager', 'manager@axist.vn'],
    ['sales', 'sales@axist.vn'],
    ['warehouse', 'warehouse@axist.vn'],
    ['technician', 'tech@axist.vn'],
    ['cashier', 'cashier@axist.vn'],
    ['customer', 'customer@axist.vn'],
  ];
  for (const [key, email] of roleEmails) {
    tokens.set(key, await loginAs(email));
  }
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  try {
    // Safety guard: ONLY drop our uniquely named isolated acceptance database
    if (mongoose.connection.name === UNIQUE_DB_NAME) {
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
});

describe('G9 Automated Acceptance Suite — Real MongoDB 8.0 Replica Set', () => {
  // =========================================================================
  // 1. Auth, RBAC, Ownership & Security (T01, T02, T03, T36, T37)
  // =========================================================================
  test('T01, T02, T03, T36, T37: Auth, RBAC, ownership isolation, sessionVersion revocation & operator injection', async () => {
    const admin = tokens.get('admin')!;
    const warehouse = tokens.get('warehouse')!;
    const sales = tokens.get('sales')!;
    const customer = tokens.get('customer')!;

    // Wrong password -> 401
    const wrongPass = await api('/auth/login', {
      body: { email: 'admin@axist.vn', password: 'WrongPassword!123' },
    });
    assert.equal(wrongPass.status, 401);

    // T02: Customer can read own order ORD-2026-0001 (without unitCosts), blocked 403 on another customer's ORD-2026-0002
    const ownOrderDoc = await Order.findOne({ code: 'ORD-2026-0001' }).lean();
    const otherOrderDoc = await Order.findOne({ code: 'ORD-2026-0002' }).lean();
    assert.ok(ownOrderDoc && otherOrderDoc);

    const readOwn = await api<{ data: { code: string; items: Array<{ unitCosts?: unknown }> } }>(
      `/orders/${String(ownOrderDoc._id)}`,
      { token: customer.token },
    );
    assert.equal(readOwn.status, 200);
    assert.equal(readOwn.body.data.code, 'ORD-2026-0001');
    assert.equal(readOwn.body.data.items[0].unitCosts, undefined);

    const readOther = await api(`/orders/${String(otherOrderDoc._id)}`, { token: customer.token });
    assert.equal(readOther.status, 403);

    // T03: Warehouse calling POST /api/refunds -> 403; Sales calling PO approve -> 403
    const warehouseRefund = await api('/refunds', {
      token: warehouse.token,
      body: { orderId: String(ownOrderDoc._id), amount: '100000' },
    });
    assert.equal(warehouseRefund.status, 403);

    const salesApprovePo = await api(`/purchase-orders/${String(new mongoose.Types.ObjectId())}/approve`, {
      token: sales.token,
      body: {},
    });
    assert.equal(salesApprovePo.status, 403);

    // T01 & T36: Create staff user -> login -> Admin changes role -> sessionVersion increments -> old cookie & token immediately 401!
    const createdStaff = await api<{ data: { _id: string; sessionVersion: number } }>('/users', {
      token: admin.token,
      body: {
        name: 'Nhân viên Kiểm thử RBAC',
        email: 'rbac.staff@axist.vn',
        password: 'StaffPassword@2026',
        role: 'sales',
      },
    });
    assert.equal(createdStaff.status, 201);
    assert.equal(createdStaff.body.data.sessionVersion, 1);

    const staffSession = await loginAs('rbac.staff@axist.vn', 'StaffPassword@2026');
    const meBeforeToken = await api('/auth/me', { token: staffSession.token });
    const meBeforeCookie = await api('/auth/me', { cookie: staffSession.cookie });
    assert.equal(meBeforeToken.status, 200);
    assert.equal(meBeforeCookie.status, 200);

    // Admin changes role sales -> warehouse
    const roleChange = await api<{ data: { role: string; sessionVersion: number } }>(
      `/users/${createdStaff.body.data._id}`,
      {
        method: 'PATCH',
        token: admin.token,
        body: { role: 'warehouse' },
      },
    );
    assert.equal(roleChange.status, 200);
    assert.equal(roleChange.body.data.role, 'warehouse');
    assert.equal(roleChange.body.data.sessionVersion, 2);

    // Both old Bearer token AND old Cookie are immediately revoked -> 401!
    assert.equal((await api('/auth/me', { token: staffSession.token })).status, 401);
    assert.equal((await api('/auth/me', { cookie: staffSession.cookie })).status, 401);

    // Deactivate user -> locked account cannot login (401)
    const deactivate = await api(`/users/${createdStaff.body.data._id}`, {
      method: 'PATCH',
      token: admin.token,
      body: { active: false },
    });
    assert.equal(deactivate.status, 200);
    const lockedLogin = await api('/auth/login', {
      body: { email: 'rbac.staff@axist.vn', password: 'StaffPassword@2026' },
    });
    assert.equal(lockedLogin.status, 401);

    // T37: Operator injection ($gt / $where / $ne) rejected -> 422
    const injBodyGt = await api('/categories', {
      token: admin.token,
      body: {
        code: 'CAT_INJ',
        name: 'Bad Cat',
        trackingMode: 'bulk',
        attributes: [],
        extra: { $gt: '' },
      },
    });
    assert.equal(injBodyGt.status, 422);

    const injBodyWhere = await api('/products', {
      token: admin.token,
      body: {
        name: 'Bad Prod',
        brand: 'Test',
        categoryId: 'CAT_PHONE',
        specifications: { $where: '1==1' },
        variants: [{ sku: 'BAD-INJ-1', color: 'Black', price: '1000000' }],
      },
    });
    assert.equal(injBodyWhere.status, 422);

    const injQuery = await api('/products?spec.%24gt=0');
    assert.equal(injQuery.status, 422);
  });

  // =========================================================================
  // 2. Dynamic Catalog, Polymorphic Schema & Native Validators (T04, N01, N02, N03)
  // =========================================================================
  test('T04, N01, N02, N03: Dynamic category CAT_AUDIO, polymorphic product filter, wrong spec type, duplicate SKU & native $jsonSchema', async () => {
    const admin = tokens.get('admin')!;

    // N01: Create brand-new dynamic category CAT_AUDIO with custom attributes
    const createCat = await api<{ data: { _id: string; code: string; attributes: unknown[] } }>(
      '/categories',
      {
        token: admin.token,
        body: {
          code: 'CAT_AUDIO',
          name: 'Tai nghe Hi-Res',
          slug: 'tai-nghe-hi-res',
          trackingMode: 'serialized',
          attributes: [
            { key: 'driverMm', label: 'Đường kính driver', type: 'number', required: true, unit: 'mm', filterable: true },
            { key: 'anc', label: 'Chống ồn chủ động', type: 'boolean', required: true, filterable: true },
            {
              key: 'codec',
              label: 'Codec Bluetooth',
              type: 'enum',
              required: true,
              options: ['AAC', 'LDAC', 'aptX'],
              filterable: true,
            },
            { key: 'batteryHours', label: 'Thời lượng pin', type: 'number', required: false, unit: 'giờ', filterable: true },
          ],
        },
      },
    );
    assert.equal(createCat.status, 201);
    assert.equal(createCat.body.data.code, 'CAT_AUDIO');
    const audioCatId = createCat.body.data._id;

    // N02: Create polymorphic product using custom attributes
    const createProd = await api<{ data: { _id: string; specifications: Record<string, unknown> } }>(
      '/products',
      {
        token: admin.token,
        body: {
          name: 'Sony WH-1000XM6',
          brand: 'Sony',
          categoryId: audioCatId,
          specifications: {
            driverMm: 40,
            anc: true,
            codec: 'LDAC',
            batteryHours: 36,
          },
          variants: [
            {
              sku: 'SONY-XM6-BLK',
              color: 'Đen Nhám',
              price: '9490000',
              warrantyMonths: 12,
            },
          ],
        },
      },
    );
    assert.equal(createProd.status, 201);
    assert.equal(createProd.body.data.specifications.codec, 'LDAC');

    // Filter via GET /api/products?categoryId=...&spec.<key>=...
    const filtered = await api<{ data: Array<{ _id: string; name: string }> }>(
      `/products?categoryId=${audioCatId}&spec.anc=true&spec.codec=LDAC&spec.driverMm_min=35`,
    );
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data.length, 1);
    assert.equal(filtered.body.data[0].name, 'Sony WH-1000XM6');

    const filteredMiss = await api<{ data: unknown[] }>(
      `/products?categoryId=${audioCatId}&spec.codec=AAC`,
    );
    assert.equal(filteredMiss.status, 200);
    assert.equal(filteredMiss.body.data.length, 0);

    // N03: Reject wrong spec type (string instead of number, invalid enum) -> 422
    const wrongSpecType = await api('/products', {
      token: admin.token,
      body: {
        name: 'Bad Audio Spec',
        brand: 'Sony',
        categoryId: audioCatId,
        specifications: {
          driverMm: 'forty-mm',
          anc: true,
          codec: 'LDAC',
        },
        variants: [{ sku: 'BAD-SPEC-1', color: 'Silver', price: '5000000' }],
      },
    });
    assert.equal(wrongSpecType.status, 422);

    const badEnumSpec = await api('/products', {
      token: admin.token,
      body: {
        name: 'Bad Enum Audio',
        brand: 'Sony',
        categoryId: audioCatId,
        specifications: {
          driverMm: 40,
          anc: true,
          codec: 'MP3_INVALID',
        },
        variants: [{ sku: 'BAD-ENUM-1', color: 'Silver', price: '5000000' }],
      },
    });
    assert.equal(badEnumSpec.status, 422);

    // T04: Duplicate SKU inside same product -> 422
    const dupIntraSku = await api('/products', {
      token: admin.token,
      body: {
        name: 'Dup Intra Product',
        brand: 'Sony',
        categoryId: audioCatId,
        specifications: { driverMm: 40, anc: true, codec: 'AAC' },
        variants: [
          { sku: 'DUP-INTRA-01', color: 'Đen', price: '5000000' },
          { sku: 'DUP-INTRA-01', color: 'Trắng', price: '5100000' },
        ],
      },
    });
    assert.equal(dupIntraSku.status, 422);

    // T04: Duplicate SKU across products -> 409 via MongoDB unique index uq_products_variants_sku
    const dupCrossSku = await api('/products', {
      token: admin.token,
      body: {
        name: 'Dup Cross Product',
        brand: 'Sony',
        categoryId: audioCatId,
        specifications: { driverMm: 40, anc: false, codec: 'AAC' },
        variants: [{ sku: 'SONY-XM6-BLK', color: 'Bạc', price: '8990000' }],
      },
    });
    assert.equal(dupCrossSku.status, 409);

    // Native MongoDB $jsonSchema blocks invalid direct DB writes (code 121)
    const db = mongoose.connection.db!;
    await assert.rejects(
      () =>
        db.collection('inventory').insertOne({
          sku: 'RAW-BAD-NEG',
          productId: new mongoose.Types.ObjectId(),
          trackingMode: 'serialized',
          branchId: 'CN01',
          stock: -5,
          reserved: 0,
          shipped: 0,
          quarantined: 0,
        }),
      (err: unknown) => typeof err === 'object' && err !== null && (err as { code?: number }).code === 121,
    );

    await assert.rejects(
      () =>
        db.collection('orders').insertOne({
          code: 'ORD-BAD-FIN',
          channel: 'store',
          branchId: 'CN01',
          customerName: 'Bad Financial',
          status: 'paid',
          currency: 'VND',
          items: [
            {
              sku: 'IP16PM-256-NAT',
              productId: new mongoose.Types.ObjectId(),
              productName: 'Test',
              trackingMode: 'serialized',
              deviceIds: [],
              quantity: 1,
              unitPrice: toDecimal128('10000000'),
              discount: toDecimal128('0'),
              finalPrice: toDecimal128('10000000'),
              warrantyMonths: 12,
            },
          ],
          subtotal: toDecimal128('10000000'),
          discountTotal: toDecimal128('0'),
          deliveryFee: toDecimal128('0'),
          total: toDecimal128('10000000'),
          paymentMethod: 'cash',
          financial: {
            capturedAmount: toDecimal128('10000000'),
            refundedAmount: toDecimal128('6000000'),
            refundReserved: toDecimal128('5000000'), // 11M > 10M violates $expr!
          },
        }),
      (err: unknown) => typeof err === 'object' && err !== null && (err as { code?: number }).code === 121,
    );
  });

  // =========================================================================
  // 3. Purchasing & IMEI Goods Receipt (T05, T06, T07, T08)
  // =========================================================================
  test('T05, T06, T07, T08: PO maker-checker, partial receipt, over-receipt rejection & duplicate IMEI rollback', async () => {
    const admin = tokens.get('admin')!;
    const manager = tokens.get('manager')!;
    const warehouse = tokens.get('warehouse')!;

    const supplier = await Supplier.findOne({ code: 'SUP-APPLE-VN' }).lean();
    assert.ok(supplier);

    const invBefore = await Inventory.findOne({ sku: 'IP16PM-256-BLK', branchId: 'CN01' }).lean();
    const initialStock = invBefore?.stock ?? 0;

    // Manager creates draft PO for 5 units of IP16PM-256-BLK
    const poRes = await api<{ data: { _id: string; status: string } }>('/purchase-orders', {
      token: manager.token,
      body: {
        supplierId: String(supplier._id),
        lines: [{ sku: 'IP16PM-256-BLK', orderedQty: 5, expectedCost: '29000000' }],
      },
    });
    assert.equal(poRes.status, 201);
    assert.equal(poRes.body.data.status, 'draft');
    const poId = poRes.body.data._id;

    // T05 Maker-checker: creator (manager) cannot self-approve -> 403
    const selfApprove = await api<{ code: string }>(`/purchase-orders/${poId}/approve`, {
      token: manager.token,
      body: {},
    });
    assert.equal(selfApprove.status, 403);
    assert.equal(selfApprove.body.code, 'SELF_APPROVAL_FORBIDDEN');

    // Admin (distinct user) approves PO -> 200; stock MUST remain unchanged
    const approveRes = await api<{ data: { status: string } }>(`/purchase-orders/${poId}/approve`, {
      token: admin.token,
      body: {},
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.status, 'approved');
    const invAfterApprove = await Inventory.findOne({ sku: 'IP16PM-256-BLK', branchId: 'CN01' }).lean();
    assert.equal(invAfterApprove?.stock, initialStock);

    // T06: Partial receipt 2 of 5 units -> receivedQty = 2, stock +2
    const gr1 = await api<{ data: { _id: string; status: string } }>('/goods-receipts/post', {
      token: warehouse.token,
      headers: { 'Idempotency-Key': 'gr-partial-001' },
      body: {
        purchaseOrderId: poId,
        locationId: 'LOC_STORAGE',
        lines: [
          {
            sku: 'IP16PM-256-BLK',
            quantity: 2,
            unitCost: '29000000',
            imeis: ['350880000000101', '350880000000102'],
          },
        ],
      },
    });
    assert.equal(gr1.status, 201);
    const invAfterGr1 = await Inventory.findOne({ sku: 'IP16PM-256-BLK', branchId: 'CN01' }).lean();
    assert.equal(invAfterGr1?.stock, initialStock + 2);

    const poList = await api<{ data: Array<{ _id: string; status: string; lines: Array<{ receivedQty: number }> }> }>(
      '/purchase-orders',
      { token: warehouse.token },
    );
    const poUpdated = poList.body.data.find((p) => p._id === poId);
    assert.equal(poUpdated?.status, 'partially_received');
    assert.equal(poUpdated?.lines[0].receivedQty, 2);

    // T06 Over-receipt (4 more > remaining 3) -> rejected 422
    const overReceipt = await api<{ code: string }>('/goods-receipts/post', {
      token: warehouse.token,
      body: {
        purchaseOrderId: poId,
        lines: [
          {
            sku: 'IP16PM-256-BLK',
            quantity: 4,
            imeis: ['350880000000103', '350880000000104', '350880000000105', '350880000000106'],
          },
        ],
      },
    });
    assert.equal(overReceipt.status, 422);
    assert.equal(overReceipt.body.code, 'OVER_RECEIPT_EXCEEDED');

    // T07 Duplicate IMEI inside same batch -> rejected 422, nothing inserted
    const dupBatch = await api<{ code: string }>('/goods-receipts/post', {
      token: warehouse.token,
      body: {
        purchaseOrderId: poId,
        lines: [
          {
            sku: 'IP16PM-256-BLK',
            quantity: 2,
            imeis: ['350880000000201', '350880000000201'],
          },
        ],
      },
    });
    assert.equal(dupBatch.status, 422);
    assert.equal(dupBatch.body.code, 'DUPLICATE_IDENTIFIER_IN_BATCH');
    assert.equal(await Device.countDocuments({ imei: '350880000000201' }), 0);

    // T08 Duplicate IMEI already in DB (1 fresh + 1 existing '350160000000001') -> 409 & FULL transaction rollback!
    const dupExisting = await api<{ code: string }>('/goods-receipts/post', {
      token: warehouse.token,
      body: {
        purchaseOrderId: poId,
        lines: [
          {
            sku: 'IP16PM-256-BLK',
            quantity: 2,
            imeis: ['350880000000301', '350160000000001'],
          },
        ],
      },
    });
    assert.equal(dupExisting.status, 409);
    assert.equal(dupExisting.body.code, 'DUPLICATE_IMEI');

    // Verify full rollback: fresh IMEI '350880000000301' was NOT persisted and stock stayed at initialStock + 2
    assert.equal(await Device.countDocuments({ imei: '350880000000301' }), 0);
    const invAfterRollback = await Inventory.findOne({ sku: 'IP16PM-256-BLK', branchId: 'CN01' }).lean();
    assert.equal(invAfterRollback?.stock, initialStock + 2);
  });

  // =========================================================================
  // 4. Orders, Pricing, Idempotency, Promo Quota & Concurrency 2/1 + 101/100
  //    (T09, T10, T11, T12, T13, T14, T15, N04)
  // =========================================================================
  test('T11, T12, T13, T14, T15: Authoritative pricing, idempotency replay/conflict, price snapshot isolation & promo quota race', async () => {
    const admin = tokens.get('admin')!;
    const customer = tokens.get('customer')!;

    const shippingAddress = {
      recipient: 'Đỗ Anh Tuấn',
      phone: '0909123456',
      address: '45 Lê Lợi, Q.1, TP.HCM',
    };

    // T11 & T12: Client tampered price ignored + Idempotency-Key replay returns exact same order
    const tamperedPayload = {
      channel: 'online',
      paymentMethod: 'transfer',
      shippingAddress,
      items: [
        {
          sku: 'XM15U-512-WHT',
          quantity: 1,
          unitPrice: '100',
          price: '100',
          finalPrice: '100',
          discount: '30000000',
        },
      ],
    };

    const ord1 = await api<{ data: { _id: string; code: string; total: string; items: Array<{ unitPrice: string }> } }>(
      '/orders',
      {
        token: customer.token,
        headers: { 'Idempotency-Key': 'idem-t11-t12-001' },
        body: tamperedPayload,
      },
    );
    assert.equal(ord1.status, 201);
    assert.equal(ord1.body.data.total, '31990000');
    assert.equal(ord1.body.data.items[0].unitPrice, '31990000');

    // Replay same Idempotency-Key with identical payload -> exact same order, no duplicate reservation
    const invAfterOrd1 = await Inventory.findOne({ sku: 'XM15U-512-WHT', branchId: 'CN01' }).lean();
    const ord1Replay = await api<{ data: { _id: string; code: string } }>('/orders', {
      token: customer.token,
      headers: { 'Idempotency-Key': 'idem-t11-t12-001' },
      body: tamperedPayload,
    });
    assert.equal(ord1Replay.status, 201);
    assert.equal(ord1Replay.body.data._id, ord1.body.data._id);
    assert.equal(ord1Replay.body.data.code, ord1.body.data.code);
    const invAfterReplay = await Inventory.findOne({ sku: 'XM15U-512-WHT', branchId: 'CN01' }).lean();
    assert.equal(invAfterReplay?.stock, invAfterOrd1?.stock);
    assert.equal(invAfterReplay?.reserved, invAfterOrd1?.reserved);

    // T13: Same Idempotency-Key with modified payload -> 409 IDEMPOTENCY_CONFLICT
    const idemConflict = await api<{ code: string }>('/orders', {
      token: customer.token,
      headers: { 'Idempotency-Key': 'idem-t11-t12-001' },
      body: {
        ...tamperedPayload,
        items: [{ sku: 'ANK-GAN65-BLK', quantity: 2 }],
      },
    });
    assert.equal(idemConflict.status, 409);
    assert.equal(idemConflict.body.code, 'IDEMPOTENCY_CONFLICT');

    // T14: Updating product catalog price MUST NOT alter existing order snapshot
    const xmProd = await Product.findOne({ slug: 'xiaomi-15-ultra' }).lean();
    assert.ok(xmProd);
    const updatedVariants = xmProd.variants.map((v) => ({
      sku: v.sku,
      name: v.name,
      color: v.color,
      price: v.sku === 'XM15U-512-WHT' ? '33990000' : fromDecimal128(v.price),
      warrantyMonths: v.warrantyMonths,
      active: v.active,
    }));
    const patchProd = await api(`/products/${String(xmProd._id)}`, {
      method: 'PATCH',
      token: admin.token,
      body: { variants: updatedVariants },
    });
    assert.equal(patchProd.status, 200);

    const oldOrderAfterPriceChange = await api<{ data: { total: string; items: Array<{ unitPrice: string }> } }>(
      `/orders/${ord1.body.data._id}`,
      { token: customer.token },
    );
    assert.equal(oldOrderAfterPriceChange.status, 200);
    assert.equal(oldOrderAfterPriceChange.body.data.total, '31990000');
    assert.equal(oldOrderAfterPriceChange.body.data.items[0].unitPrice, '31990000');

    // T15: Promo quota = 1 with 2 concurrent orders -> at most 1 succeeds
    const promoRes = await api<{ data: { _id: string; code: string } }>('/promotions', {
      token: admin.token,
      body: {
        code: 'FLASHONE',
        name: 'Flash Sale 1 lượt',
        type: 'fixed',
        value: '200000',
        minOrderTotal: '500000',
        startAt: new Date(Date.now() - 3600_000).toISOString(),
        endAt: new Date(Date.now() + 86400_000).toISOString(),
        quota: 1,
      },
    });
    assert.equal(promoRes.status, 201);

    const [pRace1, pRace2] = await Promise.all([
      api('/orders', {
        token: customer.token,
        headers: { 'Idempotency-Key': 'promo-race-1' },
        body: {
          channel: 'online',
          paymentMethod: 'transfer',
          shippingAddress,
          promotionCode: 'FLASHONE',
          items: [{ sku: 'ANK-GAN65-BLK', quantity: 1 }],
        },
      }),
      api('/orders', {
        token: customer.token,
        headers: { 'Idempotency-Key': 'promo-race-2' },
        body: {
          channel: 'online',
          paymentMethod: 'transfer',
          shippingAddress,
          promotionCode: 'FLASHONE',
          items: [{ sku: 'ANK-GAN65-BLK', quantity: 1 }],
        },
      }),
    ]);

    const promoStatuses = [pRace1.status, pRace2.status].sort((a, b) => a - b);
    assert.deepEqual(promoStatuses, [201, 409], `Promo race statuses: ${JSON.stringify([pRace1.body, pRace2.body])}`);

    const promoInDb = await Promotion.findOne({ code: 'FLASHONE' }).lean();
    assert.ok(promoInDb);
    assert.equal(promoInDb.reservedCount + promoInDb.usedCount, 1);
    assert.ok(promoInDb.reservedCount + promoInDb.usedCount <= promoInDb.quota);
  });

  test('T09 Concurrency 2/1: 2 concurrent orders for 1 last serialized device -> exactly 1 wins, 1 gets 409, zero negative stock', async () => {
    const admin = tokens.get('admin')!;
    const customer = tokens.get('customer')!;
    const phoneCat = await Category.findOne({ code: 'CAT_PHONE' }).lean();
    assert.ok(phoneCat);

    const prod = await Product.create({
      name: 'Concurrency Last Unit Phone',
      slug: 'concurrency-last-unit-phone',
      categoryId: phoneCat._id,
      brand: 'AxistTest',
      trackingMode: 'serialized',
      specifications: { chip: 'A18', ram: 8, screen: 6.1 },
      variants: [{ sku: 'RACE2-LAST-1', color: 'Black', price: toDecimal128('15000000'), warrantyMonths: 12, active: true }],
      minPrice: toDecimal128('15000000'),
      active: true,
      schemaVersion: 1,
    });

    const lastDev = await Device.create({
      sku: 'RACE2-LAST-1',
      productId: prod._id,
      branchId: 'CN01',
      locationId: 'LOC_SALES',
      imei: '350900000000001',
      identifiers: ['imei:350900000000001'],
      status: 'available',
      ownership: 'store',
      condition: { grade: 'new', batteryHealth: 100 },
      currentCost: toDecimal128('12000000'),
    });

    await Inventory.create({
      sku: 'RACE2-LAST-1',
      productId: prod._id,
      trackingMode: 'serialized',
      branchId: 'CN01',
      stock: 1,
      reserved: 0,
      shipped: 0,
      quarantined: 0,
    });

    const shippingAddress = {
      recipient: 'Đỗ Anh Tuấn',
      phone: '0909123456',
      address: '45 Lê Lợi, Q.1, TP.HCM',
    };

    const [r1, r2] = await Promise.all([
      api<{ data?: { _id: string }; code?: string }>('/orders', {
        token: customer.token,
        headers: { 'Idempotency-Key': 'race-2-1-a' },
        body: {
          channel: 'online',
          paymentMethod: 'transfer',
          shippingAddress,
          items: [{ sku: 'RACE2-LAST-1', quantity: 1 }],
        },
      }),
      api<{ data?: { _id: string }; code?: string }>('/orders', {
        token: admin.token,
        headers: { 'Idempotency-Key': 'race-2-1-b' },
        body: {
          channel: 'online',
          paymentMethod: 'transfer',
          shippingAddress,
          items: [{ sku: 'RACE2-LAST-1', quantity: 1 }],
        },
      }),
    ]);

    const sortedStatuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(sortedStatuses, [201, 409], `Expected [201, 409], got ${JSON.stringify([r1, r2])}`);

    const winner = r1.status === 201 ? r1 : r2;
    const inv = await Inventory.findOne({ sku: 'RACE2-LAST-1', branchId: 'CN01' }).lean();
    assert.equal(inv?.stock, 0);
    assert.equal(inv?.reserved, 1);

    const devAfter = await Device.findById(lastDev._id).lean();
    assert.equal(devAfter?.status, 'reserved');
    assert.equal(String(devAfter?.reservedOrderId), winner.body.data?._id);
  });

  test('N04 Concurrency 101/100: 101 concurrent orders competing for 100 devices -> ZERO oversell, exact invariants', async (t) => {
    const sales = tokens.get('sales')!;
    const phoneCat = await Category.findOne({ code: 'CAT_PHONE' }).lean();
    assert.ok(phoneCat);

    const sku = 'RACE101-POOL';
    const prod = await Product.create({
      name: 'Concurrency Pool 100 Phone',
      slug: 'concurrency-pool-100-phone',
      categoryId: phoneCat._id,
      brand: 'AxistTest',
      trackingMode: 'serialized',
      specifications: { chip: 'A18', ram: 8, screen: 6.1 },
      variants: [{ sku, color: 'Titanium', price: toDecimal128('20000000'), warrantyMonths: 12, active: true }],
      minPrice: toDecimal128('20000000'),
      active: true,
      schemaVersion: 1,
    });

    const bulkDevices = Array.from({ length: 100 }, (_, i) => {
      const imei = `35091000000${String(i + 1).padStart(4, '0')}`;
      return {
        sku,
        productId: prod._id,
        branchId: 'CN01',
        locationId: 'LOC_SALES',
        imei,
        identifiers: [`imei:${imei}`],
        status: 'available' as const,
        ownership: 'store' as const,
        condition: { grade: 'new' as const, batteryHealth: 100 },
        currentCost: toDecimal128('16000000'),
      };
    });
    await Device.insertMany(bulkDevices);
    await Inventory.create({
      sku,
      productId: prod._id,
      trackingMode: 'serialized',
      branchId: 'CN01',
      stock: 100,
      reserved: 0,
      shipped: 0,
      quarantined: 0,
    });

    const shippingAddress = {
      recipient: 'Concurrency Buyer',
      phone: '0909123456',
      address: '128 Nguyễn Huệ, Q.1, TP.HCM',
    };

    // Fire 101 requests with bounded concurrency (25 in-flight simultaneously) so all contend heavily on the same Inventory + Device pool
    const totalRequests = 101;
    const concurrency = 25;
    let nextIdx = 0;
    const outcomes: Array<{ status: number; code?: string; orderId?: string }> = [];

    const workers = Array.from({ length: concurrency }, async () => {
      while (true) {
        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= totalRequests) break;

        const res = await api<{ data?: { _id: string }; code?: string }>('/orders', {
          token: sales.token,
          headers: { 'Idempotency-Key': `race-101-${idx}` },
          body: {
            channel: 'online',
            paymentMethod: 'transfer',
            shippingAddress,
            items: [{ sku, quantity: 1 }],
          },
        });
        outcomes.push({
          status: res.status,
          code: res.body.code,
          orderId: res.body.data?._id,
        });
      }
    });
    await Promise.all(workers);

    const succeeded = outcomes.filter((o) => o.status === 201).length;
    const outOfStock = outcomes.filter((o) => o.status === 409 && o.code === 'OUT_OF_STOCK').length;
    const conflict = outcomes.filter((o) => o.status === 409 && o.code !== 'OUT_OF_STOCK').length;
    const otherErrors = outcomes.filter((o) => o.status !== 201 && o.status !== 409);

    t.diagnostic(
      `N04 101/100 results: succeeded=${succeeded}, outOfStock=${outOfStock}, transientConflict=${conflict}, otherErrors=${otherErrors.length}`,
    );

    assert.equal(otherErrors.length, 0, `Unexpected non-201/409 responses: ${JSON.stringify(otherErrors)}`);
    assert.equal(succeeded + outOfStock + conflict, 101);
    assert.ok(succeeded <= 100, `OVERSELL DETECTED: succeeded=${succeeded} > 100`);
    assert.ok(succeeded >= 1, 'Expected at least 1 order to succeed');

    const inv = await Inventory.findOne({ sku, branchId: 'CN01' }).lean();
    assert.ok(inv);
    assert.equal(inv.stock + inv.reserved, 100);
    assert.ok(inv.stock >= 0);
    assert.equal(inv.reserved, succeeded);

    // Every reserved device must map to a unique order (1-to-1)
    const reservedDevices = await Device.find({ sku, status: 'reserved' }).lean();
    assert.equal(reservedDevices.length, succeeded);
    const uniqueOrderIds = new Set(reservedDevices.map((d) => String(d.reservedOrderId)));
    assert.equal(uniqueOrderIds.size, succeeded, 'Each reserved device must belong to exactly 1 unique order');
  });

  // =========================================================================
  // 5. Payments, HMAC Webhook, Refunds & Workers (T16, T17, T18, T19, T25, T32)
  // =========================================================================
  test('T16, T17, T18, T19, T25, T32: Cash capture+handover, HMAC webhook 3x idempotency, late webhook, expiry worker & concurrent refund ceiling', async () => {
    const admin = tokens.get('admin')!;
    const sales = tokens.get('sales')!;
    const cashier = tokens.get('cashier')!;
    const customer = tokens.get('customer')!;

    // 5A. Cash capture with open shift + handover -> sold, completed, reserved decremented ONCE
    const invBeforePos = await Inventory.findOne({ sku: 'IP16PM-512-DES', branchId: 'CN01' }).lean();
    assert.ok(invBeforePos && invBeforePos.stock >= 2);
    const shiftBefore = await ShiftClosing.findOne({ code: 'SHIFT-CN01-001' }).lean();
    assert.ok(shiftBefore);

    const posOrd = await api<{ data: { _id: string; total: string; items: Array<{ deviceIds: string[] }> } }>(
      '/orders',
      {
        token: sales.token,
        headers: { 'Idempotency-Key': 'pos-cash-001' },
        body: {
          channel: 'store',
          paymentMethod: 'cash',
          items: [{ sku: 'IP16PM-512-DES', quantity: 1 }],
        },
      },
    );
    assert.equal(posOrd.status, 201);
    const posOrderId = posOrd.body.data._id;
    const posDeviceId = posOrd.body.data.items[0].deviceIds[0];

    const invAfterReserve = await Inventory.findOne({ sku: 'IP16PM-512-DES', branchId: 'CN01' }).lean();
    assert.equal(invAfterReserve?.stock, invBeforePos.stock - 1);
    assert.equal(invAfterReserve?.reserved, invBeforePos.reserved + 1);

    const captureRes = await api<{ data: { orderStatus: string } }>('/payments/capture', {
      token: cashier.token,
      headers: { 'Idempotency-Key': 'cap-pos-001' },
      body: { orderId: posOrderId, method: 'cash' },
    });
    assert.equal(captureRes.status, 201);
    assert.equal(captureRes.body.data.orderStatus, 'paid');

    const handoverRes = await api<{ data: { status: string } }>(`/orders/${posOrderId}/handover`, {
      token: sales.token,
      headers: { 'Idempotency-Key': 'handover-pos-001' },
      body: {},
    });
    assert.equal(handoverRes.status, 200);
    assert.equal(handoverRes.body.data.status, 'completed');

    const posDevAfter = await Device.findById(posDeviceId).lean();
    assert.equal(posDevAfter?.status, 'sold');
    assert.equal(posDevAfter?.ownership, 'customer');

    // Stock was NOT double-decremented; reserved returned to prior level!
    const invAfterHandover = await Inventory.findOne({ sku: 'IP16PM-512-DES', branchId: 'CN01' }).lean();
    assert.equal(invAfterHandover?.stock, invBeforePos.stock - 1);
    assert.equal(invAfterHandover?.reserved, invBeforePos.reserved);

    // 5B. HMAC-SHA256 webhook: invalid sig -> 401; wrong amount -> 422; valid webhook 3x -> captured ONCE
    const shippingAddress = {
      recipient: 'Đỗ Anh Tuấn',
      phone: '0909123456',
      address: '45 Lê Lợi, Q.1, TP.HCM',
    };
    const whOrd = await api<{ data: { _id: string; code: string; total: string } }>('/orders', {
      token: customer.token,
      headers: { 'Idempotency-Key': 'wh-order-001' },
      body: {
        channel: 'online',
        paymentMethod: 'transfer',
        shippingAddress,
        items: [{ sku: 'ANK-GAN65-WHT', quantity: 1 }],
      },
    });
    assert.equal(whOrd.status, 201);

    // Invalid HMAC signature -> 401
    const badSigRes = await api<{ code: string }>('/payments/webhook', {
      skipCsrf: true,
      headers: { 'X-Webhook-Signature': 'sha256=' + '0'.repeat(64) },
      body: {
        eventId: 'evt-bad-sig-1',
        orderId: whOrd.body.data._id,
        amount: whOrd.body.data.total,
      },
    });
    assert.equal(badSigRes.status, 401);
    assert.equal(badSigRes.body.code, 'INVALID_WEBHOOK_SIGNATURE');

    // Valid signature + wrong amount -> 422 AMOUNT_MISMATCH
    const wrongAmtPayload = JSON.stringify({
      eventId: 'evt-wrong-amt-1',
      orderId: whOrd.body.data._id,
      amount: '500000',
    });
    const wrongAmtRes = await api<{ code: string }>('/payments/webhook', {
      skipCsrf: true,
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': signWebhookPayload(wrongAmtPayload),
      },
      body: wrongAmtPayload,
    });
    assert.equal(wrongAmtRes.status, 422);
    assert.equal(wrongAmtRes.body.code, 'AMOUNT_MISMATCH');

    // Valid signed webhook sent 3 times -> captured ONCE, 2nd & 3rd duplicate: true
    const validWhPayload = JSON.stringify({
      eventId: 'evt-valid-3x-1',
      orderId: whOrd.body.data._id,
      amount: whOrd.body.data.total,
      method: 'transfer',
    });
    const validSig = signWebhookPayload(validWhPayload);

    const wh1 = await api<{ status: string }>('/payments/webhook', {
      skipCsrf: true,
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': validSig },
      body: validWhPayload,
    });
    const wh2 = await api<{ duplicate: boolean }>('/payments/webhook', {
      skipCsrf: true,
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': validSig },
      body: validWhPayload,
    });
    const wh3 = await api<{ duplicate: boolean }>('/payments/webhook', {
      skipCsrf: true,
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': validSig },
      body: validWhPayload,
    });

    assert.equal(wh1.status, 200);
    assert.equal(wh1.body.status, 'captured');
    assert.equal(wh2.status, 200);
    assert.equal(wh2.body.duplicate, true);
    assert.equal(wh3.status, 200);
    assert.equal(wh3.body.duplicate, true);

    const whOrderAfter = await Order.findById(whOrd.body.data._id).lean();
    assert.equal(whOrderAfter?.status, 'paid');
    assert.equal(fromDecimal128(whOrderAfter?.financial.capturedAmount), whOrd.body.data.total);
    assert.equal(
      await Payment.countDocuments({ orderId: whOrderAfter?._id, kind: 'capture' }),
      1,
    );

    // 5C. T18 Late webhook after order cancelled -> stays cancelled, device stays available, Outbox reconciliation created
    const lateOrd = await api<{ data: { _id: string; total: string; items: Array<{ deviceIds: string[] }> } }>(
      '/orders',
      {
        token: customer.token,
        headers: { 'Idempotency-Key': 'late-wh-order-001' },
        body: {
          channel: 'online',
          paymentMethod: 'transfer',
          shippingAddress,
          items: [{ sku: 'IPADAIRM3-256-BLU', quantity: 1 }],
        },
      },
    );
    assert.equal(lateOrd.status, 201);
    const lateOrderId = lateOrd.body.data._id;
    const lateDeviceId = lateOrd.body.data.items[0].deviceIds[0];

    const cancelLate = await api(`/orders/${lateOrderId}/cancel`, {
      token: customer.token,
      body: { reason: 'Đổi ý trước khi thanh toán' },
    });
    assert.equal(cancelLate.status, 200);

    const lateWhPayload = JSON.stringify({
      eventId: 'evt-late-after-cancel-1',
      orderId: lateOrderId,
      amount: lateOrd.body.data.total,
      method: 'transfer',
    });
    const lateWhRes = await api<{ status: string; orderStatus: string }>('/payments/webhook', {
      skipCsrf: true,
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': signWebhookPayload(lateWhPayload),
      },
      body: lateWhPayload,
    });
    assert.equal(lateWhRes.status, 200);
    assert.equal(lateWhRes.body.status, 'late_payment_reconcile');
    assert.equal(lateWhRes.body.orderStatus, 'cancelled');

    const lateOrderInDb = await Order.findById(lateOrderId).lean();
    assert.equal(lateOrderInDb?.status, 'cancelled');
    const lateDevInDb = await Device.findById(lateDeviceId).lean();
    assert.equal(lateDevInDb?.status, 'available');

    const reconOutbox = await Outbox.findOne({
      topic: 'refund.reconcile_late_payment',
      'payload.orderId': lateOrderId,
    }).lean();
    assert.ok(reconOutbox, 'Expected Outbox reconciliation entry for late webhook');

    // 5D. T19 Reservation expiry worker -> expires overdue unpaid order ONCE, running twice does NOT double-release
    const invBeforeExpiry = await Inventory.findOne({ sku: 'IPADAIRM3-256-BLU', branchId: 'CN01' }).lean();
    assert.ok(invBeforeExpiry);
    const expOrd = await api<{ data: { _id: string; items: Array<{ deviceIds: string[] }> } }>('/orders', {
      token: customer.token,
      headers: { 'Idempotency-Key': 'expiry-worker-ord-001' },
      body: {
        channel: 'online',
        paymentMethod: 'transfer',
        shippingAddress,
        items: [{ sku: 'IPADAIRM3-256-BLU', quantity: 1 }],
      },
    });
    assert.equal(expOrd.status, 201);
    const expOrderId = expOrd.body.data._id;
    const expDeviceId = expOrd.body.data.items[0].deviceIds[0];

    // Backdate reservationExpiresAt to simulate overdue reservation
    const pastDate = new Date(Date.now() - 60_000);
    await Order.updateOne({ _id: expOrderId }, { $set: { reservationExpiresAt: pastDate } });

    const sweep1 = await runReservationExpirySweep(50);
    assert.ok(sweep1.expired >= 1);
    assert.equal((await Order.findById(expOrderId).lean())?.status, 'cancelled');
    assert.equal((await Device.findById(expDeviceId).lean())?.status, 'available');
    const invAfterSweep1 = await Inventory.findOne({ sku: 'IPADAIRM3-256-BLU', branchId: 'CN01' }).lean();
    assert.equal(invAfterSweep1?.stock, invBeforeExpiry.stock);
    assert.equal(invAfterSweep1?.reserved, invBeforeExpiry.reserved);

    // Run sweep a second time -> MUST NOT double-release
    const sweep2 = await runReservationExpirySweep(50);
    assert.equal(sweep2.expired, 0);
    const invAfterSweep2 = await Inventory.findOne({ sku: 'IPADAIRM3-256-BLU', branchId: 'CN01' }).lean();
    assert.equal(invAfterSweep2?.stock, invBeforeExpiry.stock);

    // 5E. T25 Concurrent refund ceiling: 2 concurrent 6,000,000đ refunds on a 10,000,000đ captured order -> at most 1 wins
    const accCat = await Category.findOne({ code: 'CAT_ACCESSORY' }).lean();
    assert.ok(accCat);
    const refundProd = await Product.create({
      name: 'Axist 10M Refund Test Bundle',
      slug: 'axist-10m-refund-test-bundle',
      categoryId: accCat._id,
      brand: 'Axist',
      trackingMode: 'bulk',
      specifications: { wattage: 100, portType: 'USB-C PD' },
      variants: [{ sku: 'REFUND-10M-BUNDLE', color: 'Black', price: toDecimal128('10000000'), warrantyMonths: 12, active: true }],
      minPrice: toDecimal128('10000000'),
      active: true,
      schemaVersion: 1,
    });
    await Inventory.create({
      sku: 'REFUND-10M-BUNDLE',
      productId: refundProd._id,
      trackingMode: 'bulk',
      branchId: 'CN01',
      stock: 5,
      reserved: 0,
      shipped: 0,
      quarantined: 0,
    });

    const refOrd = await api<{ data: { _id: string } }>('/orders', {
      token: sales.token,
      body: {
        channel: 'store',
        paymentMethod: 'cash',
        items: [{ sku: 'REFUND-10M-BUNDLE', quantity: 1 }],
      },
    });
    assert.equal(refOrd.status, 201);
    const refOrderId = refOrd.body.data._id;

    const cap10m = await api('/payments/capture', {
      token: cashier.token,
      body: { orderId: refOrderId, method: 'cash', amount: '10000000' },
    });
    assert.equal(cap10m.status, 201);

    const [rfdA, rfdB] = await Promise.all([
      api<{ data?: { _id: string }; code?: string }>('/refunds', {
        token: cashier.token,
        headers: { 'Idempotency-Key': 'rfd-race-a' },
        body: { orderId: refOrderId, amount: '6000000', method: 'cash', reason: 'Hoàn lần 1' },
      }),
      api<{ data?: { _id: string }; code?: string }>('/refunds', {
        token: admin.token,
        headers: { 'Idempotency-Key': 'rfd-race-b' },
        body: { orderId: refOrderId, amount: '6000000', method: 'cash', reason: 'Hoàn lần 2' },
      }),
    ]);

    const rfdStatuses = [rfdA.status, rfdB.status].sort((a, b) => a - b);
    assert.deepEqual(rfdStatuses, [202, 409], `Expected [202, 409], got ${JSON.stringify([rfdA, rfdB])}`);
    const loser = rfdA.status === 409 ? rfdA : rfdB;
    assert.ok(
      loser.body.code === 'REFUND_LIMIT_EXCEEDED' || loser.body.code === 'CONCURRENT_CONFLICT',
      `Unexpected loser code: ${loser.body.code}`,
    );

    const refOrderAfterRace = await Order.findById(refOrderId).lean();
    assert.equal(fromDecimal128(refOrderAfterRace?.financial.capturedAmount), '10000000');
    assert.equal(fromDecimal128(refOrderAfterRace?.financial.refundReserved), '6000000');
    assert.equal(fromDecimal128(refOrderAfterRace?.financial.refundedAmount), '0');

    // Confirm the winning refund -> refundedAmount = 6M, refundReserved = 0
    const winnerRfd = rfdA.status === 202 ? rfdA : rfdB;
    const confirmRfd = await api(`/refunds/${winnerRfd.body.data!._id}/confirm`, {
      token: cashier.token,
      body: { outcome: 'succeeded' },
    });
    assert.equal(confirmRfd.status, 200);
    const refOrderAfterConfirm = await Order.findById(refOrderId).lean();
    assert.equal(fromDecimal128(refOrderAfterConfirm?.financial.refundedAmount), '6000000');
    assert.equal(fromDecimal128(refOrderAfterConfirm?.financial.refundReserved), '0');

    // T32: Outbox batch worker processes pending outbox events
    const outboxRes = await runOutboxBatch(50);
    assert.ok(outboxRes.sent >= 1);
  });

  // =========================================================================
  // 6. Shipments & COD (T20, T21, T22, T23)
  // =========================================================================
  test('T20, T21, T22, T23: Wrong IMEI rejected, shipped order cannot cancel, COD delivered_pending_settlement & failed delivery', async () => {
    const customer = tokens.get('customer')!;
    const warehouse = tokens.get('warehouse')!;
    const cashier = tokens.get('cashier')!;

    const shippingAddress = {
      recipient: 'Đỗ Anh Tuấn',
      phone: '0909123456',
      address: '45 Lê Lợi, Q.1, TP.HCM',
    };

    // Order A (COD delivered flow)
    const codOrd = await api<{ data: { _id: string; total: string; items: Array<{ deviceIds: string[]; imeis: string[] }> } }>(
      '/orders',
      {
        token: customer.token,
        headers: { 'Idempotency-Key': 'cod-order-t20-t21' },
        body: {
          channel: 'online',
          paymentMethod: 'cod',
          shippingAddress,
          items: [{ sku: 'IP16PM-256-BLK', quantity: 1 }],
        },
      },
    );
    assert.equal(codOrd.status, 201);
    const codOrderId = codOrd.body.data._id;
    const codImei = codOrd.body.data.items[0].imeis[0];
    const codDeviceId = codOrd.body.data.items[0].deviceIds[0];

    // T20: Wrong IMEI scanned -> 422 IMEI_MISMATCH
    const wrongImeiShip = await api<{ code: string }>('/shipments', {
      token: warehouse.token,
      body: {
        orderId: codOrderId,
        carrier: 'GHN',
        trackingCode: 'GHN-WRONG-001',
        imeis: ['350160000000001'],
      },
    });
    assert.equal(wrongImeiShip.status, 422);
    assert.equal(wrongImeiShip.body.code, 'IMEI_MISMATCH');

    // Valid shipment -> shipped
    const validShip = await api<{ data: { _id: string; trackingCode: string } }>('/shipments', {
      token: warehouse.token,
      body: {
        orderId: codOrderId,
        carrier: 'GHN',
        trackingCode: 'GHN-COD-OK-001',
        imeis: [codImei],
      },
    });
    assert.equal(validShip.status, 201);
    const shipId = validShip.body.data._id;

    // T23: Cancel shipped order -> 409 ORDER_CANNOT_BE_CANCELLED
    const cancelShipped = await api<{ code: string }>(`/orders/${codOrderId}/cancel`, {
      token: customer.token,
      body: { reason: 'Hủy sau khi đã gửi hàng' },
    });
    assert.equal(cancelShipped.status, 409);
    assert.equal(cancelShipped.body.code, 'ORDER_CANNOT_BE_CANCELLED');

    // T21: COD delivered -> device sold, order delivered_pending_settlement (NOT completed, capturedAmount === '0')
    const delivEvt = await api<{ orderStatus: string }>('/shipping/events', {
      skipCsrf: true,
      headers: { 'X-Shipping-Secret': process.env.SHIPPING_WEBHOOK_SECRET! },
      body: {
        eventId: 'shp-evt-delivered-001',
        carrier: 'GHN',
        trackingCode: 'GHN-COD-OK-001',
        status: 'delivered',
      },
    });
    assert.equal(delivEvt.status, 200);
    assert.equal(delivEvt.body.orderStatus, 'delivered_pending_settlement');

    const codOrderAfterDeliv = await Order.findById(codOrderId).lean();
    assert.equal(codOrderAfterDeliv?.status, 'delivered_pending_settlement');
    assert.equal(fromDecimal128(codOrderAfterDeliv?.financial.capturedAmount), '0');
    assert.equal((await Device.findById(codDeviceId).lean())?.status, 'sold');

    // Settle COD -> completed + capturedAmount === order.total
    const settleRes = await api<{ orderStatus: string }>(`/shipments/${shipId}/settle-cod`, {
      token: cashier.token,
      body: { evidenceRef: 'GHN-COD-RECON-001' },
    });
    assert.equal(settleRes.status, 200);
    assert.equal(settleRes.body.orderStatus, 'completed');
    const codOrderAfterSettle = await Order.findById(codOrderId).lean();
    assert.equal(fromDecimal128(codOrderAfterSettle?.financial.capturedAmount), codOrd.body.data.total);

    // T22: Failed delivery event -> returning WITHOUT increasing inventory.stock!
    const failOrd = await api<{ data: { _id: string; items: Array<{ imeis: string[] }> } }>('/orders', {
      token: customer.token,
      headers: { 'Idempotency-Key': 'cod-order-t22-fail' },
      body: {
        channel: 'online',
        paymentMethod: 'cod',
        shippingAddress,
        items: [{ sku: 'IP16PM-256-BLK', quantity: 1 }],
      },
    });
    assert.equal(failOrd.status, 201);
    const failShip = await api('/shipments', {
      token: warehouse.token,
      body: {
        orderId: failOrd.body.data._id,
        carrier: 'GHTK',
        trackingCode: 'GHTK-FAIL-001',
        imeis: failOrd.body.data.items[0].imeis,
      },
    });
    assert.equal(failShip.status, 201);

    const invBeforeFail = await Inventory.findOne({ sku: 'IP16PM-256-BLK', branchId: 'CN01' }).lean();
    const failEvt = await api<{ orderStatus: string }>('/shipping/events', {
      skipCsrf: true,
      headers: { 'X-Shipping-Secret': process.env.SHIPPING_WEBHOOK_SECRET! },
      body: {
        eventId: 'shp-evt-failed-001',
        carrier: 'GHTK',
        trackingCode: 'GHTK-FAIL-001',
        status: 'failed',
      },
    });
    assert.equal(failEvt.status, 200);
    assert.equal(failEvt.body.orderStatus, 'returning');

    const invAfterFail = await Inventory.findOne({ sku: 'IP16PM-256-BLK', branchId: 'CN01' }).lean();
    assert.equal(invAfterFail?.stock, invBeforeFail?.stock, 'Failed delivery MUST NOT increase inventory.stock');
  });

  // =========================================================================
  // 7. Returns (T24, T27)
  // =========================================================================
  test('T24, T27: Return moves device to quarantined (NOT available) & partial unique index blocks 2nd open return', async () => {
    const sales = tokens.get('sales')!;
    const completedOrder = await Order.findOne({ code: 'ORD-2026-0001' }).lean();
    assert.ok(completedOrder);
    const soldDeviceId = String(completedOrder.items[0].deviceIds[0]);
    const invBefore = await Inventory.findOne({ sku: 'IP16PM-256-NAT', branchId: 'CN01' }).lean();
    assert.ok(invBefore);

    // T27: Create return on completed order -> device quarantined, stock UNCHANGED, quarantined +1
    const ret1 = await api<{ data: { _id: string; status: string } }>('/returns', {
      token: sales.token,
      body: {
        orderId: String(completedOrder._id),
        deviceId: soldDeviceId,
        reason: 'Lỗi màn hình trong 15 ngày',
        type: 'refund',
      },
    });
    assert.equal(ret1.status, 201);
    assert.equal(ret1.body.data.status, 'requested');

    const devAfter = await Device.findById(soldDeviceId).lean();
    assert.equal(devAfter?.status, 'quarantined');
    assert.equal(devAfter?.ownership, 'store');

    const invAfter = await Inventory.findOne({ sku: 'IP16PM-256-NAT', branchId: 'CN01' }).lean();
    assert.equal(invAfter?.stock, invBefore.stock);
    assert.equal(invAfter?.quarantined, invBefore.quarantined + 1);

    // T24: Second open return on same device -> blocked by partial unique index (409 DUPLICATE_OPEN_RETURN)
    const ret2 = await api<{ code: string }>('/returns', {
      token: sales.token,
      body: {
        orderId: String(completedOrder._id),
        deviceId: soldDeviceId,
        reason: 'Yêu cầu trả trùng lần 2',
        type: 'refund',
      },
    });
    assert.equal(ret2.status, 409);
    assert.equal(ret2.body.code, 'DUPLICATE_OPEN_RETURN');
    assert.equal(await ReturnRecord.countDocuments({ deviceId: soldDeviceId }), 1);
  });

  // =========================================================================
  // 8. Warranty (T28, N05)
  // =========================================================================
  test('T28, N05: Warranty uses order snapshot calendar months (ignores later catalog edits) & customer device does NOT increase stock', async () => {
    const admin = tokens.get('admin')!;
    const sales = tokens.get('sales')!;
    const cashier = tokens.get('cashier')!;
    const tech = tokens.get('technician')!;

    // Sell 1 S25U-512-GRY (currently warrantyMonths: 12)
    const ord = await api<{ data: { _id: string; items: Array<{ deviceIds: string[]; imeis: string[] }> } }>(
      '/orders',
      {
        token: sales.token,
        body: {
          channel: 'store',
          paymentMethod: 'cash',
          customerName: 'Khách Bảo Hành',
          customerPhone: '0909888777',
          items: [{ sku: 'S25U-512-GRY', quantity: 1 }],
        },
      },
    );
    assert.equal(ord.status, 201);
    const orderId = ord.body.data._id;
    const devId = ord.body.data.items[0].deviceIds[0];
    const imei = ord.body.data.items[0].imeis[0];

    assert.equal(
      (await api('/payments/capture', { token: cashier.token, body: { orderId, method: 'cash' } })).status,
      201,
    );
    assert.equal(
      (await api(`/orders/${orderId}/handover`, { token: sales.token, body: {} })).status,
      200,
    );

    // Admin updates catalog warrantyMonths for S25U-512-GRY from 12 -> 36 months AFTER sale!
    const s25Prod = await Product.findOne({ slug: 'samsung-galaxy-s25-ultra' }).lean();
    assert.ok(s25Prod);
    const updatedVars = s25Prod.variants.map((v) => ({
      sku: v.sku,
      name: v.name,
      color: v.color,
      price: fromDecimal128(v.price),
      warrantyMonths: v.sku === 'S25U-512-GRY' ? 36 : v.warrantyMonths,
      active: v.active,
    }));
    assert.equal(
      (
        await api(`/products/${String(s25Prod._id)}`, {
          method: 'PATCH',
          token: admin.token,
          body: { variants: updatedVars },
        })
      ).status,
      200,
    );

    const invBeforeWrt = await Inventory.findOne({ sku: 'S25U-512-GRY', branchId: 'CN01' }).lean();
    const orderInDb = await Order.findById(orderId).lean();
    assert.ok(orderInDb?.fulfilledAt);

    // Technician receives warranty ticket -> MUST calculate expiry using 12 months snapshot, NOT 36 months!
    const wrtRes = await api<{ data: { _id: string; inWarranty: boolean; warrantyExpiresAt: string; custodyStatus: string } }>(
      '/warranties',
      {
        token: tech.token,
        body: {
          imei,
          issueDescription: 'Cổng sạc USB-C tiếp xúc chập chờn',
          accessories: ['Cáp USB-C'],
        },
      },
    );
    assert.equal(wrtRes.status, 201);
    assert.equal(wrtRes.body.data.inWarranty, true);
    assert.equal(wrtRes.body.data.custodyStatus, 'store_custody');

    // Verify expiry is ~12 months after fulfilledAt (strictly < 15 months, NOT 36 months!)
    const diffDays =
      (new Date(wrtRes.body.data.warrantyExpiresAt).getTime() - orderInDb.fulfilledAt.getTime()) /
      86400_000;
    assert.ok(diffDays >= 364 && diffDays <= 367, `Expected ~12 calendar months (~365 days), got ${diffDays} days`);

    // Customer device in custody MUST NOT increase inventory.stock or change device ownership!
    const invAfterWrt = await Inventory.findOne({ sku: 'S25U-512-GRY', branchId: 'CN01' }).lean();
    assert.equal(invAfterWrt?.stock, invBeforeWrt?.stock);
    const devAfterWrt = await Device.findById(devId).lean();
    assert.equal(devAfterWrt?.status, 'sold');
    assert.equal(devAfterWrt?.ownership, 'customer');
  });

  // =========================================================================
  // 9. Trade-In Lifecycle (N06, N07, N08)
  // =========================================================================
  test('N06, N07, N08: store_sold trade-in maker-checker, idempotent purchase reusing Device _id & resale-approve keeping original order untouched', async () => {
    const admin = tokens.get('admin')!;
    const manager = tokens.get('manager')!;
    const sales = tokens.get('sales')!;
    const cashier = tokens.get('cashier')!;

    // Complete a fresh sale of S25U-256-BLK to get a clean store_sold device
    const saleOrd = await api<{ data: { _id: string; items: Array<{ deviceIds: string[]; imeis: string[] }> } }>(
      '/orders',
      {
        token: sales.token,
        body: {
          channel: 'store',
          paymentMethod: 'cash',
          customerName: 'Khách Thu Cũ',
          customerPhone: '0911223344',
          items: [{ sku: 'S25U-256-BLK', quantity: 1 }],
        },
      },
    );
    assert.equal(saleOrd.status, 201);
    const origOrderId = saleOrd.body.data._id;
    const origDeviceId = saleOrd.body.data.items[0].deviceIds[0];
    const origImei = saleOrd.body.data.items[0].imeis[0];

    assert.equal(
      (await api('/payments/capture', { token: cashier.token, body: { orderId: origOrderId, method: 'cash' } })).status,
      201,
    );
    assert.equal(
      (await api(`/orders/${origOrderId}/handover`, { token: sales.token, body: {} })).status,
      200,
    );

    const origOrderSnapshotBefore = await Order.findById(origOrderId).lean();
    assert.ok(origOrderSnapshotBefore);

    // N06: Admin inspects store_sold device
    const tiCreate = await api<{ data: { _id: string; status: string } }>('/trade-ins', {
      token: admin.token,
      body: {
        origin: 'store_sold',
        imei: origImei,
        sku: 'S25U-256-BLK',
        customerName: 'Khách Thu Cũ',
        customerPhone: '0911223344',
        proposedPrice: '22000000',
        inspection: {
          batteryHealth: 96,
          screen: 'Đẹp không trầy',
          body: 'Như mới 99%',
          faceId: true,
          functionalityOk: true,
          replacedParts: [],
        },
      },
    });
    assert.equal(tiCreate.status, 201);
    const tradeInId = tiCreate.body.data._id;

    // Maker-checker: Inspector (admin) CANNOT self-approve -> 403
    const selfApproveTi = await api<{ code: string }>(`/trade-ins/${tradeInId}/approve`, {
      token: admin.token,
      body: { approvedPrice: '22000000' },
    });
    assert.equal(selfApproveTi.status, 403);
    assert.equal(selfApproveTi.body.code, 'MAKER_CHECKER_VIOLATION');

    // Manager approves -> 200
    const approveTi = await api<{ data: { status: string } }>(`/trade-ins/${tradeInId}/approve`, {
      token: manager.token,
      body: { approvedPrice: '22500000' },
    });
    assert.equal(approveTi.status, 200);
    assert.equal(approveTi.body.data.status, 'approved');

    const invBeforePurchase = await Inventory.findOne({ sku: 'S25U-256-BLK', branchId: 'CN01' }).lean();
    assert.ok(invBeforePurchase);

    // N07: Idempotent purchase called TWICE -> quarantined +1 ONCE, reuses exact Device _id!
    const purch1 = await api<{ data: { status: string; deviceId: string } }>(
      `/trade-ins/${tradeInId}/purchase`,
      {
        token: cashier.token,
        headers: { 'Idempotency-Key': 'idem-tradein-purchase-001' },
        body: {},
      },
    );
    assert.equal(purch1.status, 200);
    assert.equal(purch1.body.data.status, 'purchased');
    assert.equal(purch1.body.data.deviceId, origDeviceId);

    const purch2 = await api<{ data: { status: string; deviceId: string } }>(
      `/trade-ins/${tradeInId}/purchase`,
      {
        token: cashier.token,
        headers: { 'Idempotency-Key': 'idem-tradein-purchase-001' },
        body: {},
      },
    );
    assert.equal(purch2.status, 200);
    assert.equal(purch2.headers.get('x-idempotent-replayed'), 'true');
    assert.equal(purch2.body.data.deviceId, origDeviceId);

    const invAfterPurchase = await Inventory.findOne({ sku: 'S25U-256-BLK', branchId: 'CN01' }).lean();
    assert.equal(invAfterPurchase?.quarantined, invBeforePurchase.quarantined + 1);
    assert.equal(invAfterPurchase?.stock, invBeforePurchase.stock);

    const reusedDev = await Device.findById(origDeviceId).lean();
    assert.equal(reusedDev?.status, 'quarantined');
    assert.equal(reusedDev?.ownership, 'store');

    // N08: Resale-approve -> quarantined -> available; original sale order snapshot UNTOUCHED!
    const resale = await api<{ data: { status: string } }>(`/trade-ins/${tradeInId}/resale-approve`, {
      token: manager.token,
      body: { resalePrice: '27990000', locationId: 'LOC_SALES' },
    });
    assert.equal(resale.status, 200);
    assert.equal(resale.body.data.status, 'resale_ready');

    const devResale = await Device.findById(origDeviceId).lean();
    assert.equal(devResale?.status, 'available');
    const invAfterResale = await Inventory.findOne({ sku: 'S25U-256-BLK', branchId: 'CN01' }).lean();
    assert.equal(invAfterResale?.quarantined, invBeforePurchase.quarantined);
    assert.equal(invAfterResale?.stock, invBeforePurchase.stock + 1);

    const origOrderSnapshotAfter = await Order.findById(origOrderId).lean();
    assert.equal(fromDecimal128(origOrderSnapshotAfter?.total), fromDecimal128(origOrderSnapshotBefore.total));
    assert.equal(
      fromDecimal128(origOrderSnapshotAfter?.items[0].unitPrice),
      fromDecimal128(origOrderSnapshotBefore.items[0].unitPrice),
    );
    assert.equal(
      fromDecimal128(origOrderSnapshotAfter?.items[0].unitCosts[0]),
      fromDecimal128(origOrderSnapshotBefore.items[0].unitCosts[0]),
    );
  });

  // =========================================================================
  // 10. Stock Count & Shift Closing (T29, T30)
  // =========================================================================
  test('T29, T30: Stock count protects reserved devices + maker-checker; shift close discrepancy reason + maker-checker', async () => {
    const admin = tokens.get('admin')!;
    const manager = tokens.get('manager')!;
    const warehouse = tokens.get('warehouse')!;
    const cashier = tokens.get('cashier')!;

    // T29: Stock count at LOC_SALES flags reserved device '350160000000005' as requires_reconciliation
    const salesAvailDevs = await Device.find({
      branchId: 'CN01',
      locationId: 'LOC_SALES',
      status: 'available',
      imei: { $exists: true },
    }).lean();
    const scSales = await api<{
      data: { _id: string; differences: Array<{ imei?: string; expectedStatus: string; actualStatus: string }> };
    }>('/stock-counts', {
      token: warehouse.token,
      body: {
        branchId: 'CN01',
        locationId: 'LOC_SALES',
        scannedImeis: salesAvailDevs.map((d) => d.imei!),
      },
    });
    assert.equal(scSales.status, 201);
    const reservedFlag = scSales.body.data.differences.find((d) => d.imei === '350160000000005');
    assert.ok(reservedFlag, 'Reserved device must be explicitly flagged in stock count differences');
    assert.equal(reservedFlag.expectedStatus, 'reserved');
    assert.equal(reservedFlag.actualStatus, 'requires_reconciliation');

    // Submit & verify posting an adjustment on the reserved device is rejected 409 FORBIDDEN_STOCK_ADJUSTMENT
    assert.equal(
      (await api(`/stock-counts/${scSales.body.data._id}/submit`, { token: warehouse.token, body: {} })).status,
      200,
    );
    const illegalAdj = await api<{ code: string }>(`/stock-counts/${scSales.body.data._id}/post`, {
      token: manager.token,
      body: {
        adjustments: [{ imei: '350160000000005', targetStatus: 'written_off', reason: 'Illegal attempt' }],
      },
    });
    assert.equal(illegalAdj.status, 409);
    assert.equal(illegalAdj.body.code, 'FORBIDDEN_STOCK_ADJUSTMENT');

    // T30 Stock Count maker-checker: Admin creates & submits count omitting 1 available device at LOC_STORAGE -> cannot self-post (403) -> Manager posts (200)
    const storageAvail = await Device.find({
      branchId: 'CN01',
      locationId: 'LOC_STORAGE',
      status: 'available',
      imei: { $exists: true },
    }).lean();
    assert.ok(storageAvail.length >= 2);
    const missingDev = storageAvail[0];
    const scannedStorage = storageAvail.slice(1).map((d) => d.imei!);
    const invBeforeSc = await Inventory.findOne({ sku: missingDev.sku, branchId: 'CN01' }).lean();
    assert.ok(invBeforeSc);

    const scStorage = await api<{ data: { _id: string } }>('/stock-counts', {
      token: admin.token,
      body: {
        branchId: 'CN01',
        locationId: 'LOC_STORAGE',
        scannedImeis: scannedStorage,
      },
    });
    assert.equal(scStorage.status, 201);
    const scId = scStorage.body.data._id;
    assert.equal(
      (await api(`/stock-counts/${scId}/submit`, { token: admin.token, body: {} })).status,
      200,
    );

    // Creator (admin) tries to self-post -> 403 MAKER_CHECKER_VIOLATION
    const selfPostSc = await api<{ code: string }>(`/stock-counts/${scId}/post`, {
      token: admin.token,
      body: {},
    });
    assert.equal(selfPostSc.status, 403);
    assert.equal(selfPostSc.body.code, 'MAKER_CHECKER_VIOLATION');

    // Manager posts valid missing adjustment -> 200, missing device written_off, stock -1
    const postSc = await api<{ data: { status: string } }>(`/stock-counts/${scId}/post`, {
      token: manager.token,
      body: {},
    });
    assert.equal(postSc.status, 200);
    assert.equal(postSc.body.data.status, 'posted');
    assert.equal((await Device.findById(missingDev._id).lean())?.status, 'written_off');
    const invAfterSc = await Inventory.findOne({ sku: missingDev.sku, branchId: 'CN01' }).lean();
    assert.equal(invAfterSc?.stock, invBeforeSc.stock - 1);

    // T30 Shift Closing: discrepancy requires reason; maker-checker approval
    const openShift = await ShiftClosing.findOne({ code: 'SHIFT-CN01-001' }).lean();
    assert.ok(openShift && openShift.status === 'open');
    const expectedCashBig =
      BigInt(fromDecimal128(openShift.openingCash)) +
      BigInt(fromDecimal128(openShift.cashCaptured)) -
      BigInt(fromDecimal128(openShift.cashRefunded));
    const shortActualCash = (expectedCashBig - 50000n).toString();

    // Closing with discrepancy WITHOUT reason -> 422 DISCREPANCY_REASON_REQUIRED
    const closeNoReason = await api<{ code: string }>(`/shifts/${String(openShift._id)}/close`, {
      token: cashier.token,
      body: { actualCash: shortActualCash },
    });
    assert.equal(closeNoReason.status, 422);
    assert.equal(closeNoReason.body.code, 'DISCREPANCY_REASON_REQUIRED');

    // Closing WITH reason -> 200
    const closeOk = await api<{ data: { status: string; expectedCash: string; discrepancy: string } }>(
      `/shifts/${String(openShift._id)}/close`,
      {
        token: cashier.token,
        body: { actualCash: shortActualCash, discrepancyReason: 'Thiếu 50.000đ tiền lẻ thối khách' },
      },
    );
    assert.equal(closeOk.status, 200);
    assert.equal(closeOk.body.data.status, 'closed');
    assert.equal(closeOk.body.data.expectedCash, expectedCashBig.toString());
    assert.equal(closeOk.body.data.discrepancy, '-50000');

    // Manager approves cashier's closed shift -> 200
    const approveShiftRes = await api<{ data: { status: string } }>(
      `/shifts/${String(openShift._id)}/approve`,
      {
        token: manager.token,
        body: {},
      },
    );
    assert.equal(approveShiftRes.status, 200);
    assert.equal(approveShiftRes.body.data.status, 'approved');

    // Maker-checker on shift: Admin opens & closes own shift, then tries to self-approve -> 403 SELF_APPROVAL_FORBIDDEN
    const adminShift = await api<{ data: { _id: string } }>('/shifts/open', {
      token: admin.token,
      body: { openingCash: '2000000' },
    });
    assert.equal(adminShift.status, 201);
    assert.equal(
      (
        await api(`/shifts/${adminShift.body.data._id}/close`, {
          token: admin.token,
          body: { actualCash: '2000000' },
        })
      ).status,
      200,
    );
    const selfApproveShift = await api<{ code: string }>(`/shifts/${adminShift.body.data._id}/approve`, {
      token: admin.token,
      body: {},
    });
    assert.equal(selfApproveShift.status, 403);
    assert.equal(selfApproveShift.body.code, 'SELF_APPROVAL_FORBIDDEN');
  });

  // =========================================================================
  // 11. Aggregation Reports & Vietnam Timezone (T33, T34, N09)
  // =========================================================================
  test('T33, T34, N09: Reports respect Asia/Ho_Chi_Minh [startUtc, endUtc), separate tradeInOutflow & hide cost without reports:cost', async () => {
    const manager = tokens.get('manager')!;
    const cashier = tokens.get('cashier')!;
    const prod = await Product.findOne({ slug: 'anker-gan-65w-charger' }).lean();
    assert.ok(prod);

    // Create a controlled completed order fulfilled inside 2026-11-18 VN (2026-11-17T17:00:00Z .. 2026-11-18T17:00:00Z)
    const vnDayOrder = await Order.create({
      code: 'ORD-TZ-TEST-18',
      channel: 'store',
      branchId: 'CN01',
      customerName: 'TZ Test Customer',
      status: 'completed',
      currency: 'VND',
      items: [
        {
          sku: 'ANK-GAN65-BLK',
          productId: prod._id,
          productName: prod.name,
          trackingMode: 'bulk',
          deviceIds: [],
          imeis: [],
          quantity: 2,
          unitPrice: toDecimal128('1190000'),
          discount: toDecimal128('0'),
          finalPrice: toDecimal128('2380000'),
          unitCosts: [toDecimal128('700000')],
          warrantyMonths: 18,
        },
      ],
      subtotal: toDecimal128('2380000'),
      discountTotal: toDecimal128('0'),
      deliveryFee: toDecimal128('0'),
      total: toDecimal128('2380000'),
      paymentMethod: 'cash',
      financial: {
        capturedAmount: toDecimal128('2380000'),
        refundedAmount: toDecimal128('380000'),
        refundReserved: toDecimal128('0'),
      },
      fulfilledAt: new Date('2026-11-17T17:00:05.000Z'), // 2026-11-18 00:00:05 +07:00
    });

    // Insert boundary payments:
    // - 2026-11-17T16:59:59Z = 2026-11-17 23:59:59 VN -> EXCLUDED from 2026-11-18!
    // - 2026-11-17T17:00:01Z = 2026-11-18 00:00:01 VN -> INCLUDED (capture 2,380,000)
    // - 2026-11-18T16:59:59Z = 2026-11-18 23:59:59 VN -> INCLUDED (refund 380,000)
    // - 2026-11-18T17:00:01Z = 2026-11-19 00:00:01 VN -> EXCLUDED from 2026-11-18!
    await Payment.insertMany([
      {
        orderId: vnDayOrder._id,
        kind: 'capture',
        status: 'succeeded',
        method: 'cash',
        amount: toDecimal128('9990000'),
        currency: 'VND',
        provider: 'tz_test',
        providerTransactionId: 'TZ-BEFORE-17',
        succeededAt: new Date('2026-11-17T16:59:59.000Z'),
      },
      {
        orderId: vnDayOrder._id,
        kind: 'capture',
        status: 'succeeded',
        method: 'cash',
        amount: toDecimal128('2380000'),
        currency: 'VND',
        provider: 'tz_test',
        providerTransactionId: 'TZ-IN-18-CAP',
        succeededAt: new Date('2026-11-17T17:00:01.000Z'),
      },
      {
        orderId: vnDayOrder._id,
        kind: 'refund',
        status: 'succeeded',
        method: 'cash',
        amount: toDecimal128('380000'),
        currency: 'VND',
        provider: 'tz_test',
        providerTransactionId: 'TZ-IN-18-RFD',
        succeededAt: new Date('2026-11-18T16:59:59.000Z'),
      },
      {
        orderId: vnDayOrder._id,
        kind: 'capture',
        status: 'succeeded',
        method: 'cash',
        amount: toDecimal128('8880000'),
        currency: 'VND',
        provider: 'tz_test',
        providerTransactionId: 'TZ-AFTER-19',
        succeededAt: new Date('2026-11-18T17:00:01.000Z'),
      },
    ]);

    // Insert a purchased Trade-In on 2026-11-18 VN -> MUST appear in tradeInOutflow, NOT salesRevenue or refundedCash!
    await TradeIn.create({
      code: 'TRD-TZ-20261118',
      branchId: 'CN01',
      customerName: 'Khách Thu Cũ TZ',
      customerPhone: '0909000111',
      origin: 'external',
      sku: 'IP15P-256-NAT-USED',
      imei: '350777777777718',
      inspection: {
        batteryHealth: 90,
        screen: 'Tốt',
        body: 'Đẹp',
        faceId: true,
        functionalityOk: true,
        replacedParts: [],
      },
      proposedPrice: toDecimal128('15000000'),
      approvedPrice: toDecimal128('15000000'),
      status: 'purchased',
      inspectedBy: new mongoose.Types.ObjectId(manager.user._id),
      purchasedAt: new Date('2026-11-18T05:00:00.000Z'),
    });

    // T33: Cash-flow endpoint respects Asia/Ho_Chi_Minh boundaries & netCash = captured - refunded
    const cf = await api<{
      period: { startUtc: string; endUtc: string; timezone: string };
      totals: { capturedCash: string; refundedCash: string; netCash: string };
    }>('/reports/cash-flow?date=2026-11-18', { token: manager.token });
    assert.equal(cf.status, 200);
    assert.equal(cf.body.period.timezone, 'Asia/Ho_Chi_Minh');
    assert.equal(cf.body.period.startUtc, '2026-11-17T17:00:00.000Z');
    assert.equal(cf.body.period.endUtc, '2026-11-18T17:00:00.000Z');
    assert.equal(cf.body.totals.capturedCash, '2380000');
    assert.equal(cf.body.totals.refundedCash, '380000');
    assert.equal(cf.body.totals.netCash, '2000000');

    // T34 & N09: Manager (has reports:cost) sees totalCost & grossProfit + separate tradeInOutflow
    const sumMgr = await api<{
      data: {
        salesRevenue: string;
        totalCost?: string;
        grossProfit?: string;
        capturedCash: string;
        refundedCash: string;
        netCash: string;
        tradeInOutflow: string;
        tradeInCount: number;
      };
    }>('/reports/summary?date=2026-11-18', { token: manager.token });
    assert.equal(sumMgr.status, 200);
    assert.equal(sumMgr.body.data.salesRevenue, '2380000');
    assert.equal(sumMgr.body.data.totalCost, '1400000'); // 700,000 * 2
    assert.equal(sumMgr.body.data.grossProfit, '980000'); // 2,380,000 - 1,400,000
    assert.equal(sumMgr.body.data.capturedCash, '2380000');
    assert.equal(sumMgr.body.data.refundedCash, '380000');
    assert.equal(sumMgr.body.data.netCash, '2000000');
    assert.equal(sumMgr.body.data.tradeInOutflow, '15000000');
    assert.equal(sumMgr.body.data.tradeInCount, 1);

    // Cashier (has reports:read but NO reports:cost) MUST NOT see totalCost or grossProfit!
    const sumCashier = await api<{
      data: {
        salesRevenue: string;
        totalCost?: string;
        grossProfit?: string;
        netCash: string;
        tradeInOutflow: string;
      };
    }>('/reports/summary?date=2026-11-18', { token: cashier.token });
    assert.equal(sumCashier.status, 200);
    assert.equal(sumCashier.body.data.salesRevenue, '2380000');
    assert.equal(sumCashier.body.data.netCash, '2000000');
    assert.equal(sumCashier.body.data.tradeInOutflow, '15000000');
    assert.equal(sumCashier.body.data.totalCost, undefined);
    assert.equal(sumCashier.body.data.grossProfit, undefined);
  });

  // =========================================================================
  // 12. Post-Login User Self-Service (Profile, Addresses, Saved, IMEI, Password, Logout-All)
  // =========================================================================
  test('Post-Login User Hub: Profile, Address Book, Saved Wishlist, IMEI Ownership, Change Password & Logout-All', async () => {
    // 1. Register a fresh user to test full self-service lifecycle safely
    const regRes = await api<{ user: { _id: string; email: string }; token: string }>('/auth/signup', {
      body: {
        name: 'Khách Thành Viên',
        email: 'member.hub@axist.vn',
        password: 'OldPassword@2026',
      },
    });
    assert.equal(regRes.status, 201);
    const oldToken = regRes.body.token;

    // 2. Profile & Address Book update
    const patchProf = await api<{
      data: {
        user: { name: string };
        customer: { phoneNormalized: string; addresses: Array<{ label: string; isDefault: boolean }> };
      };
    }>('/auth/profile', {
      method: 'PATCH',
      token: oldToken,
      body: {
        name: 'Khách Thành Viên Pro',
        phone: '0909888777',
        addresses: [
          {
            label: 'Nhà riêng',
            recipient: 'Khách Thành Viên Pro',
            phone: '0909888777',
            address: '12 Nguyễn Trãi, Q.1, TP.HCM',
            isDefault: true,
          },
          {
            label: 'Công ty',
            recipient: 'Khách Thành Viên Pro',
            phone: '0909888777',
            address: '99 Lê Duẩn, Q.1, TP.HCM',
            isDefault: false,
          },
        ],
      },
    });
    assert.equal(patchProf.status, 200);
    assert.equal(patchProf.body.data.user.name, 'Khách Thành Viên Pro');
    assert.equal(patchProf.body.data.customer.addresses.length, 2);
    assert.equal(patchProf.body.data.customer.addresses[0].isDefault, true);

    // 3. Saved / Wishlist products
    const prodsRes = await api<{ data: Array<{ _id: string }> }>('/products?limit=2');
    assert.equal(prodsRes.status, 200);
    const sampleProdId = prodsRes.body.data[0]._id;

    const saveRes = await api<{ data: { savedProductIds: string[] } }>(
      `/auth/saved-products/${sampleProdId}`,
      { method: 'POST', token: oldToken },
    );
    assert.equal(saveRes.status, 200);
    assert.ok(saveRes.body.data.savedProductIds.includes(sampleProdId));

    const listSaved = await api<{ data: Array<{ _id: string }> }>('/auth/saved-products', {
      token: oldToken,
    });
    assert.equal(listSaved.status, 200);
    assert.equal(listSaved.body.data.length, 1);
    assert.equal(listSaved.body.data[0]._id, sampleProdId);

    const unsaveRes = await api<{ data: { savedProductIds: string[] } }>(
      `/auth/saved-products/${sampleProdId}`,
      { method: 'DELETE', token: oldToken },
    );
    assert.equal(unsaveRes.status, 200);
    assert.equal(unsaveRes.body.data.savedProductIds.length, 0);

    // 4. IMEI warranty ownership isolation: new member cannot inspect seeded customer's sold IMEI (403)
    const soldDev = await Device.findOne({ status: 'sold', imei: { $exists: true } }).lean();
    assert.ok(soldDev?.imei);
    const forbiddenLookup = await api(`/auth/imeis/lookup?imei=${soldDev.imei}`, {
      token: oldToken,
    });
    assert.equal(forbiddenLookup.status, 403);

    // Seeded customer (or manager) CAN inspect the sold device
    const staffLookup = await api<{ data: { imei: string; orderCode?: string } }>(
      `/auth/imeis/lookup?imei=${soldDev.imei}`,
      { token: tokens.get('manager')!.token },
    );
    assert.equal(staffLookup.status, 200);
    assert.equal(staffLookup.body.data.imei, soldDev.imei);

    // 5. Change password increments sessionVersion and immediately revokes oldToken
    const chPw = await api<{ user: { sessionVersion: number } }>('/auth/change-password', {
      method: 'POST',
      token: oldToken,
      body: { currentPassword: 'OldPassword@2026', newPassword: 'NewPassword@2026' },
    });
    assert.equal(chPw.status, 200);
    assert.equal(chPw.body.user.sessionVersion, 2);

    const oldTokenCheck = await api('/auth/me', { token: oldToken });
    assert.equal(oldTokenCheck.status, 401);

    // Login with new password succeeds, then logout-all revokes that token too
    const reLogin = await api<{ token: string }>('/auth/login', {
      body: { email: 'member.hub@axist.vn', password: 'NewPassword@2026' },
    });
    assert.equal(reLogin.status, 200);
    const freshToken = reLogin.body.token;

    const logoutAllRes = await api('/auth/logout-all', { method: 'POST', token: freshToken });
    assert.equal(logoutAllRes.status, 200);

    const afterLogoutAll = await api('/auth/me', { token: freshToken });
    assert.equal(afterLogoutAll.status, 401);
  });

  // =========================================================================
  // 13. Role Completeness & Audit Logs RBAC Verification
  // =========================================================================
  test('Role Completeness & Audit Logs RBAC: admin/manager read audit logs, technician/cashier operational access without privilege escalation', async () => {
    const adminToken = tokens.get('admin')!.token;
    const managerToken = tokens.get('manager')!.token;
    const salesToken = tokens.get('sales')!.token;
    const warehouseToken = tokens.get('warehouse')!.token;
    const techToken = tokens.get('technician')!.token;
    const cashierToken = tokens.get('cashier')!.token;
    const customerToken = tokens.get('customer')!.token;

    // 1. Audit Logs: only admin & manager permitted
    const adminAudit = await api<{ data: Array<{ action: string; actorName: string }>; pageInfo: { total: number } }>(
      '/audit-logs?limit=10',
      { token: adminToken },
    );
    assert.equal(adminAudit.status, 200);
    assert.ok(adminAudit.body.pageInfo.total > 0, 'Audit logs should record prior test mutations');
    assert.ok(adminAudit.body.data[0].actorName);

    const mgrAudit = await api<{ data: unknown[] }>('/audit-logs?limit=5', { token: managerToken });
    assert.equal(mgrAudit.status, 200);

    for (const [roleName, tok] of [
      ['sales', salesToken],
      ['warehouse', warehouseToken],
      ['technician', techToken],
      ['cashier', cashierToken],
      ['customer', customerToken],
    ] as const) {
      const denied = await api('/audit-logs', { token: tok });
      assert.equal(denied.status, 403, `${roleName} must NOT read audit logs`);
    }

    // 2. Technician operational access: customers:read & returns list for inspection, NO customer write
    const techCustomers = await api('/customers?limit=5', { token: techToken });
    assert.equal(techCustomers.status, 200);
    const techReturns = await api('/returns?limit=5', { token: techToken });
    assert.equal(techReturns.status, 200);
    const techCreateCust = await api('/customers', {
      token: techToken,
      body: { fullName: 'Blocked Tech Customer', phone: '0911222333' },
    });
    assert.equal(techCreateCust.status, 403);

    // 3. Cashier operational access: customers:read & shipments list for COD settlement, NO shipment create & NO cost
    const cashierCustomers = await api('/customers?limit=5', { token: cashierToken });
    assert.equal(cashierCustomers.status, 200);
    const cashierShipments = await api('/shipments?limit=5', { token: cashierToken });
    assert.equal(cashierShipments.status, 200);
    const cashierCreateShip = await api('/shipments', {
      token: cashierToken,
      body: { orderId: '000000000000000000000000', carrier: 'GHN', trackingCode: 'BLK-1', imeis: [] },
    });
    assert.equal(cashierCreateShip.status, 403);
    const cashierReport = await api<{ data: { grossProfit?: string; totalCost?: string } }>(
      '/reports/summary',
      { token: cashierToken },
    );
    assert.equal(cashierReport.status, 200);
    assert.equal(cashierReport.body.data.grossProfit, undefined, 'Cashier must NOT see grossProfit');
    assert.equal(cashierReport.body.data.totalCost, undefined, 'Cashier must NOT see totalCost');

    // 4. Storefront Hero Carousel & Opacity live CMS config (public GET, admin/manager PATCH, 403 others)
    const publicHeroBefore = await api<{ data: { mode: string; imageOpacity: number; scrimOpacity: number } }>(
      '/storefront/hero',
    );
    assert.equal(publicHeroBefore.status, 200);
    assert.equal(publicHeroBefore.body.data.mode, 'random');

    const salesHeroDeny = await api('/storefront/hero', {
      method: 'PATCH',
      token: salesToken,
      body: { mode: 'random', images: [], imageOpacity: 0.5, scrimOpacity: 0.5, autoplayMs: 5000 },
    });
    assert.equal(salesHeroDeny.status, 403);

    const invalidHero = await api('/storefront/hero', {
      method: 'PATCH',
      token: adminToken,
      body: { mode: 'custom', images: [], imageOpacity: 0.5, scrimOpacity: 0.5, autoplayMs: 5000 },
    });
    assert.equal(invalidHero.status, 422);

    const updatedHero = await api<{
      data: { mode: string; images: string[]; imageOpacity: number; scrimOpacity: number; autoplayMs: number };
    }>('/storefront/hero', {
      method: 'PATCH',
      token: managerToken,
      body: {
        mode: 'custom',
        images: ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=1800&q=80'],
        imageOpacity: 0.52,
        scrimOpacity: 0.6,
        autoplayMs: 6500,
      },
    });
    assert.equal(updatedHero.status, 200);
    assert.equal(updatedHero.body.data.mode, 'custom');
    assert.equal(updatedHero.body.data.imageOpacity, 0.52);
    assert.equal(updatedHero.body.data.scrimOpacity, 0.6);

    const publicHeroAfter = await api<{ data: { mode: string; images: string[]; imageOpacity: number } }>(
      '/storefront/hero',
    );
    assert.equal(publicHeroAfter.status, 200);
    assert.equal(publicHeroAfter.body.data.mode, 'custom');
    assert.equal(publicHeroAfter.body.data.images.length, 1);
    assert.equal(publicHeroAfter.body.data.imageOpacity, 0.52);
  });

  // =========================================================================
  // 14. Final Inventory Reconciliation Across All Operations
  // =========================================================================
  test('Final Inventory Reconciliation: GET /api/inventory/reconcile returns ok === true with zero discrepancies', async () => {
    await assertInventoryReconciled('final-suite-check');

    const negativeInv = await Inventory.countDocuments({
      $or: [
        { stock: { $lt: 0 } },
        { reserved: { $lt: 0 } },
        { shipped: { $lt: 0 } },
        { quarantined: { $lt: 0 } },
      ],
    });
    assert.equal(negativeInv, 0, 'No inventory bucket may ever be negative');
  });
});
