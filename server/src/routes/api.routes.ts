import { Router } from 'express';
import { getHealthCheck, getUsers } from '../controllers/api.controller.js';
import authRoutes from './auth.routes.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requireRole } from '../middlewares/requireRole.js';

const router = Router();

// Authentication routes
router.use('/auth', authRoutes);

// Public health check
router.get('/health', getHealthCheck);

// Protected administrative routes
router.get('/users', requireToken, requireRole('admin'), getUsers);

export default router;
