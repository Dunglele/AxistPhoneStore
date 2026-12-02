import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { optionalToken, requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import {
  createPromotion,
  listPromotions,
  updatePromotion,
} from '../services/promotions.service.js';
import type {
  CreatePromotionInput,
  UpdatePromotionInput,
} from '../services/promotions.service.js';

const router = Router();

router.get('/', optionalToken, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = req.user ? req.query : { ...req.query, active: 'true' };
    const result = await listPromotions(query);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireToken,
  requirePermission('promotions:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await createPromotion(
        req.body as CreatePromotionInput,
        req.user!,
        req.requestId,
      );
      res.status(201).json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/:id',
  requireToken,
  requirePermission('promotions:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const dto = await updatePromotion(
        String(req.params.id),
        req.body as UpdatePromotionInput,
        req.user!,
        req.requestId,
      );
      res.json({ data: dto });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
