import { Router } from 'express';
import {
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deactivateProduct,
} from '../controllers/products.controller.js';
import { optionalToken, requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';

const router = Router();

router.get('/', optionalToken, listProducts);
router.get('/:id', optionalToken, getProduct);
router.post('/', requireToken, requirePermission('products:write'), createProduct);
router.patch('/:id', requireToken, requirePermission('products:write'), updateProduct);
router.delete('/:id', requireToken, requirePermission('products:write'), deactivateProduct);

export default router;
