import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Globe,
  Monitor,
  Share2,
  Smartphone,
} from 'lucide-react';
import { analyzeSeo, type SeoAnalysisInput } from '../../features/seo/seoAnalyzer';

interface SeoSnippetBoxProps {
  siteName: string;
  siteUrl: string;
  path: string;
  title: string;
  description: string;
  focusKeyword?: string;
  ogImage?: string;
  noindex?: boolean;
  showSocialPreview?: boolean;
  compact?: boolean;
}

function getBarColor(len: number, minGood: number, maxGood: number, maxHard: number): string {
  if (len === 0) return 'bg-[#d2d2d7]';
  if (len >= minGood && len <= maxGood) return 'bg-[#008009]';
  if (len > maxHard) return 'bg-[#e30000]';
  return 'bg-[#f56300]';
}

export function SeoLengthBar({
  length,
  minGood,
  maxGood,
  maxHard,
}: {
  length: number;
  minGood: number;
  maxGood: number;
  maxHard: number;
}) {
  const pct = Math.min(100, Math.round((length / maxHard) * 100));
  const color = getBarColor(length, minGood, maxGood, maxHard);
  return (
    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e8e8ed]">
      <div className={`h-full transition-all duration-200 ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function SeoScoreBadge({ score, status }: { score: number; status: 'good' | 'ok' | 'poor' }) {
  const styles =
    status === 'good'
      ? 'bg-[#e8f6ea] text-[#008009] border-[#008009]/20'
      : status === 'ok'
        ? 'bg-[#fff4eb] text-[#b64400] border-[#f56300]/25'
        : 'bg-[#fdecec] text-[#e30000] border-[#e30000]/25';
  const dot =
    status === 'good' ? 'bg-[#008009]' : status === 'ok' ? 'bg-[#f56300]' : 'bg-[#e30000]';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles}`}
    >
      <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
      {score}/100
    </span>
  );
}

export function SeoSnippetBox({
  siteName,
  siteUrl,
  path,
  title,
  description,
  focusKeyword,
  ogImage,
  noindex,
  showSocialPreview = true,
  compact = false,
}: SeoSnippetBoxProps) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewTab, setPreviewTab] = useState<'google' | 'social'>('google');

  const analysisInput: SeoAnalysisInput = {
    title,
    description,
    focusKeyword,
    slugOrPath: path,
    ogImage,
    noindex,
  };
  const analysis = analyzeSeo(analysisInput);

  const cleanBase = (siteUrl || 'https://axistphonestore.vn').replace(/\/+$/, '');
  const displayPath = path && path !== '/' ? ` › ${path.replace(/^\/+/, '').replace(/\//g, ' › ')}` : '';
  const truncatedTitle =
    title.length > (device === 'mobile' ? 56 : 64)
      ? `${title.slice(0, device === 'mobile' ? 55 : 63)}…`
      : title || 'Chưa có tiêu đề SEO';
  const truncatedDesc =
    description.length > (device === 'mobile' ? 130 : 162)
      ? `${description.slice(0, device === 'mobile' ? 129 : 161)}…`
      : description || 'Nhập Meta Description để xem trước đoạn mô tả hiển thị trên Google Search.';

  return (
    <div className="space-y-4">
      {/* Preview Box */}
      <div className="rounded-2xl border border-[#e8e8ed] bg-[#fafafc] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#1d1d1f]">Xem trước hiển thị (SERP)</span>
            <SeoScoreBadge score={analysis.score} status={analysis.status} />
          </div>

          <div className="flex items-center gap-1.5">
            {showSocialPreview && (
              <div className="inline-flex rounded-full bg-[#e8e8ed] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('google')}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium border-0 cursor-pointer ${
                    previewTab === 'google' ? 'bg-white text-[#1d1d1f] shadow-2xs' : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  <Globe className="size-3" />
                  Google
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('social')}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium border-0 cursor-pointer ${
                    previewTab === 'social' ? 'bg-white text-[#1d1d1f] shadow-2xs' : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  <Share2 className="size-3" />
                  Mạng xã hội
                </button>
              </div>
            )}

            {previewTab === 'google' && (
              <div className="inline-flex rounded-full bg-[#e8e8ed] p-0.5">
                <button
                  type="button"
                  onClick={() => setDevice('desktop')}
                  aria-label="Xem trước Desktop"
                  className={`rounded-full p-1 border-0 cursor-pointer ${
                    device === 'desktop' ? 'bg-white text-[#1d1d1f]' : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  <Monitor className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDevice('mobile')}
                  aria-label="Xem trước Mobile"
                  className={`rounded-full p-1 border-0 cursor-pointer ${
                    device === 'mobile' ? 'bg-white text-[#1d1d1f]' : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  <Smartphone className="size-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {previewTab === 'google' ? (
          <div
            className={`rounded-xl border border-[#e8e8ed] bg-white p-4 transition-all ${
              device === 'mobile' ? 'max-w-[360px]' : 'w-full'
            }`}
          >
            <div className="flex items-center gap-2.5 mb-1.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f5f5f7] border border-[#e8e8ed] overflow-hidden">
                <img src="/axist-logo.png" alt="" className="size-4 object-contain" />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-xs font-medium text-[#202124]">{siteName}</p>
                <p className="truncate text-[11px] text-[#4d5156]">
                  {cleanBase}
                  {displayPath}
                </p>
              </div>
            </div>
            <p className="text-[18px] leading-snug font-normal text-[#1a0dab] hover:underline cursor-default break-words">
              {truncatedTitle}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-[#4d5156] break-words">
              {truncatedDesc}
            </p>
          </div>
        ) : (
          <div className="max-w-[460px] overflow-hidden rounded-xl border border-[#d2d2d7] bg-white">
            <div className="aspect-[1.91/1] w-full bg-[#f5f5f7] flex items-center justify-center overflow-hidden">
              {ogImage ? (
                <img
                  src={ogImage}
                  alt="Open Graph Preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-xs text-[#6e6e73]">Chưa có ảnh Open Graph</span>
              )}
            </div>
            <div className="p-3 bg-[#f5f5f7] border-t border-[#e8e8ed]">
              <p className="text-[11px] uppercase tracking-wide text-[#6e6e73] truncate">
                {cleanBase.replace(/^https?:\/\//, '')}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-[#1d1d1f] line-clamp-1">
                {title || 'Chưa có tiêu đề OG'}
              </p>
              <p className="mt-0.5 text-xs text-[#6e6e73] line-clamp-2">
                {description || 'Chưa có mô tả OG'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Yoast-style Checklist */}
      {!compact && (
        <div className="rounded-2xl border border-[#e8e8ed] bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#1d1d1f]">
              Phân tích SEO (Yoast / Rank Math Checklist)
            </p>
            <span className="text-[11px] font-medium text-[#6e6e73]">{analysis.statusLabel}</span>
          </div>
          <ul className="space-y-2 list-none p-0 m-0">
            {analysis.checks.map((chk) => (
              <li key={chk.id} className="flex items-start gap-2 text-xs">
                {chk.status === 'pass' ? (
                  <CheckCircle2 className="size-4 shrink-0 text-[#008009] mt-0.5" aria-hidden="true" />
                ) : chk.status === 'warn' ? (
                  <AlertTriangle className="size-4 shrink-0 text-[#f56300] mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="size-4 shrink-0 text-[#e30000] mt-0.5" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="font-medium text-[#1d1d1f]">{chk.label}</p>
                  <p className="text-[11px] text-[#6e6e73]">{chk.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
