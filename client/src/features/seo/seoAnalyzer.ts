import type { ProductDTO, ProductSeoDTO } from '../../contracts/types';
import { formatVnd } from '../../contracts/format';

export interface SeoCheckItem {
  id: string;
  status: 'pass' | 'warn' | 'fail';
  label: string;
  detail: string;
}

export interface SeoAnalysisResult {
  score: number;
  status: 'good' | 'ok' | 'poor';
  statusLabel: string;
  checks: SeoCheckItem[];
}

export interface SeoAnalysisInput {
  title: string;
  description: string;
  focusKeyword?: string;
  slugOrPath?: string;
  ogImage?: string;
  noindex?: boolean;
}

function normalizeVi(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyzeSeo(input: SeoAnalysisInput): SeoAnalysisResult {
  const title = input.title.trim();
  const desc = input.description.trim();
  const kw = (input.focusKeyword ?? '').trim();
  const slug = (input.slugOrPath ?? '').trim();
  const ogImg = (input.ogImage ?? '').trim();

  const checks: SeoCheckItem[] = [];
  let score = 0;

  // 1. SEO Title length (20 pts)
  if (title.length >= 35 && title.length <= 60) {
    score += 20;
    checks.push({
      id: 'title-len',
      status: 'pass',
      label: 'Độ dài Tiêu đề SEO đạt chuẩn',
      detail: `${title.length} ký tự (khuyến nghị 35–60 ký tự để không bị cắt trên Google).`,
    });
  } else if (title.length >= 20 && title.length <= 72) {
    score += 12;
    checks.push({
      id: 'title-len',
      status: 'warn',
      label: title.length < 35 ? 'Tiêu đề SEO hơi ngắn' : 'Tiêu đề SEO hơi dài',
      detail: `${title.length} ký tự (tối ưu nhất là 35–60 ký tự).`,
    });
  } else {
    checks.push({
      id: 'title-len',
      status: 'fail',
      label: title.length === 0 ? 'Thiếu Tiêu đề SEO' : 'Độ dài Tiêu đề SEO chưa tối ưu',
      detail: `${title.length} ký tự. Nên viết rõ ràng trong khoảng 35–60 ký tự.`,
    });
  }

  // 2. Meta Description length (20 pts)
  if (desc.length >= 120 && desc.length <= 160) {
    score += 20;
    checks.push({
      id: 'desc-len',
      status: 'pass',
      label: 'Độ dài Meta Description đạt chuẩn',
      detail: `${desc.length} ký tự (lý tưởng 120–160 ký tự giúp tăng tỷ lệ click CTR).`,
    });
  } else if (desc.length >= 70 && desc.length <= 185) {
    score += 12;
    checks.push({
      id: 'desc-len',
      status: 'warn',
      label: desc.length < 120 ? 'Meta Description hơi ngắn' : 'Meta Description hơi dài',
      detail: `${desc.length} ký tự (tối ưu nhất là 120–160 ký tự).`,
    });
  } else {
    checks.push({
      id: 'desc-len',
      status: 'fail',
      label: desc.length === 0 ? 'Chưa có Meta Description' : 'Meta Description chưa tối ưu',
      detail: `${desc.length} ký tự. Hãy viết mô tả hấp dẫn dài 120–160 ký tự.`,
    });
  }

  // 3. Focus Keyword presence (10 + 12 + 12 + 6 = 40 pts)
  if (!kw) {
    checks.push({
      id: 'kw-set',
      status: 'fail',
      label: 'Chưa thiết lập Từ khóa trọng tâm (Focus Keyword)',
      detail: 'Nhập từ khóa chính mà khách hàng hay tìm kiếm trên Google (VD: "iPhone 16 Pro Max").',
    });
  } else {
    score += 10;
    const kwNorm = normalizeVi(kw);
    const titleHasKw = normalizeVi(title).includes(kwNorm);
    const descHasKw = normalizeVi(desc).includes(kwNorm);
    const slugHasKw =
      slug === '/' ||
      normalizeVi(slug).includes(kwNorm.replace(/\s+/g, '-')) ||
      normalizeVi(slug).includes(kwNorm);

    if (titleHasKw) {
      score += 12;
      checks.push({
        id: 'kw-title',
        status: 'pass',
        label: 'Từ khóa trọng tâm có trong Tiêu đề SEO',
        detail: `Google dễ nhận diện chủ đề chính "${kw}".`,
      });
    } else {
      checks.push({
        id: 'kw-title',
        status: 'fail',
        label: 'Tiêu đề SEO chưa chứa Từ khóa trọng tâm',
        detail: `Hãy chèn cụm từ "${kw}" vào gần đầu Tiêu đề SEO.`,
      });
    }

    if (descHasKw) {
      score += 12;
      checks.push({
        id: 'kw-desc',
        status: 'pass',
        label: 'Từ khóa trọng tâm có trong Meta Description',
        detail: 'Từ khóa sẽ được Google in đậm trong đoạn mô tả kết quả tìm kiếm.',
      });
    } else {
      checks.push({
        id: 'kw-desc',
        status: 'warn',
        label: 'Meta Description chưa chứa Từ khóa trọng tâm',
        detail: `Nên lồng ghép tự nhiên "${kw}" vào phần mô tả.`,
      });
    }

    if (slugHasKw) {
      score += 6;
      checks.push({
        id: 'kw-slug',
        status: 'pass',
        label: 'Đường dẫn URL thân thiện với từ khóa',
        detail: `URL "${slug || '/'}" ngắn gọn và liên quan đến nội dung.`,
      });
    } else {
      checks.push({
        id: 'kw-slug',
        status: 'warn',
        label: 'Slug / URL chưa chứa Từ khóa trọng tâm',
        detail: `Slug hiện tại: "${slug}". Cân nhắc đưa từ khóa vào slug nếu là trang mới.`,
      });
    }
  }

  // 4. Open Graph Image (10 pts)
  if (ogImg) {
    score += 10;
    checks.push({
      id: 'og-img',
      status: 'pass',
      label: 'Có ảnh chia sẻ mạng xã hội (Open Graph)',
      detail: 'Khi chia sẻ lên Facebook, Zalo, X sẽ hiển thị thẻ ảnh sắc nét.',
    });
  } else {
    checks.push({
      id: 'og-img',
      status: 'warn',
      label: 'Chưa thiết lập ảnh Open Graph riêng',
      detail: 'Sẽ dùng ảnh mặc định của website (khuyến nghị dùng ảnh 1200×630px).',
    });
  }

  // 5. Indexable (10 pts)
  if (!input.noindex) {
    score += 10;
    checks.push({
      id: 'robots-index',
      status: 'pass',
      label: 'Cho phép công cụ tìm kiếm lập chỉ mục',
      detail: 'Trang đang ở trạng thái index, follow.',
    });
  } else {
    checks.push({
      id: 'robots-index',
      status: 'fail',
      label: 'Đang chặn lập chỉ mục (noindex)',
      detail: 'Google sẽ không hiển thị trang này trên kết quả tìm kiếm.',
    });
  }

  const status: 'good' | 'ok' | 'poor' = score >= 80 ? 'good' : score >= 55 ? 'ok' : 'poor';
  const statusLabel =
    status === 'good' ? 'Tốt (Chuẩn SEO)' : status === 'ok' ? 'Khá (Nên tối ưu thêm)' : 'Cần cải thiện';

  return { score, status, statusLabel, checks };
}

export function generateOptimizedProductSeo(
  product: Pick<ProductDTO, 'name' | 'brand' | 'tagline' | 'minPrice' | 'variants' | 'seo'>,
  siteName = 'AxistPhoneStore',
  sep = '—',
): ProductSeoDTO {
  const focusKeyword = product.seo?.focusKeyword?.trim() || product.name.trim();
  const minPrice = product.minPrice ?? product.variants?.[0]?.price;
  const priceSnippet = minPrice ? ` giá từ ${formatVnd(minPrice)}` : '';
  const warrantyMonths = product.variants?.[0]?.warrantyMonths ?? 12;

  const rawTitle = `${product.name} Chính Hãng ${sep} ${siteName}`;
  const metaTitle = rawTitle.length <= 60 ? rawTitle : `${product.name} ${sep} ${siteName}`.slice(0, 60);

  const baseDesc = `Mua ${product.name} (${product.brand}) chính hãng${priceSnippet}. Minh bạch vòng đời IMEI, bảo hành ${warrantyMonths} tháng, giao hàng toàn quốc tại ${siteName}.`;
  const metaDescription = baseDesc.slice(0, 160);

  const ogImage =
    product.seo?.ogImage ||
    product.variants?.find((v) => v.images?.[0])?.images?.[0] ||
    undefined;

  return {
    focusKeyword,
    metaTitle,
    metaDescription,
    ogImage,
    canonicalUrl: product.seo?.canonicalUrl,
    noindex: product.seo?.noindex ?? false,
  };
}
