import { Router } from 'express';
import { loginLimit } from '../config/loginLimit.js';
import { signup, login, getMe, logout } from '../controllers/auth.controller.js';
import { requireToken } from '../middlewares/requireToken.js';

const router = Router();
router.post('/signup', loginLimit, signup);
router.post('/login', loginLimit, login);
router.get('/me', requireToken, getMe);
router.post('/logout', logout);
export default router;
