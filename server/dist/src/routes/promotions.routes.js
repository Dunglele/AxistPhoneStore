import { Router } from 'express';
import { optionalToken, requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { createPromotion, listPromotions, updatePromotion, } from '../services/promotions.service.js';
const router = Router();
router.get('/', optionalToken, async (req, res, next) => {
    try {
        const query = req.user ? req.query : { ...req.query, active: 'true' };
        const result = await listPromotions(query);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
router.post('/', requireToken, requirePermission('promotions:manage'), async (req, res, next) => {
    try {
        const dto = await createPromotion(req.body, req.user, req.requestId);
        res.status(201).json({ data: dto });
    }
    catch (err) {
        next(err);
    }
});
router.patch('/:id', requireToken, requirePermission('promotions:manage'), async (req, res, next) => {
    try {
        const dto = await updatePromotion(String(req.params.id), req.body, req.user, req.requestId);
        res.json({ data: dto });
    }
    catch (err) {
        next(err);
    }
});
export default router;
