import { Router } from 'express';
import {
  listBranches,
  listLocations,
  listSuppliers,
  createSupplier,
  updateSupplier,
} from '../controllers/master.controller.js';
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

export default router;
