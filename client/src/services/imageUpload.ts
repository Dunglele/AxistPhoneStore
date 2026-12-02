export interface UploadedImageResult {
  url: string;
  provider: 'cloudinary' | 'local-compressed';
  originalName: string;
  sizeBytes: number;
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

export function isCloudinaryConfigured(): boolean {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
  return Boolean(cloudName && uploadPreset);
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
 * Upload product image with automatic Cloudinary integration when configured:
 * - If VITE_CLOUDINARY_CLOUD_NAME + VITE_CLOUDINARY_UPLOAD_PRESET are present -> uploads directly to Cloudinary and returns `secure_url`.
 * - Otherwise -> resizes/compresses cleanly into a lightweight Data URL so saving to MongoDB works immediately until Cloudinary is connected.
 */
export async function uploadProductImage(file: File): Promise<UploadedImageResult> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Định dạng ảnh không hỗ trợ. Vui lòng chọn JPG, PNG, WebP, GIF hoặc AVIF.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Dung lượng ảnh vượt quá 8MB. Vui lòng chọn ảnh nhẹ hơn.');
  }

  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
  const folder = import.meta.env.VITE_CLOUDINARY_FOLDER?.trim() || 'axist-phone-store/products';

  if (cloudName && uploadPreset) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', folder);

    const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errJson = (await response.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) detail = errJson.error.message;
      } catch {
        // ignore JSON parse errors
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

  // Fallback local preview mode until Cloudinary env vars are connected
  const dataUrl = await compressImageToDataUrl(file);
  return {
    url: dataUrl,
    provider: 'local-compressed',
    originalName: file.name,
    sizeBytes: dataUrl.length,
  };
}
