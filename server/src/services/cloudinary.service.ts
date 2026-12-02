import crypto from 'node:crypto';
import { AppError } from '../contracts/types.js';

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  bytes: number;
  width?: number;
  height?: number;
  format?: string;
  provider: 'cloudinary';
}

const ALLOWED_FOLDERS: Record<string, string> = {
  products: 'axist-phone-store/products',
  hero: 'axist-phone-store/hero',
  general: 'axist-phone-store/general',
};

const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export function parseCloudinaryCredentials(): CloudinaryCredentials | null {
  const rawUrl = process.env.CLOUDINARY_URL?.trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'cloudinary:') {
        const apiKey = decodeURIComponent(parsed.username);
        const apiSecret = decodeURIComponent(parsed.password);
        const cloudName = decodeURIComponent(parsed.hostname);
        if (cloudName && apiKey && apiSecret) {
          return { cloudName, apiKey, apiSecret };
        }
      }
    } catch {
      // Fallback to individual env vars below
    }
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret };
  }

  return null;
}

export function getCloudinaryStatus(): {
  configured: boolean;
  provider: 'cloudinary' | 'local';
  cloudName?: string;
} {
  const creds = parseCloudinaryCredentials();
  if (!creds) {
    return { configured: false, provider: 'local' };
  }
  return {
    configured: true,
    provider: 'cloudinary',
    cloudName: creds.cloudName,
  };
}

export function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sorted}${apiSecret}`).digest('hex');
}

export async function uploadImageToCloudinary(
  buffer: Buffer,
  mimeType: string,
  folderKey = 'products',
): Promise<CloudinaryUploadResult> {
  const creds = parseCloudinaryCredentials();
  if (!creds) {
    throw new AppError(
      503,
      'CLOUDINARY_NOT_CONFIGURED',
      'Máy chủ chưa cấu hình CLOUDINARY_URL trong server/.env.',
    );
  }

  const normalizedMime = mimeType.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_MIMES.has(normalizedMime)) {
    throw new AppError(
      422,
      'INVALID_IMAGE_TYPE',
      'Định dạng ảnh không hỗ trợ. Chỉ chấp nhận JPG, PNG, WebP, GIF hoặc AVIF.',
    );
  }

  if (!buffer || buffer.length === 0) {
    throw new AppError(422, 'EMPTY_IMAGE', 'Tệp ảnh trống.');
  }
  if (buffer.length > 8 * 1024 * 1024) {
    throw new AppError(422, 'IMAGE_TOO_LARGE', 'Dung lượng ảnh tối đa là 8MB.');
  }

  const folder = ALLOWED_FOLDERS[folderKey] ?? ALLOWED_FOLDERS.products;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ folder, timestamp }, creds.apiSecret);

  const ext = normalizedMime.split('/')[1] === 'jpeg' ? 'jpg' : normalizedMime.split('/')[1] || 'png';
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: normalizedMime });
  formData.append('file', blob, `upload-${timestamp}.${ext}`);
  formData.append('api_key', creds.apiKey);
  formData.append('timestamp', String(timestamp));
  formData.append('folder', folder);
  formData.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(creds.cloudName)}/image/upload`;
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) detail = errBody.error.message;
    } catch {
      // Ignore parse error
    }
    throw new AppError(502, 'CLOUDINARY_UPLOAD_FAILED', `Tải ảnh lên Cloudinary thất bại: ${detail}`);
  }

  const payload = (await response.json()) as {
    secure_url?: string;
    public_id?: string;
    bytes?: number;
    width?: number;
    height?: number;
    format?: string;
  };

  if (!payload.secure_url || !payload.public_id) {
    throw new AppError(502, 'CLOUDINARY_INVALID_RESPONSE', 'Cloudinary không trả về secure_url hợp lệ.');
  }

  return {
    url: payload.secure_url,
    publicId: payload.public_id,
    bytes: payload.bytes ?? buffer.length,
    width: payload.width,
    height: payload.height,
    format: payload.format,
    provider: 'cloudinary',
  };
}
