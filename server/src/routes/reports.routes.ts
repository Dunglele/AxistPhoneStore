import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { getCashFlowReport, getSummaryReport } from '../services/reports.service.js';

const router = Router();

router.get(
  '/summary',
  requireToken,
  requirePermission('reports:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getSummaryReport(
        {
          startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
          endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
          date: typeof req.query.date === 'string' ? req.query.date : undefined,
          branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
        },
        req.user!,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/cash-flow',
  requireToken,
  requirePermission('reports:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getCashFlowReport({
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        date: typeof req.query.date === 'string' ? req.query.date : undefined,
        branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      });
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
