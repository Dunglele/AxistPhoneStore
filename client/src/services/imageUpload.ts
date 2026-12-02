import axios from 'axios';
import { api, parseApiError } from '../api/client';

export interface UploadedImageResult {
  url: string;
  provider: 'cloudinary' | 'local-compressed';
  originalName: string;
  sizeBytes: number;
}

export interface UploadProviderStatus {
  configured: boolean;
  provider: 'cloudinary' | 'local';
  mode: 'signed-backend' | 'unsigned-client' | 'local';
  cloudName?: string;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const MAX_RAW_FILE_BYTES = 8 * 1024 * 1024; // 8 MB raw file input cap
const MAX_LOCAL_DIMENSION = 960;

let cachedStatus: UploadProviderStatus | null = null;

export function isCloudinaryConfigured(): boolean {
  if (cachedStatus?.configured) return true;
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
  return Boolean(cloudName && uploadPreset);
}

export async function fetchUploadStatus(): Promise<UploadProviderStatus> {
  if (cachedStatus) return cachedStatus;

  try {
    const { data } = await api.get('/uploads/status');
    if (data?.data?.configured) {
      cachedStatus = {
        configured: true,
        provider: 'cloudinary',
        mode: 'signed-backend',
        cloudName: data.data.cloudName,
      };
      return cachedStatus;
    }
  } catch {
    // Ignore status probe errors and check client-side unsigned preset below
  }

  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
  if (cloudName && uploadPreset) {
    cachedStatus = {
      configured: true,
      provider: 'cloudinary',
      mode: 'unsigned-client',
      cloudName,
    };
    return cachedStatus;
  }

  return {
    configured: false,
    provider: 'local',
    mode: 'local',
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Không thể đọc dữ liệu ảnh.'));
    };
    reader.onerror = () => reject(new Error('Lỗi đọc tệp ảnh từ thiết bị.'));
    reader.readAsDataURL(file);
  });
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(
          1,
          MAX_LOCAL_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
        );
        const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
        const height = Math.max(1, Math.round((img.naturalHeight || 800) * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          void readFileAsDataUrl(file).then(resolve).catch(reject);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outputType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outputType, 0.82);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Không thể nén ảnh.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      void readFileAsDataUrl(file).then(resolve).catch(reject);
    };
    img.src = objectUrl;
  });
}

/**
 * Uploads an image with priority:
 * 1. Backend Signed Cloudinary Upload (`POST /api/uploads/image`, backed by server/.env CLOUDINARY_URL)
 * 2. Client Unsigned Cloudinary Preset (if VITE_CLOUDINARY_* configured)
 * 3. Lightweight local `<canvas>` compression fallback when Cloudinary is not configured.
 */
export async function uploadProductImage(
  file: File,
  folder: 'products' | 'hero' | 'general' = 'products',
): Promise<UploadedImageResult> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Định dạng ảnh không hỗ trợ. Vui lòng chọn JPG, PNG, WebP, GIF hoặc AVIF.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Dung lượng ảnh vượt quá 8MB. Vui lòng chọn ảnh nhẹ hơn.');
  }

  // 1. Try Signed Backend Cloudinary Upload first (uses server/.env CLOUDINARY_URL securely)
  try {
    const { data } = await api.post(`/uploads/image?folder=${encodeURIComponent(folder)}`, file, {
      headers: { 'Content-Type': file.type },
    });
    const uploadedUrl = data?.data?.url;
    if (typeof uploadedUrl === 'string' && uploadedUrl.startsWith('http')) {
      return {
        url: uploadedUrl,
        provider: 'cloudinary',
        originalName: file.name,
        sizeBytes: Number(data?.data?.bytes ?? file.size),
      };
    }
  } catch (err) {
    // Only fall back when backend explicitly reports Cloudinary is not configured (503)
    const isNotConfigured =
      axios.isAxiosError(err) &&
      (err.response?.status === 503 ||
        (err.response?.data as { code?: string } | undefined)?.code === 'CLOUDINARY_NOT_CONFIGURED');
    if (!isNotConfigured) {
      throw new Error(parseApiError(err).message);
    }
  }

  // 2. Fallback to optional client unsigned Cloudinary preset
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
  const clientFolder =
    import.meta.env.VITE_CLOUDINARY_FOLDER?.trim() || `axist-phone-store/${folder}`;

  if (cloudName && uploadPreset) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', clientFolder);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
      {
        method: 'POST',
        body: formData,
      },
    );

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = (await response.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) detail = errJson.error.message;
      } catch {
        // Ignore parse error
      }
      throw new Error(`Tải ảnh lên Cloudinary thất bại: ${detail}`);
    }

    const data = (await response.json()) as { secure_url?: string; bytes?: number };
    if (!data.secure_url) {
      throw new Error('Cloudinary không trả về đường dẫn secure_url hợp lệ.');
    }

    return {
      url: data.secure_url,
      provider: 'cloudinary',
      originalName: file.name,
      sizeBytes: data.bytes ?? file.size,
    };
  }

  // 3. Final fallback: local compressed Data URL
  const dataUrl = await compressImageToDataUrl(file);
  return {
    url: dataUrl,
    provider: 'local-compressed',
    originalName: file.name,
    sizeBytes: Math.round((dataUrl.length * 3) / 4),
  };
}
