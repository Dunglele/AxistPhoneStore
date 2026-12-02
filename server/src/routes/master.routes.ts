import { Router } from 'express';
import {
  listBranches,
  listLocations,
  listSuppliers,
  createSupplier,
  updateSupplier,
  listAuditLogs,
  getHeroCarouselConfig,
  updateHeroCarouselConfig,
} from '../controllers/master.controller.js';
import {
  getStorefrontShelvesConfig,
  updateStorefrontShelvesConfig,
} from '../controllers/storefrontShelves.controller.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';

const router = Router();

router.get('/branches', listBranches);
router.get('/locations', requireToken, listLocations);
router.get(
  '/suppliers',
  requireToken,
  requirePermission(['purchasing:create', 'purchasing:approve', 'inventory:read']),
  listSuppliers,
);
router.post('/suppliers', requireToken, requirePermission('purchasing:create'), createSupplier);
router.patch(
  '/suppliers/:id',
  requireToken,
  requirePermission(['purchasing:create', 'purchasing:approve']),
  updateSupplier,
);
router.get(
  '/audit-logs',
  requireToken,
  requirePermission(['users:manage', 'reports:cost']),
  listAuditLogs,
);
router.get('/storefront/hero', getHeroCarouselConfig);
router.patch(
  '/storefront/hero',
  requireToken,
  requirePermission(['products:write', 'categories:write', 'users:manage']),
  updateHeroCarouselConfig,
);
router.get('/storefront/shelves', getStorefrontShelvesConfig);
router.patch(
  '/storefront/shelves',
  requireToken,
  requirePermission(['products:write', 'categories:write', 'users:manage']),
  updateStorefrontShelvesConfig,
);

export default router;
