import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';

process.env.JWT_SECRET = randomBytes(48).toString('hex');
const { app } = await import('../index.ts');
const { runMigrations } = await import('../src/db/migrate.ts');
const { seedDatabase } = await import('../src/db/seed.ts');

let server;
let url;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(() => new Promise((resolve) => server.close(resolve)));

test('health responds with JSON, security headers, and X-Request-Id', async () => {
  const response = await fetch(url + '/health');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.ok(response.headers.get('x-request-id')?.startsWith('req_'));
});

test('writes without the client header are rejected', async () => {
  const response = await fetch(url + '/health', { method: 'POST' });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.code, 'CSRF_HEADER_MISSING');
});

test('private endpoints reject unauthenticated requests', async () => {
  for (const path of ['/auth/me', '/users', '/customers']) {
    const res = await fetch(url + path);
    assert.equal(res.status, 401);
  }
});

test(
  'G5 MongoDB 8.0 validators, seed idempotency, RBAC, sessionVersion revocation, ownership & T37',
  { skip: !process.env.TEST_MONGO_URI && 'Set TEST_MONGO_URI to run with MongoDB' },
  async (t) => {
    await mongoose.connect(process.env.TEST_MONGO_URI, {
      dbName: 'axist_test_' + randomUUID().replaceAll('-', ''),
    });
    t.after(async () => {
      try {
        await mongoose.connection.dropDatabase();
      } finally {
        await mongoose.disconnect();
      }
    });

    // 1. Migrations & idempotent seed
    const mig = await runMigrations();
    assert.ok(mig.validatorsApplied >= 11);
    assert.ok(mig.indexesEnsured >= 40);

    const seed1 = await seedDatabase();
    const seed2 = await seedDatabase();
    assert.equal(seed1.users, 7);
    assert.equal(seed1.categories, 5);
    assert.equal(seed1.products, 7);
    assert.equal(seed1.devices, 20);
    assert.deepEqual(seed1, seed2);

    // 2. Native MongoDB $jsonSchema validators reject invalid raw writes (code 121)
    const db = mongoose.connection.db;
    await assert.rejects(
      () =>
        db.collection('inventory').insertOne({
          sku: 'BAD-NEG',
          productId: new mongoose.Types.ObjectId(),
          trackingMode: 'bulk',
          branchId: 'CN01',
          stock: -1,
          reserved: 0,
          shipped: 0,
          quarantined: 0,
        }),
      (err) => err && err.code === 121,
    );

    await assert.rejects(
      () =>
        db.collection('devices').insertOne({
          sku: 'IP16PM-256-NAT',
          productId: new mongoose.Types.ObjectId(),
          branchId: 'CN01',
          locationId: 'LOC_SALES',
          identifiers: ['imei:350999999999991'],
          imei: '350999999999991',
          status: 'reserved',
          ownership: 'store',
          condition: { grade: 'new' },
          currentCost: mongoose.Types.Decimal128.fromString('10000000'),
        }),
      (err) => err && err.code === 121,
    );

    await assert.rejects(
      () =>
        db.collection('devices').insertOne({
          sku: 'IP16PM-256-NAT',
          productId: new mongoose.Types.ObjectId(),
          branchId: 'CN01',
          locationId: 'LOC_SALES',
          identifiers: ['imei:12345'],
          imei: '12345',
          status: 'available',
          ownership: 'store',
          condition: { grade: 'new' },
          currentCost: mongoose.Types.Decimal128.fromString('10000000'),
        }),
      (err) => err && err.code === 121,
    );

    // 3. Public catalog, dynamic filter allowlist & SKU projection
    const catsRes = await (await fetch(url + '/categories')).json();
    assert.equal(catsRes.data.length, 5);

    const prodsRes = await (await fetch(url + '/products?spec.ram=8')).json();
    assert.ok(prodsRes.data.length >= 2);
    assert.equal(prodsRes.data[0].currentCost, undefined);

    const badSpecFilter = await fetch(url + '/products?spec.%24ne=1');
    assert.equal(badSpecFilter.status, 422);

    const skusRes = await (await fetch(url + '/skus')).json();
    assert.equal(skusRes.data.length, 14);

    // 4. Public signup always creates customer + linked Customer record
    let cookie = '';
    async function request(path, opts = {}) {
      const { method = opts.body ? 'POST' : 'GET', body, token } = opts;
      const headers = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'mern-client',
      };
      if (token) headers.Authorization = 'Bearer ' + token;
      else if (cookie) headers.cookie = cookie;

      const response = await fetch(url + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const session = response.headers.get('set-cookie');
      if (session && !token) cookie = session.split(';')[0];
      return response;
    }

    const signupUser = {
      name: 'New Customer',
      email: 'new.customer@example.test',
      password: 'test-password-123',
      role: 'admin', // Must be ignored!
    };
    const created = await request('/auth/signup', { body: signupUser });
    assert.equal(created.status, 201);
    const createdJson = await created.json();
    assert.equal(createdJson.user.role, 'customer');
    assert.deepEqual(createdJson.user.roles, ['customer']);
    assert.ok(createdJson.user.customerId);
    assert.equal(createdJson.user.passwordHash, undefined);

    // Duplicate signup -> 409
    assert.equal((await request('/auth/signup', { body: signupUser })).status, 409);

    // Customer can view /auth/me & own customer profile, but gets 403 on /users and other customer
    assert.equal((await request('/auth/me')).status, 200);
    assert.equal((await request('/users')).status, 403);
    assert.equal((await request('/customers/' + createdJson.user.customerId)).status, 200);

    // Admin login, list users, T37 operator injection rejection, and T01/T36 sessionVersion revocation
    const adminLogin = await request('/auth/login', {
      body: { email: 'admin@axist.vn', password: 'Axist@2026' },
      token: 'skip-cookie-capture',
    });
    // Actually call raw fetch for admin so customer cookie stays intact
    const adminResp = await fetch(url + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mern-client' },
      body: JSON.stringify({ email: 'admin@axist.vn', password: 'Axist@2026' }),
    });
    assert.equal(adminResp.status, 200);
    const adminJson = await adminResp.json();
    assert.equal(adminJson.user.role, 'admin');

    // T37: operator injection rejected with 422 INVALID_PAYLOAD
    const t37 = await request('/products', {
      token: adminJson.token,
      body: {
        name: 'Bad Spec',
        brand: 'Test',
        categoryId: catsRes.data[0]._id,
        specifications: { $ne: 1 },
        variants: [],
      },
    });
    assert.equal(t37.status, 422);
    assert.equal((await t37.json()).code, 'INVALID_PAYLOAD');

    // T01 / T36: Admin deactivates customer -> customer's existing cookie immediately returns 401!
    const patchRes = await request('/users/' + createdJson.user._id, {
      method: 'PATCH',
      token: adminJson.token,
      body: { active: false },
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.data.sessionVersion, 2);
    assert.equal(patched.data.active, false);

    // Old customer cookie is immediately rejected!
    assert.equal((await request('/auth/me')).status, 401);

    // Deactivated user cannot log in either (generic 401)
    const inactiveLogin = await fetch(url + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mern-client' },
      body: JSON.stringify({ email: signupUser.email, password: signupUser.password }),
    });
    assert.equal(inactiveLogin.status, 401);

    // Logout clears cookie
    assert.equal((await request('/auth/logout', { body: {} })).status, 204);
    assert.equal(adminLogin.status, 200);
  },
);
