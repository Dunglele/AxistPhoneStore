import { memo, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Cloud,
  Image as ImageIcon,
  Link2,
  Loader2,
  Star,
  Upload,
  X,
} from 'lucide-react';
import {
  fetchUploadStatus,
  isCloudinaryConfigured,
  uploadProductImage,
} from '../../services/imageUpload';

interface VariantImageEditorProps {
  images: string[];
  onChange: (nextImages: string[]) => void;
  variantIndex: number;
}

type ImageInputMode = 'url' | 'upload';

function isValidImageUrlInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getImageSourceLabel(url: string): string {
  if (url.startsWith('data:image/')) return 'Upload tạm';
  if (url.includes('res.cloudinary.com')) return 'Cloudinary';
  return 'Link URL';
}

export const VariantImageEditor = memo(function VariantImageEditor({
  images,
  onChange,
  variantIndex,
}: VariantImageEditorProps) {
  const [mode, setMode] = useState<ImageInputMode>('url');
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [cloudinaryReady, setCloudinaryReady] = useState(() => isCloudinaryConfigured());

  useEffect(() => {
    let active = true;
    void fetchUploadStatus().then((st) => {
      if (active) setCloudinaryReady(st.configured);
    });
    return () => {
      active = false;
    };
  }, []);

  function handleAddUrl() {
    const lines = urlInput
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setUrlError('Vui lòng dán đường dẫn hình ảnh hợp lệ (https://...).');
      return;
    }

    const invalid = lines.find((line) => !isValidImageUrlInput(line));
    if (invalid) {
      setUrlError(`Đường dẫn không hợp lệ: "${invalid.slice(0, 60)}"`);
      return;
    }

    const merged = [...images];
    let addedCount = 0;
    for (const line of lines) {
      if (!merged.includes(line)) {
        merged.push(line);
        addedCount += 1;
      }
    }

    setUrlError(null);
    setUrlInput('');
    if (addedCount > 0) {
      onChange(merged);
      toast.success(`Đã thêm ${addedCount} link ảnh vào biến thể #${variantIndex + 1}.`);
    } else {
      toast.info('Link ảnh này đã có trong danh sách.');
    }
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setUploading(true);
    setUrlError(null);

    const addedUrls: string[] = [];
    let usedProvider: 'cloudinary' | 'local-compressed' = 'local-compressed';

    try {
      for (const file of files) {
        const result = await uploadProductImage(file);
        addedUrls.push(result.url);
        usedProvider = result.provider;
      }

      if (addedUrls.length > 0) {
        onChange([...images, ...addedUrls]);
        if (usedProvider === 'cloudinary') {
          toast.success(`Đã tải ${addedUrls.length} ảnh lên Cloudinary thành công.`);
        } else {
          toast.success(
            `Đã tải ${addedUrls.length} ảnh lên (nén cục bộ — tự động chuyển sang Cloudinary khi cấu hình).`,
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải ảnh lên.';
      setUrlError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleRemoveImage(idx: number) {
    onChange(images.filter((_, i) => i !== idx));
  }

  function handleSetPrimary(idx: number) {
    if (idx <= 0 || idx >= images.length) return;
    const picked = images[idx];
    const rest = images.filter((_, i) => i !== idx);
    onChange([picked, ...rest]);
  }

  return (
    <div className="rounded-2xl border border-[#e8e8ed] bg-white p-3.5 space-y-3">
      {/* Header + 2-Option Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon className="size-4 text-[#0071e3]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#1d1d1f]">
            Hình ảnh biến thể ({images.length})
          </span>
        </div>

        <div
          role="tablist"
          aria-label={`Chọn cách thêm ảnh cho biến thể ${variantIndex + 1}`}
          className="inline-flex rounded-full bg-[#f5f5f7] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'url'}
            onClick={() => {
              setMode('url');
              setUrlError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer border-0 ${
              mode === 'url'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'bg-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            1. Dán link ảnh
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'upload'}
            onClick={() => {
              setMode('upload');
              setUrlError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer border-0 ${
              mode === 'upload'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'bg-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            2. Tải ảnh lên
          </button>
        </div>
      </div>

      {/* Mode 1: Paste URL */}
      {mode === 'url' ? (
        <div className="space-y-1.5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (urlError) setUrlError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddUrl();
                }
              }}
              placeholder="Dán link ảnh https://res.cloudinary.com/... hoặc https://..."
              className={`h-10 flex-1 rounded-xl border bg-[#fafafc] px-3 text-sm text-[#1d1d1f] ${
                urlError ? 'border-[#e30000]' : 'border-[#d2d2d7] focus:border-[#0071e3]'
              }`}
            />
            <button
              type="button"
              onClick={handleAddUrl}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0071e3] px-4 text-xs font-semibold text-white hover:bg-[#0076df] cursor-pointer border-0"
            >
              <Link2 className="size-3.5" aria-hidden="true" />
              Thêm link
            </button>
          </div>
          <p className="text-[11px] text-[#6e6e73]">
            Hỗ trợ link trực tuyến (HTTPS), Cloudinary URL hoặc đường dẫn nội bộ.
          </p>
        </div>
      ) : (
        /* Mode 2: Upload File (Cloudinary-ready) */
        <div className="space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            multiple
            onChange={(e) => void handleFiles(e.target.files)}
            className="hidden"
          />
          <div
            role="button"
            tabIndex={0}
            aria-label={`Chọn hoặc kéo thả ảnh cho biến thể ${variantIndex + 1}`}
            onClick={() => !uploading && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (!uploading) void handleFiles(e.dataTransfer.files);
            }}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors cursor-pointer ${
              dragOver
                ? 'border-[#0071e3] bg-[#e8f2fc]/60'
                : 'border-[#d2d2d7] bg-[#fafafc] hover:border-[#0071e3]/70'
            }`}
          >
            {uploading ? (
              <div className="flex items-center gap-2 text-xs font-medium text-[#0071e3]">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>
                  {cloudinaryReady ? 'Đang tải ảnh lên Cloudinary…' : 'Đang xử lý & tối ưu ảnh…'}
                </span>
              </div>
            ) : (
              <>
                <Upload className="size-5 text-[#0071e3] mb-1.5" aria-hidden="true" />
                <p className="text-xs font-semibold text-[#1d1d1f]">
                  Nhấn để chọn ảnh hoặc kéo thả vào đây
                </p>
                <p className="mt-0.5 text-[11px] text-[#6e6e73]">
                  JPG, PNG, WebP, AVIF · Tối đa 8MB/ảnh · Hỗ trợ chọn nhiều ảnh
                </p>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[#6e6e73]">
            <Cloud className="size-3.5 shrink-0 text-[#0071e3]" aria-hidden="true" />
            {cloudinaryReady ? (
              <span className="text-[#008009] font-medium">
                Đã kết nối Cloudinary — ảnh tải lên sẽ tự động trả về link CDN.
              </span>
            ) : (
              <span>
                Sẵn sàng kết nối Cloudinary (thêm{' '}
                <code className="font-mono text-[#1d1d1f]">VITE_CLOUDINARY_CLOUD_NAME</code> &amp;{' '}
                <code className="font-mono text-[#1d1d1f]">VITE_CLOUDINARY_UPLOAD_PRESET</code> để tự trả link CDN; hiện đang nén cục bộ).
              </span>
            )}
          </div>
        </div>
      )}

      {urlError && (
        <p role="alert" className="text-xs font-medium text-[#e30000]">
          {urlError}
        </p>
      )}

      {/* Preview Grid of Added Images */}
      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-4 md:grid-cols-5">
          {images.map((imgUrl, idx) => (
            <div
              key={`${idx}-${imgUrl.slice(0, 32)}`}
              className={`group relative overflow-hidden rounded-xl border bg-[#f5f5f7] p-1.5 ${
                idx === 0 ? 'border-[#0071e3] ring-1 ring-[#0071e3]/30' : 'border-[#e8e8ed]'
              }`}
            >
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-white">
                <img
                  src={imgUrl}
                  alt={`Ảnh ${idx + 1} biến thể ${variantIndex + 1}`}
                  className="max-h-full max-w-full object-contain"
                />
              </div>

              <div className="mt-1 flex items-center justify-between gap-1 px-0.5">
                <span className="truncate text-[10px] font-medium text-[#6e6e73]">
                  {idx === 0 ? 'Ảnh chính' : getImageSourceLabel(imgUrl)}
                </span>
                {idx > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSetPrimary(idx)}
                    title="Đặt làm ảnh chính"
                    aria-label={`Đặt ảnh ${idx + 1} làm ảnh chính`}
                    className="inline-flex size-5 items-center justify-center rounded-md bg-white text-[#6e6e73] hover:text-[#0071e3] cursor-pointer border-0"
                  >
                    <Star className="size-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleRemoveImage(idx)}
                title="Xóa ảnh"
                aria-label={`Xóa ảnh ${idx + 1}`}
                className="absolute right-2 top-2 inline-flex size-6 items-center justify-center rounded-full bg-black/65 text-white opacity-90 hover:bg-[#e30000] transition-colors cursor-pointer border-0"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
