import { Router } from 'express';
import {
  getRobotsTxt,
  getSeoAudit,
  getSeoConfig,
  getSitemapXml,
  updateSeoConfig,
} from '../controllers/seo.controller.js';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';

const router = Router();

// Public SEO config & technical SEO endpoints
router.get('/config', getSeoConfig);
router.get('/sitemap.xml', getSitemapXml);
router.get('/robots.txt', getRobotsTxt);

// Admin SEO management & live audit
router.patch(
  '/config',
  requireToken,
  requirePermission(['products:write', 'categories:write', 'users:manage']),
  updateSeoConfig,
);
router.get(
  '/audit',
  requireToken,
  requirePermission(['products:write', 'categories:write', 'users:manage', 'dashboard:view']),
  getSeoAudit,
);

export default router;
