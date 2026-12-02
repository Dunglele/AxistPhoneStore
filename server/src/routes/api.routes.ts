import { Router } from 'express';
import { getHealthCheck } from '../controllers/api.controller.js';
import { listSkus } from '../controllers/products.controller.js';
import authRoutes from './auth.routes.js';
import categoriesRoutes from './categories.routes.js';
import productsRoutes from './products.routes.js';
import usersRoutes from './users.routes.js';
import customersRoutes from './customers.routes.js';
import masterRoutes from './master.routes.js';
import purchasingRoutes from './purchasing.routes.js';
import inventoryRoutes from './inventory.routes.js';
import ordersRoutes from './orders.routes.js';
import paymentsRoutes from './payments.routes.js';
import shiftsRoutes from './shifts.routes.js';
import promotionsRoutes from './promotions.routes.js';
import warrantiesRoutes from './warranties.routes.js';
import tradeinsRoutes from './tradeins.routes.js';
import returnsRoutes from './returns.routes.js';
import shipmentsRoutes from './shipments.routes.js';
import stockcountsRoutes from './stockcounts.routes.js';
import reportsRoutes from './reports.routes.js';
import uploadsRoutes from './uploads.routes.js';
import seoRoutes from './seo.routes.js';

const router = Router();

// Public health check
router.get('/health', getHealthCheck);

// Authentication routes
router.use('/auth', authRoutes);

// G5: Catalog & dynamic schema routes
router.use('/categories', categoriesRoutes);
router.use('/products', productsRoutes);
router.get('/skus', listSkus);

// G5: Users, Customers & Master data
router.use('/users', usersRoutes);
router.use('/customers', customersRoutes);
router.use('/', masterRoutes); // /branches, /locations, /suppliers

// G6: Purchasing, Inventory/Devices, Orders, Payments/Refunds, Shifts, Promotions
router.use('/', purchasingRoutes); // /purchase-orders, /goods-receipts
router.use('/', inventoryRoutes); // /inventory, /devices
router.use('/orders', ordersRoutes);
router.use('/', paymentsRoutes); // /payments, /refunds
router.use('/shifts', shiftsRoutes);
router.use('/promotions', promotionsRoutes);

// G7 & G8: Warranties, Trade-Ins, Returns, Shipments/COD, Stock Counts, Aggregation Reports
router.use('/warranties', warrantiesRoutes);
router.use('/trade-ins', tradeinsRoutes);
router.use('/returns', returnsRoutes);
router.use('/', shipmentsRoutes); // /shipments, /shipping/events
router.use('/stock-counts', stockcountsRoutes);
router.use('/reports', reportsRoutes);
router.use('/uploads', uploadsRoutes);
router.use('/seo', seoRoutes);

export default router;
