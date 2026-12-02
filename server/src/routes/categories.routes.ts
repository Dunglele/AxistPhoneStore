import { Router } from 'express';
import {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deactivateCategory,
} from '../controllers/categories.controller.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';

const router = Router();

router.get('/', listCategories);
router.get('/:id', getCategory);
router.post('/', requireToken, requirePermission('categories:write'), createCategory);
router.patch('/:id', requireToken, requirePermission('categories:write'), updateCategory);
router.delete('/:id', requireToken, requirePermission('categories:write'), deactivateCategory);

export default router;
