import { Router } from 'express';
import { loginLimit } from '../config/loginLimit.js';
import {
  signup,
  login,
  getMe,
  logout,
  getMyProfile,
  patchMyProfile,
  changeMyPassword,
  logoutAll,
  listMySavedProducts,
  saveProductForMe,
  unsaveProductForMe,
  lookupDeviceWarrantyForMe,
} from '../controllers/auth.controller.js';
import { requireToken } from '../middlewares/requireToken.js';

const router = Router();
router.post('/signup', loginLimit, signup);
router.post('/login', loginLimit, login);
router.get('/me', requireToken, getMe);
router.post('/logout', logout);

// Post-login self-service account endpoints
router.get('/profile', requireToken, getMyProfile);
router.patch('/profile', requireToken, patchMyProfile);
router.post('/change-password', requireToken, changeMyPassword);
router.post('/logout-all', requireToken, logoutAll);
router.get('/saved-products', requireToken, listMySavedProducts);
router.post('/saved-products/:productId', requireToken, saveProductForMe);
router.delete('/saved-products/:productId', requireToken, unsaveProductForMe);
router.get('/imeis/lookup', requireToken, lookupDeviceWarrantyForMe);

export default router;
