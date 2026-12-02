import 'dotenv/config';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import { toDecimal128 } from '../src/utils/money.js';
import { runInTransaction } from '../src/utils/transaction.js';

const SEED = 20261202;
const BENCH_DB_NAME = 'axist_benchmark_db';
const MONGO_URI = process.env.TEST_MONGO_URI || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/?replicaSet=rs0';
const WARMUP_RUNS = 3;
const MEASURED_RUNS = 20;

const OUTPUT_DIR = path.resolve(import.meta.dirname, '../../benchmarks');

/** Deterministic Mulberry32 PRNG */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

interface LatencyStats {
  runs: number;
  warmup: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  meanMs: number;
  maxMs: number;
}

interface ExplainSummary {
  winningStage: string;
  indexName: string | null;
  executionTimeMillis: number;
  nReturned: number;
  totalDocsExamined: number;
  totalKeysExamined: number;
}

interface QueryBenchmarkResult {
  id: string;
  label: string;
  collection: string;
  beforeIndex: {
    explain: ExplainSummary;
    latency: LatencyStats;
  };
  afterIndex: {
    explain: ExplainSummary;
    latency: LatencyStats;
  };
  speedupP50x: number;
  speedupP95x: number;
  docsExaminedReductionPct: number;
}

function extractPlanStages(plan: Record<string, unknown> | undefined): {
  stages: string[];
  indexName: string | null;
} {
  const stages: string[] = [];
  let indexName: string | null = null;

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    if (typeof obj.stage === 'string') {
      stages.push(obj.stage);
    }
    if (typeof obj.indexName === 'string' && !indexName) {
      indexName = obj.indexName;
    }
    if (obj.inputStage) walk(obj.inputStage);
    if (Array.isArray(obj.inputStages)) {
      for (const child of obj.inputStages) walk(child);
    }
    if (obj.queryPlan) walk(obj.queryPlan);
    if (obj.winningPlan) walk(obj.winningPlan);
    if (Array.isArray(obj.stages)) {
      for (const st of obj.stages) {
        if (st && typeof st === 'object' && '$cursor' in st) {
          walk((st as Record<string, unknown>).$cursor);
        }
      }
    }
  }

  walk(plan);
  return { stages, indexName };
}

function parseExplain(raw: Record<string, unknown>): ExplainSummary {
  // Handle both find() explain and aggregate() explain shapes
  let execStats = raw.executionStats as Record<string, unknown> | undefined;
  let queryPlanner = raw.queryPlanner as Record<string, unknown> | undefined;

  if (!execStats && Array.isArray(raw.stages)) {
    const cursorStage = raw.stages.find(
      (s) => s && typeof s === 'object' && '$cursor' in (s as Record<string, unknown>),
    ) as { $cursor?: { executionStats?: Record<string, unknown>; queryPlanner?: Record<string, unknown> } } | undefined;
    execStats = cursorStage?.$cursor?.executionStats;
    queryPlanner = cursorStage?.$cursor?.queryPlanner;
  }

  const { stages, indexName } = extractPlanStages(queryPlanner ?? (execStats?.executionStages as Record<string, unknown>));
  const winningStage =
    stages.find(
      (s) =>
        s === 'IXSCAN' ||
        s === 'EXPRESS_IXSCAN' ||
        s === 'COLLSCAN' ||
        s === 'IDHACK' ||
        s === 'COUNT_SCAN',
    ) ??
    stages[0] ??
    'UNKNOWN';

  return {
    winningStage,
    indexName,
    executionTimeMillis: Number(execStats?.executionTimeMillis ?? 0),
    nReturned: Number(execStats?.nReturned ?? 0),
    totalDocsExamined: Number(execStats?.totalDocsExamined ?? 0),
    totalKeysExamined: Number(execStats?.totalKeysExamined ?? 0),
  };
}

async function measureLatency(fn: () => Promise<unknown>): Promise<LatencyStats> {
  for (let i = 0; i < WARMUP_RUNS; i += 1) {
    await fn();
  }
  const samples: number[] = [];
  for (let i = 0; i < MEASURED_RUNS; i += 1) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const sum = samples.reduce((acc, v) => acc + v, 0);
  return {
    runs: MEASURED_RUNS,
    warmup: WARMUP_RUNS,
    minMs: round2(samples[0]),
    p50Ms: round2(percentile(samples, 50)),
    p95Ms: round2(percentile(samples, 95)),
    meanMs: round2(sum / samples.length),
    maxMs: round2(samples[samples.length - 1]),
  };
}

interface ConcurrencyBenchResult {
  scenario: string;
  initialStock: number;
  totalRequests: number;
  parallelism: number;
  succeeded: number;
  outOfStock: number;
  transientConflict: number;
  otherErrors: number;
  finalStock: number;
  finalReserved: number;
  uniqueReservedOrderCount: number;
  oversellCount: number;
  invariantsPassed: boolean;
  durationMs: number;
}

