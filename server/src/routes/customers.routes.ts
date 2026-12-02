import { Router } from 'express';
import {
  listCustomers,
  getCustomer,
  createCustomer,
  updateCustomer,
} from '../controllers/customers.controller.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';

const router = Router();

router.get('/', requireToken, requirePermission('customers:read'), listCustomers);
router.get('/:id', requireToken, getCustomer);
router.post('/', requireToken, requirePermission('customers:write'), createCustomer);
router.patch('/:id', requireToken, updateCustomer);

export default router;
