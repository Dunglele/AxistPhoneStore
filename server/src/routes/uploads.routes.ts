import express, { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireToken } from '../middlewares/requireToken.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { getCloudinaryStatus, uploadImageToCloudinary } from '../services/cloudinary.service.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError } from '../contracts/types.js';

const router = Router();

const rawImageParser = express.raw({
  type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
  limit: '8mb',
});

router.get('/status', requireToken, (_req: Request, res: Response) => {
  res.status(200).json({ data: getCloudinaryStatus() });
});

router.post(
  '/image',
  requireToken,
  requirePermission(['products:write', 'categories:write', 'users:manage']),
  rawImageParser,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!Buffer.isBuffer(req.body)) {
        throw new AppError(
          422,
          'INVALID_IMAGE_PAYLOAD',
          'Vui lòng gửi dữ liệu ảnh nhị phân với Content-Type hợp lệ (image/jpeg, image/png, image/webp, image/gif, image/avif).',
        );
      }

      const contentType = req.header('content-type') || 'image/jpeg';
      const folderParam = typeof req.query.folder === 'string' ? req.query.folder.trim() : 'products';

      const result = await uploadImageToCloudinary(req.body, contentType, folderParam);

      await writeAuditLog({
        actorId: req.user?._id,
        action: 'media.upload',
        targetType: 'media',
        targetId: result.publicId,
        requestId: req.requestId,
        changedFields: {
          provider: result.provider,
          folder: folderParam,
          bytes: result.bytes,
          url: result.url,
        },
      });

      res.status(201).json({ data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