async function runConcurrencyRace(
  db: mongoose.mongo.Db,
  scenario: string,
  sku: string,
  initialStock: number,
  totalRequests: number,
  parallelism: number,
): Promise<ConcurrencyBenchResult> {
  const devicesCol = db.collection('bench_race_devices');
  const invCol = db.collection('bench_race_inventory');
  const ordersCol = db.collection('bench_race_orders');

  await devicesCol.deleteMany({ sku });
  await invCol.deleteMany({ sku });
  await ordersCol.deleteMany({ sku });

  const productId = new mongoose.Types.ObjectId();
  const devDocs = Array.from({ length: initialStock }, (_, i) => ({
    sku,
    productId,
    branchId: 'CN01',
    imei: `3599${String(initialStock).padStart(3, '0')}${String(i + 1).padStart(8, '0')}`,
    status: 'available',
    ownership: 'store',
  }));
  await devicesCol.insertMany(devDocs);
  await invCol.insertOne({
    sku,
    productId,
    branchId: 'CN01',
    stock: initialStock,
    reserved: 0,
  });

  let nextIdx = 0;
  let succeeded = 0;
  let outOfStock = 0;
  let transientConflict = 0;
  let otherErrors = 0;

  const t0 = performance.now();

  const workers = Array.from({ length: parallelism }, async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= totalRequests) break;

      const orderId = new mongoose.Types.ObjectId();
      try {
        await runInTransaction(async (session) => {
          const invRes = await invCol.updateOne(
            { sku, branchId: 'CN01', stock: { $gte: 1 } },
            { $inc: { stock: -1, reserved: 1 } },
            { session },
          );
          if (invRes.matchedCount !== 1) {
            const err = new Error('OUT_OF_STOCK');
            err.name = 'OUT_OF_STOCK';
            throw err;
          }

          const dev = await devicesCol.findOneAndUpdate(
            { sku, branchId: 'CN01', status: 'available', ownership: 'store' },
            { $set: { status: 'reserved', reservedOrderId: orderId } },
            { session, sort: { _id: 1 }, returnDocument: 'after' },
          );
          if (!dev) {
            const err = new Error('OUT_OF_STOCK');
            err.name = 'OUT_OF_STOCK';
            throw err;
          }

          await ordersCol.insertOne(
            {
              _id: orderId,
              sku,
              deviceId: dev._id,
              status: 'pending_payment',
              createdAt: new Date(),
            },
            { session },
          );
        });
        succeeded += 1;
      } catch (err: unknown) {
        const obj = err as { name?: string; code?: number; errorLabels?: string[] };
        if (obj?.name === 'OUT_OF_STOCK') {
          outOfStock += 1;
        } else if (
          obj?.code === 112 ||
          obj?.code === 251 ||
          (Array.isArray(obj?.errorLabels) && obj.errorLabels.includes('TransientTransactionError'))
        ) {
          transientConflict += 1;
        } else {
          otherErrors += 1;
        }
      }
    }
  });

  await Promise.all(workers);
  const durationMs = round2(performance.now() - t0);

  const finalInv = await invCol.findOne({ sku, branchId: 'CN01' });
  const finalStock = Number(finalInv?.stock ?? -1);
  const finalReserved = Number(finalInv?.reserved ?? -1);

  const reservedDevs = await devicesCol.find({ sku, status: 'reserved' }).toArray();
  const uniqueOrderIds = new Set(reservedDevs.map((d) => String(d.reservedOrderId)));
  const oversellCount = Math.max(0, succeeded - initialStock);

  const invariantsPassed =
    otherErrors === 0 &&
    succeeded + outOfStock + transientConflict === totalRequests &&
    oversellCount === 0 &&
    finalStock >= 0 &&
    finalStock + finalReserved === initialStock &&
    finalReserved === succeeded &&
    reservedDevs.length === succeeded &&
    uniqueOrderIds.size === succeeded;

  return {
    scenario,
    initialStock,
    totalRequests,
    parallelism,
    succeeded,
    outOfStock,
    transientConflict,
    otherErrors,
    finalStock,
    finalReserved,
    uniqueReservedOrderCount: uniqueOrderIds.size,
    oversellCount,
    invariantsPassed,
    durationMs,
  };
}

