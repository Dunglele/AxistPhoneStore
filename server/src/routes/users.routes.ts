import { Router } from 'express';
import { listUsers, createUser, updateUser } from '../controllers/users.controller.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';

const router = Router();

router.use(requireToken, requirePermission('users:manage'));

router.get('/', listUsers);
router.post('/', createUser);
router.patch('/:id', updateUser);

export default router;