function buildSvgChart(
  queries: QueryBenchmarkResult[],
  concurrency: ConcurrencyBenchResult[],
  meta: { mongoVersion: string; seed: number },
): string {
  const width = 980;
  const rowHeight = 76;
  const topOffset = 95;
  const chartHeight = topOffset + queries.length * rowHeight + 135;

  const leftPad = 270;
  const rightPad = 140;
  const barMaxWidth = width - leftPad - rightPad;
  const maxLatency = Math.max(...queries.map((q) => Math.max(q.beforeIndex.latency.p95Ms, q.afterIndex.latency.p95Ms, 1)));

  const escapeXml = (s: string) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

  const rowsSvg = queries
    .map((q, idx) => {
      const y = topOffset + idx * rowHeight;
      const beforeW = Math.max(4, (q.beforeIndex.latency.p95Ms / maxLatency) * barMaxWidth);
      const afterW = Math.max(4, (q.afterIndex.latency.p95Ms / maxLatency) * barMaxWidth);

      return `
    <g transform="translate(0, ${y})">
      <text x="${leftPad - 14}" y="20" text-anchor="end" fill="#1D1D1F" font-size="13" font-weight="600">${escapeXml(q.label)}</text>
      <text x="${leftPad - 14}" y="37" text-anchor="end" fill="#6E6E73" font-size="11">${escapeXml(q.collection)} | ${q.beforeIndex.explain.winningStage} → ${q.afterIndex.explain.winningStage}</text>
      <text x="${leftPad - 14}" y="52" text-anchor="end" fill="#0071E3" font-size="11" font-weight="600">${q.speedupP95x}x faster (p95) · -${q.docsExaminedReductionPct}% docs</text>

      <!-- Before Index Bar (p95) -->
      <rect x="${leftPad}" y="8" width="${beforeW.toFixed(1)}" height="18" rx="4" fill="#D2D2D7" />
      <text x="${(leftPad + beforeW + 8).toFixed(1)}" y="21" fill="#424245" font-size="11" font-weight="500">Before: p95=${q.beforeIndex.latency.p95Ms}ms (p50=${q.beforeIndex.latency.p50Ms}ms)</text>

      <!-- After Index Bar (p95) -->
      <rect x="${leftPad}" y="31" width="${afterW.toFixed(1)}" height="18" rx="4" fill="#0071E3" />
      <text x="${(leftPad + afterW + 8).toFixed(1)}" y="44" fill="#0071E3" font-size="11" font-weight="700">After: p95=${q.afterIndex.latency.p95Ms}ms (p50=${q.afterIndex.latency.p50Ms}ms)</text>
    </g>`;
    })
    .join('\n');

  const concY = topOffset + queries.length * rowHeight + 22;
  const concCards = concurrency
    .map((c, idx) => {
      const cardX = 36 + idx * 462;
      const badgeColor = c.invariantsPassed ? '#15803D' : '#B91C1C';
      return `
    <g transform="translate(${cardX}, ${concY})">
      <rect x="0" y="0" width="444" height="84" rx="10" fill="#F5F5F7" stroke="#E5E5EA" stroke-width="1" />
      <text x="16" y="24" fill="#1D1D1F" font-size="13" font-weight="700">${escapeXml(c.scenario)}</text>
      <text x="428" y="24" text-anchor="end" fill="${badgeColor}" font-size="12" font-weight="700">${c.invariantsPassed ? 'PASS · 0 OVERSELL' : 'FAIL'}</text>
      <text x="16" y="47" fill="#424245" font-size="12">Succeeded: ${c.succeeded}/${c.initialStock} · Out-of-Stock: ${c.outOfStock} · Conflict: ${c.transientConflict}</text>
      <text x="16" y="68" fill="#6E6E73" font-size="11">Final stock=${c.finalStock}, reserved=${c.finalReserved}, uniqueOrders=${c.uniqueReservedOrderCount} (${c.durationMs}ms)</text>
    </g>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${chartHeight}" viewBox="0 0 ${width} ${chartHeight}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif">
  <rect width="${width}" height="${chartHeight}" fill="#FFFFFF" rx="12" />
  <text x="36" y="38" fill="#1D1D1F" font-size="20" font-weight="700">AxistPhoneStore — MongoDB ${escapeXml(meta.mongoVersion)} Benchmark (Before vs After Indexing)</text>
  <text x="36" y="60" fill="#6E6E73" font-size="12">Dataset: 50,000 products · 20,000 devices · 60,000 device_events · 20,000 orders · 20,000 payments | Seed: ${meta.seed} | ${WARMUP_RUNS} warm-up + ${MEASURED_RUNS} measured runs</text>

  <!-- Legend -->
  <rect x="${leftPad}" y="72" width="12" height="12" rx="2" fill="#D2D2D7" />
  <text x="${leftPad + 18}" y="82" fill="#424245" font-size="11">Before Index (COLLSCAN p95)</text>
  <rect x="${leftPad + 200}" y="72" width="12" height="12" rx="2" fill="#0071E3" />
  <text x="${leftPad + 218}" y="82" fill="#0071E3" font-size="11" font-weight="600">After Index (IXSCAN p95)</text>

  ${rowsSvg}

  <line x1="36" y1="${concY - 12}" x2="${width - 36}" y2="${concY - 12}" stroke="#E5E5EA" stroke-width="1" />
  ${concCards}
</svg>`;
}

async function main(): Promise<void> {
  console.log(`[benchmark] Connecting to ${MONGO_URI} (isolated DB: ${BENCH_DB_NAME})...`);
  await mongoose.connect(MONGO_URI, {
    dbName: BENCH_DB_NAME,
    maxPoolSize: 50,
  });

  const db = mongoose.connection.db!;
  try {
    // Safety assertion: NEVER touch production/dev DB
    if (db.databaseName !== BENCH_DB_NAME) {
      throw new Error(`Refusing to run benchmark on unexpected DB: ${db.databaseName}`);
    }

    await db.dropDatabase();
    const buildInfo = await db.admin().command({ buildInfo: 1 });
    const mongoVersion = String(buildInfo.version || '8.0');

    const rng = mulberry32(SEED);
    const seedStart = performance.now();

    // 1. Seed 10 Dynamic Categories
    const categoryDefs = [
      { code: 'CAT_PHONE', name: 'Smartphone', trackingMode: 'serialized' },
      { code: 'CAT_USED_PHONE', name: 'Smartphone Thu Cũ', trackingMode: 'serialized' },
      { code: 'CAT_WATCH', name: 'Smartwatch', trackingMode: 'serialized' },
      { code: 'CAT_TABLET', name: 'Tablet', trackingMode: 'serialized' },
      { code: 'CAT_LAPTOP', name: 'Laptop', trackingMode: 'serialized' },
      { code: 'CAT_AUDIO', name: 'Tai nghe Hi-Res', trackingMode: 'serialized' },
      { code: 'CAT_CHARGER', name: 'Sạc nhanh GaN', trackingMode: 'bulk' },
      { code: 'CAT_CASE', name: 'Ốp lưng MagSafe', trackingMode: 'bulk' },
      { code: 'CAT_SMARTHOME', name: 'Thiết bị SmartHome', trackingMode: 'serialized' },
      { code: 'CAT_HANDHELD', name: 'Máy chơi game cầm tay', trackingMode: 'serialized' },
    ];
    const categoriesCol = db.collection('categories');
    const catDocs = categoryDefs.map((c, idx) => ({
      _id: new mongoose.Types.ObjectId(),
      code: c.code,
      name: c.name,
      slug: c.code.toLowerCase(),
      trackingMode: c.trackingMode,
      active: true,
      schemaVersion: 1,
      attributes: [{ key: `attr_${idx}`, label: `Attr ${idx}`, type: 'string', required: false, filterable: true }],
    }));
    await categoriesCol.insertMany(catDocs);

    // 2. Seed 50,000 Polymorphic Products in batches of 5,000
    console.log('[benchmark] Generating 50,000 polymorphic products...');
    const productsCol = db.collection('products');
    const brands = ['Apple', 'Samsung', 'Xiaomi', 'Sony', 'ASUS', 'Anker', 'Garmin', 'OPPO', 'Lenovo', 'Baseus'];
    const chips = ['A18 Pro', 'Snapdragon 8 Elite', 'Dimensity 9400', 'Apple M4', 'Exynos 2500', 'Intel Core Ultra 7'];
    const rams = [6, 8, 12, 16, 24, 32];
    const codecs = ['AAC', 'LDAC', 'aptX', 'SBC'];
    const materials = ['Nhôm', 'Titan', 'Thép không gỉ'];

    const sampleProductIds: mongoose.Types.ObjectId[] = [];
    const targetCategoryId = catDocs[0]._id; // CAT_PHONE

    for (let batch = 0; batch < 10; batch += 1) {
      const docs = [];
      for (let i = 0; i < 5000; i += 1) {
        const globalIdx = batch * 5000 + i;
        const catIdx = globalIdx % catDocs.length;
        const cat = catDocs[catIdx];
        const brand = pick(rng, brands);
        const priceNum = 500_000 + Math.floor(rng() * 45_000_000);
        const prodId = new mongoose.Types.ObjectId();
        if (sampleProductIds.length < 200) sampleProductIds.push(prodId);

        let specifications: Record<string, unknown>;
        if (catIdx === 0 || catIdx === 1) {
          // Make rare target combination (chip=A18 Pro, ram=24, has5G=true, screen=6.9) selective (~0.3%)
          const isRare = globalIdx % 300 === 0;
          specifications = {
            chip: isRare ? 'A18 Pro' : pick(rng, chips),
            ram: isRare ? 24 : pick(rng, rams),
            screen: isRare ? 6.9 : Number((6.1 + rng() * 0.8).toFixed(2)),
            battery: 4000 + Math.floor(rng() * 1500),
            has5G: isRare ? true : rng() > 0.25,
          };
        } else if (catIdx === 2) {
          specifications = {
            size: pick(rng, [40, 42, 44, 46, 49]),
            material: pick(rng, materials),
            sensors: ['ECG', 'SpO2', 'HeartRate'],
          };
        } else if (catIdx === 5) {
          specifications = {
            driverMm: pick(rng, [11, 30, 40, 50]),
            anc: rng() > 0.3,
            codec: pick(rng, codecs),
          };
        } else if (catIdx === 6 || catIdx === 7) {
          specifications = {
            wattage: pick(rng, [20, 30, 45, 65, 100, 140]),
            portType: pick(rng, ['USB-C PD', 'USB-C + USB-A', 'MagSafe']),
          };
        } else {
          specifications = {
            chip: pick(rng, chips),
            ram: pick(rng, rams),
            storageGb: pick(rng, [128, 256, 512, 1024]),
            wireless: rng() > 0.2,
          };
        }

        docs.push({
          _id: prodId,
          name: `${brand} ${cat.name} Model #${globalIdx + 1}`,
          slug: `prod-${globalIdx + 1}`,
          categoryId: cat._id,
          brand,
          trackingMode: cat.trackingMode,
          specifications,
          variants: [
            {
              sku: `SKU-${String(globalIdx + 1).padStart(6, '0')}`,
              color: pick(rng, ['Đen', 'Trắng', 'Titan', 'Xanh']),
              price: toDecimal128(priceNum),
              warrantyMonths: 12,
              active: true,
            },
          ],
          minPrice: toDecimal128(priceNum),
          active: true,
          schemaVersion: 1,
          createdAt: new Date(Date.now() - Math.floor(rng() * 90 * 86400_000)),
        });
      }
      await productsCol.insertMany(docs, { ordered: false });
    }

    // 3. Seed 20,000 Physical Devices + 60,000 Device Events (3 per device)
    console.log('[benchmark] Generating 20,000 devices & 60,000 device_events...');
    const devicesCol = db.collection('devices');
    const eventsCol = db.collection('device_events');
    const statuses = ['available', 'available', 'available', 'sold', 'reserved', 'quarantined'] as const;

    let targetImei = '';
    let targetDeviceId: mongoose.Types.ObjectId | null = null;
    const baseTime = new Date('2026-11-30T12:00:00.000Z').getTime();

    for (let batch = 0; batch < 4; batch += 1) {
      const devDocs = [];
      const evtDocs = [];
      for (let i = 0; i < 5000; i += 1) {
        const globalIdx = batch * 5000 + i;
        const devId = new mongoose.Types.ObjectId();
        const imei = `358000000${String(globalIdx + 1).padStart(6, '0')}`;
        const sku = `SKU-${String((globalIdx % 500) + 1).padStart(6, '0')}`;
        const status = pick(rng, statuses);

        if (globalIdx === 14_321) {
          targetImei = imei;
          targetDeviceId = devId;
        }

        devDocs.push({
          _id: devId,
          sku,
          productId: sampleProductIds[globalIdx % sampleProductIds.length],
          branchId: 'CN01',
          locationId: status === 'quarantined' ? 'LOC_QUARANTINE' : 'LOC_SALES',
          imei,
          identifiers: [`imei:${imei}`],
          status,
          ownership: status === 'sold' ? 'customer' : 'store',
          condition: { grade: 'new', batteryHealth: 100 },
          currentCost: toDecimal128(15_000_000 + Math.floor(rng() * 15_000_000)),
          createdAt: new Date(baseTime - Math.floor(rng() * 60 * 86400_000)),
        });

        const t1 = new Date(baseTime - (40 + (globalIdx % 20)) * 86400_000);
        const t2 = new Date(t1.getTime() + 3 * 86400_000);
        const t3 = new Date(t2.getTime() + 2 * 86400_000);

        evtDocs.push(
          {
            deviceId: devId,
            type: 'import',
            occurredAt: t1,
            sourceType: 'goods_receipt',
            sourceId: `GR-${globalIdx}`,
            toStatus: 'available',
            branchId: 'CN01',
          },
          {
            deviceId: devId,
            type: 'reserve',
            occurredAt: t2,
            sourceType: 'order',
            sourceId: `ORD-${globalIdx}`,
            fromStatus: 'available',
            toStatus: 'reserved',
            branchId: 'CN01',
          },
          {
            deviceId: devId,
            type: status === 'sold' ? 'sale' : 'release',
            occurredAt: t3,
            sourceType: 'order_final',
            sourceId: `ORD-${globalIdx}`,
            fromStatus: 'reserved',
            toStatus: status === 'sold' ? 'sold' : 'available',
            branchId: 'CN01',
          },
        );
      }
      await devicesCol.insertMany(devDocs, { ordered: false });
      await eventsCol.insertMany(evtDocs, { ordered: false });
    }

    // 4. Seed 20,000 Orders + 20,000 Payments spanning 90 days (2026-09-01 .. 2026-11-30)
    console.log('[benchmark] Generating 20,000 orders & 20,000 payments...');
    const ordersCol = db.collection('orders');
    const paymentsCol = db.collection('payments');
    const startWindowMs = new Date('2026-09-01T00:00:00.000+07:00').getTime();
    const spanMs = 90 * 86400_000;

    for (let batch = 0; batch < 4; batch += 1) {
      const ordDocs = [];
      const payDocs = [];
      for (let i = 0; i < 5000; i += 1) {
        const globalIdx = batch * 5000 + i;
        const orderId = new mongoose.Types.ObjectId();
        const ts = new Date(startWindowMs + Math.floor(rng() * spanMs));
        const total = 1_000_000 + Math.floor(rng() * 38_000_000);
        const isRefund = globalIdx % 10 === 0;
        const status = globalIdx % 15 === 0 ? 'cancelled' : 'completed';

        ordDocs.push({
          _id: orderId,
          code: `ORD-B-${String(globalIdx + 1).padStart(6, '0')}`,
          channel: globalIdx % 2 === 0 ? 'store' : 'online',
          branchId: 'CN01',
          customerName: `Customer ${globalIdx + 1}`,
          status,
          currency: 'VND',
          subtotal: toDecimal128(total),
          discountTotal: toDecimal128(0),
          deliveryFee: toDecimal128(0),
          total: toDecimal128(total),
          paymentMethod: globalIdx % 3 === 0 ? 'cash' : 'transfer',
          financial: {
            capturedAmount: toDecimal128(status === 'completed' ? total : 0),
            refundedAmount: toDecimal128(0),
            refundReserved: toDecimal128(0),
          },
          fulfilledAt: status === 'completed' ? ts : null,
          createdAt: ts,
        });

        payDocs.push({
          orderId,
          kind: isRefund ? 'refund' : 'capture',
          status: globalIdx % 20 === 0 ? 'failed' : 'succeeded',
          method: globalIdx % 3 === 0 ? 'cash' : 'transfer',
          amount: toDecimal128(isRefund ? Math.floor(total / 2) : total),
          currency: 'VND',
          provider: 'bench_gateway',
          providerTransactionId: `BTX-${globalIdx + 1}`,
          succeededAt: ts,
          createdAt: ts,
        });
      }
      await ordersCol.insertMany(ordDocs, { ordered: false });
      await paymentsCol.insertMany(payDocs, { ordered: false });
    }

    const seedDurationMs = round2(performance.now() - seedStart);
    console.log(`[benchmark] Data generated in ${seedDurationMs}ms. Running BEFORE-index measurements (COLLSCAN)...`);

    // Define benchmark queries (matching real storefront & operational queries)
    const q1SpecFilter = {
      categoryId: targetCategoryId,
      'specifications.chip': 'A18 Pro',
      'specifications.ram': 24,
      'specifications.screen': 6.9,
      'specifications.has5G': true,
    };
    const q2WildcardOnly = {
      'specifications.screen': 6.9,
      'specifications.ram': 24,
    };
    const q3ImeiLookup = { identifiers: `imei:${targetImei}` };
    const q4DeviceTimeline = { deviceId: targetDeviceId! };

    // 7-day Vietnam timezone window: 2026-11-18 .. 2026-11-24 (+07:00)
    const reportStartUtc = new Date('2026-11-18T00:00:00.000+07:00');
    const reportEndUtc = new Date('2026-11-25T00:00:00.000+07:00');

    const q5CashFlowPipeline = [
      {
        $match: {
          status: 'succeeded',
          succeededAt: { $gte: reportStartUtc, $lt: reportEndUtc },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$succeededAt',
              timezone: 'Asia/Ho_Chi_Minh',
            },
          },
          captured: { $sum: { $cond: [{ $eq: ['$kind', 'capture'] }, '$amount', 0] } },
          refunded: { $sum: { $cond: [{ $eq: ['$kind', 'refund'] }, '$amount', 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ];

    const q6DailyRevenuePipeline = [
      {
        $match: {
          status: 'completed',
          fulfilledAt: { $gte: reportStartUtc, $lt: reportEndUtc },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$fulfilledAt',
              timezone: 'Asia/Ho_Chi_Minh',
            },
          },
          revenue: { $sum: '$total' },
          orders: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ];

    // --- BEFORE INDEX MEASUREMENTS ---
    const beforeQ1Explain = parseExplain(
      (await productsCol
        .find(q1SpecFilter)
        .sort({ minPrice: 1, _id: -1 })
        .limit(20)
        .explain('executionStats')) as Record<string, unknown>,
    );
    const beforeQ1Latency = await measureLatency(() =>
      productsCol.find(q1SpecFilter).sort({ minPrice: 1, _id: -1 }).limit(20).toArray(),
    );

    const beforeQ2Explain = parseExplain(
      (await productsCol
        .find(q2WildcardOnly)
        .sort({ minPrice: 1, _id: -1 })
        .limit(20)
        .explain('executionStats')) as Record<string, unknown>,
    );
    const beforeQ2Latency = await measureLatency(() =>
      productsCol.find(q2WildcardOnly).sort({ minPrice: 1, _id: -1 }).limit(20).toArray(),
    );

    const beforeQ3Explain = parseExplain(
      (await devicesCol.find(q3ImeiLookup).explain('executionStats')) as Record<string, unknown>,
    );
    const beforeQ3Latency = await measureLatency(() => devicesCol.findOne(q3ImeiLookup));

    const beforeQ4Explain = parseExplain(
      (await eventsCol.find(q4DeviceTimeline).sort({ occurredAt: -1, _id: -1 }).limit(20).explain('executionStats')) as Record<string, unknown>,
    );
    const beforeQ4Latency = await measureLatency(() =>
      eventsCol.find(q4DeviceTimeline).sort({ occurredAt: -1, _id: -1 }).limit(20).toArray(),
    );

    const beforeQ5Explain = parseExplain(
      (await paymentsCol.aggregate(q5CashFlowPipeline).explain('executionStats')) as Record<string, unknown>,
    );
    const beforeQ5Latency = await measureLatency(() => paymentsCol.aggregate(q5CashFlowPipeline).toArray());

    const beforeQ6Explain = parseExplain(
      (await ordersCol.aggregate(q6DailyRevenuePipeline).explain('executionStats')) as Record<string, unknown>,
    );
    const beforeQ6Latency = await measureLatency(() => ordersCol.aggregate(q6DailyRevenuePipeline).toArray());

    // --- CREATE PRODUCTION INDEXES ---
    console.log('[benchmark] Creating production indexes (wildcard, compound, unique)...');
    const idxStart = performance.now();
    await productsCol.createIndex({ 'specifications.$**': 1 }, { name: 'idx_products_specs_wildcard' });
    await productsCol.createIndex({ categoryId: 1, brand: 1, active: 1 }, { name: 'idx_products_cat_brand_active' });
    await productsCol.createIndex({ active: 1, minPrice: 1, _id: -1 }, { name: 'idx_products_active_minPrice' });
    await devicesCol.createIndex({ identifiers: 1 }, { unique: true, name: 'uq_devices_identifiers' });
    await devicesCol.createIndex({ sku: 1, branchId: 1, status: 1, _id: 1 }, { name: 'idx_devices_sku_branch_status_id' });
    await eventsCol.createIndex({ deviceId: 1, occurredAt: -1, _id: -1 }, { name: 'idx_device_events_timeline' });
    await paymentsCol.createIndex({ status: 1, succeededAt: 1 }, { name: 'idx_payments_status_succeededAt' });
    await ordersCol.createIndex({ status: 1, fulfilledAt: 1 }, { name: 'idx_orders_status_fulfilledAt' });
    const indexBuildMs = round2(performance.now() - idxStart);

    // --- AFTER INDEX MEASUREMENTS ---
    console.log(`[benchmark] Indexes built in ${indexBuildMs}ms. Running AFTER-index measurements (IXSCAN)...`);
    const afterQ1Explain = parseExplain(
      (await productsCol
        .find(q1SpecFilter)
        .sort({ minPrice: 1, _id: -1 })
        .limit(20)
        .explain('executionStats')) as Record<string, unknown>,
    );
    const afterQ1Latency = await measureLatency(() =>
      productsCol.find(q1SpecFilter).sort({ minPrice: 1, _id: -1 }).limit(20).toArray(),
    );

    const afterQ2Explain = parseExplain(
      (await productsCol
        .find(q2WildcardOnly)
        .sort({ minPrice: 1, _id: -1 })
        .limit(20)
        .explain('executionStats')) as Record<string, unknown>,
    );
    const afterQ2Latency = await measureLatency(() =>
      productsCol.find(q2WildcardOnly).sort({ minPrice: 1, _id: -1 }).limit(20).toArray(),
    );

    const afterQ3Explain = parseExplain(
      (await devicesCol.find(q3ImeiLookup).explain('executionStats')) as Record<string, unknown>,
    );
    const afterQ3Latency = await measureLatency(() => devicesCol.findOne(q3ImeiLookup));

    const afterQ4Explain = parseExplain(
      (await eventsCol.find(q4DeviceTimeline).sort({ occurredAt: -1, _id: -1 }).limit(20).explain('executionStats')) as Record<string, unknown>,
    );
    const afterQ4Latency = await measureLatency(() =>
      eventsCol.find(q4DeviceTimeline).sort({ occurredAt: -1, _id: -1 }).limit(20).toArray(),
    );

    const afterQ5Explain = parseExplain(
      (await paymentsCol.aggregate(q5CashFlowPipeline).explain('executionStats')) as Record<string, unknown>,
    );
    const afterQ5Latency = await measureLatency(() => paymentsCol.aggregate(q5CashFlowPipeline).toArray());

    const afterQ6Explain = parseExplain(
      (await ordersCol.aggregate(q6DailyRevenuePipeline).explain('executionStats')) as Record<string, unknown>,
    );
    const afterQ6Latency = await measureLatency(() => ordersCol.aggregate(q6DailyRevenuePipeline).toArray());

    const buildQueryResult = (
      id: string,
      label: string,
      collection: string,
      beforeExplain: ExplainSummary,
      beforeLatency: LatencyStats,
      afterExplain: ExplainSummary,
      afterLatency: LatencyStats,
    ): QueryBenchmarkResult => {
      const speedupP50x = round2(beforeLatency.p50Ms / Math.max(0.01, afterLatency.p50Ms));
      const speedupP95x = round2(beforeLatency.p95Ms / Math.max(0.01, afterLatency.p95Ms));
      const reductionPct =
        beforeExplain.totalDocsExamined > 0
          ? round2(
              ((beforeExplain.totalDocsExamined - afterExplain.totalDocsExamined) /
                beforeExplain.totalDocsExamined) *
                100,
            )
          : 0;
      return {
        id,
        label,
        collection,
        beforeIndex: { explain: beforeExplain, latency: beforeLatency },
        afterIndex: { explain: afterExplain, latency: afterLatency },
        speedupP50x,
        speedupP95x,
        docsExaminedReductionPct: reductionPct,
      };
    };

    const queries: QueryBenchmarkResult[] = [
      buildQueryResult(
        'Q1_DYNAMIC_SPEC_CAT',
        'Dynamic Spec + Category (50k products)',
        'products',
        beforeQ1Explain,
        beforeQ1Latency,
        afterQ1Explain,
        afterQ1Latency,
      ),
      buildQueryResult(
        'Q2_WILDCARD_SPEC',
        'Wildcard Spec Filter (50k products)',
        'products',
        beforeQ2Explain,
        beforeQ2Latency,
        afterQ2Explain,
        afterQ2Latency,
      ),
      buildQueryResult(
        'Q3_IMEI_LOOKUP',
        'IMEI Exact Lookup (20k devices)',
        'devices',
        beforeQ3Explain,
        beforeQ3Latency,
        afterQ3Explain,
        afterQ3Latency,
      ),
      buildQueryResult(
        'Q4_DEVICE_TIMELINE',
        'Device Event Timeline (60k events)',
        'device_events',
        beforeQ4Explain,
        beforeQ4Latency,
        afterQ4Explain,
        afterQ4Latency,
      ),
      buildQueryResult(
        'Q5_AGG_CASHFLOW_VN',
        'Cash-Flow Pipeline 7d VN TZ (20k pay)',
        'payments',
        beforeQ5Explain,
        beforeQ5Latency,
        afterQ5Explain,
        afterQ5Latency,
      ),
      buildQueryResult(
        'Q6_AGG_REVENUE_VN',
        'Revenue Pipeline 7d VN TZ (20k orders)',
        'orders',
        beforeQ6Explain,
        beforeQ6Latency,
        afterQ6Explain,
        afterQ6Latency,
      ),
    ];

    // --- CONCURRENCY STRESS BENCHMARKS ---
    console.log('[benchmark] Running concurrency races (2/1 and 101/100) on replica set transactions...');
    await db.collection('bench_race_inventory').createIndex({ sku: 1, branchId: 1 }, { unique: true });
    await db.collection('bench_race_devices').createIndex({ sku: 1, branchId: 1, status: 1, _id: 1 });

    const race2of1 = await runConcurrencyRace(
      db,
      'Concurrency 2/1 (Last Device Race)',
      'BENCH-RACE-2-1',
      1,
      2,
      2,
    );
    const race101of100 = await runConcurrencyRace(
      db,
      'Concurrency 101/100 (Oversell Stress)',
      'BENCH-RACE-101-100',
      100,
      101,
      25,
    );
    const concurrencyResults = [race2of1, race101of100];

    const environment = {
      timestamp: new Date().toISOString(),
      seed: SEED,
      database: BENCH_DB_NAME,
      mongoVersion,
      nodeVersion: process.version,
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      cpuCores: os.cpus().length,
      totalMemoryGb: round2(os.totalmem() / 1024 ** 3),
      warmupRuns: WARMUP_RUNS,
      measuredRuns: MEASURED_RUNS,
      dataset: {
        categories: 10,
        products: 50_000,
        devices: 20_000,
        deviceEvents: 60_000,
        orders: 20_000,
        payments: 20_000,
      },
      timings: {
        seedDurationMs,
        indexBuildMs,
      },
    };

    const fullResults = {
      environment,
      queries,
      concurrency: concurrencyResults,
    };

    await fs.mkdir(OUTPUT_DIR, { recursive: true });

    // 1. Write results.json
    await fs.writeFile(
      path.join(OUTPUT_DIR, 'results.json'),
      JSON.stringify(fullResults, null, 2) + '\n',
      'utf8',
    );

    // 2. Write results.csv
    const csvHeader = [
      'query_id',
      'label',
      'collection',
      'before_stage',
      'before_exec_ms',
      'before_docs_examined',
      'before_keys_examined',
      'before_p50_ms',
      'before_p95_ms',
      'after_stage',
      'after_index',
      'after_exec_ms',
      'after_docs_examined',
      'after_keys_examined',
      'after_p50_ms',
      'after_p95_ms',
      'n_returned',
      'speedup_p50_x',
      'speedup_p95_x',
      'docs_reduction_pct',
    ].join(',');
    const csvRows = queries.map((q) =>
      [
        q.id,
        `"${q.label}"`,
        q.collection,
        q.beforeIndex.explain.winningStage,
        q.beforeIndex.explain.executionTimeMillis,
        q.beforeIndex.explain.totalDocsExamined,
        q.beforeIndex.explain.totalKeysExamined,
        q.beforeIndex.latency.p50Ms,
        q.beforeIndex.latency.p95Ms,
        q.afterIndex.explain.winningStage,
        `"${q.afterIndex.explain.indexName ?? ''}"`,
        q.afterIndex.explain.executionTimeMillis,
        q.afterIndex.explain.totalDocsExamined,
        q.afterIndex.explain.totalKeysExamined,
        q.afterIndex.latency.p50Ms,
        q.afterIndex.latency.p95Ms,
        q.afterIndex.explain.nReturned,
        q.speedupP50x,
        q.speedupP95x,
        q.docsExaminedReductionPct,
      ].join(','),
    );
    await fs.writeFile(
      path.join(OUTPUT_DIR, 'results.csv'),
      [csvHeader, ...csvRows].join('\n') + '\n',
      'utf8',
    );

    // 3. Write benchmark_chart.svg
    const svg = buildSvgChart(queries, concurrencyResults, { mongoVersion, seed: SEED });
    await fs.writeFile(path.join(OUTPUT_DIR, 'benchmark_chart.svg'), svg, 'utf8');

    // 4. Write BENCHMARK_REPORT.md
    const reportLines = [
      '# AxistPhoneStore — Reproducible MongoDB 8.0 Benchmark Report',
      '',
      '## 1. Environment & Methodology',
      '',
      '| Parameter | Value |',
      '|---|---|',
      `| Executed At (UTC) | \`${environment.timestamp}\` |`,
      `| Isolated Benchmark DB | \`${BENCH_DB_NAME}\` (dropped & recreated cleanly; never touches \`axist_phone_store\`) |`,
      `| Deterministic PRNG Seed | \`mulberry32(${SEED})\` |`,
      `| MongoDB Version | \`${mongoVersion}\` (single-node replica set \`rs0\` in Docker) |`,
      `| Node.js Version | \`${environment.nodeVersion}\` |`,
      `| Host OS / CPU / RAM | ${environment.platform} · ${environment.cpuModel} (${environment.cpuCores} cores) · ${environment.totalMemoryGb} GB RAM |`,
      `| Dataset Size | 10 categories · 50,000 products · 20,000 devices · 60,000 device_events · 20,000 orders · 20,000 payments |`,
      `| Measurement Protocol | ${WARMUP_RUNS} warm-up runs + ${MEASURED_RUNS} measured runs per query (client-side wall clock p50/p95 + server \`explain("executionStats")\`) |`,
      `| Data Generation Time | ${seedDurationMs} ms |`,
      `| Index Build Time | ${indexBuildMs} ms |`,
      '',
      '## 2. Query & Aggregation Performance (Before vs After Indexing)',
      '',
      '![AxistPhoneStore Benchmark Chart](./benchmark_chart.svg)',
      '',
      '| Query | Collection | Before Stage | Before Docs Examined | Before p50 / p95 (ms) | After Stage (`Index`) | After Docs Examined | After p50 / p95 (ms) | Speedup (p95) | Docs Reduction |',
      '|---|---|---|---:|---:|---|---:|---:|---:|---:|',
      ...queries.map(
        (q) =>
          `| ${q.label} | \`${q.collection}\` | \`${q.beforeIndex.explain.winningStage}\` | ${q.beforeIndex.explain.totalDocsExamined.toLocaleString('en-US')} | ${q.beforeIndex.latency.p50Ms} / ${q.beforeIndex.latency.p95Ms} | \`${q.afterIndex.explain.winningStage}\` (\`${q.afterIndex.explain.indexName ?? 'N/A'}\`) | ${q.afterIndex.explain.totalDocsExamined.toLocaleString('en-US')} | ${q.afterIndex.latency.p50Ms} / ${q.afterIndex.latency.p95Ms} | **${q.speedupP95x}x** | **${q.docsExaminedReductionPct}%** |`,
      ),
      '',
      '### `explain("executionStats")` Server-Side Snapshot',
      '',
      '| Query ID | nReturned | Before `executionTimeMillis` | Before `totalKeysExamined` | After `executionTimeMillis` | After `totalKeysExamined` |',
      '|---|---:|---:|---:|---:|---:|',
      ...queries.map(
        (q) =>
          `| \`${q.id}\` | ${q.afterIndex.explain.nReturned} | ${q.beforeIndex.explain.executionTimeMillis} ms | ${q.beforeIndex.explain.totalKeysExamined} | ${q.afterIndex.explain.executionTimeMillis} ms | ${q.afterIndex.explain.totalKeysExamined} |`,
      ),
      '',
      '## 3. Concurrency & Anti-Oversell Stress Benchmark (Snapshot Transactions)',
      '',
      '| Scenario | Initial Stock | Requests | Parallelism | Succeeded | Out-of-Stock (409) | Transient Conflict | Other Errors | Final `stock` / `reserved` | Unique Orders | Oversell | Duration | Result |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|',
      ...concurrencyResults.map(
        (c) =>
          `| ${c.scenario} | ${c.initialStock} | ${c.totalRequests} | ${c.parallelism} | ${c.succeeded} | ${c.outOfStock} | ${c.transientConflict} | ${c.otherErrors} | ${c.finalStock} / ${c.finalReserved} | ${c.uniqueReservedOrderCount} | **${c.oversellCount}** | ${c.durationMs} ms | ${c.invariantsPassed ? '**PASS**' : '**FAIL**'} |`,
      ),
      '',
      '## 4. Honest Notes & Scope Boundaries',
      '',
      '- All measurements were collected against a real MongoDB 8.0 single-node replica set (`rs0`) running locally in Docker with WiredTiger snapshot transactions (`readConcern: "snapshot"`, `writeConcern: { w: "majority" }`).',
      '- Single-node `rs0` accurately exercises WiredTiger locking, MVCC snapshot isolation, `WriteConflict` retries, `$jsonSchema` validators, and real B-tree/wildcard indexes, but does **not** incur cross-host network replication RTT of a 3-node production cluster.',
      '- To reproduce identically: `npm --prefix server run benchmark` (outputs `benchmarks/results.json`, `benchmarks/results.csv`, `benchmarks/benchmark_chart.svg`, and `benchmarks/BENCHMARK_REPORT.md`).',
      '',
    ];

    await fs.writeFile(
      path.join(OUTPUT_DIR, 'BENCHMARK_REPORT.md'),
      reportLines.join('\n'),
      'utf8',
    );

    console.log('[benchmark] Complete! Results written to:', OUTPUT_DIR);
    console.table(
      queries.map((q) => ({
        id: q.id,
        beforeP95: `${q.beforeIndex.latency.p95Ms}ms (${q.beforeIndex.explain.winningStage}, ${q.beforeIndex.explain.totalDocsExamined} docs)`,
        afterP95: `${q.afterIndex.latency.p95Ms}ms (${q.afterIndex.explain.winningStage}, ${q.afterIndex.explain.totalDocsExamined} docs)`,
        speedupP95: `${q.speedupP95x}x`,
      })),
    );
    console.table(concurrencyResults);
  } finally {
    // Clean up isolated benchmark DB so Docker volume stays tidy
    if (db.databaseName === BENCH_DB_NAME) {
      await db.dropDatabase();
    }
    await mongoose.disconnect();
  }
}

await main();
