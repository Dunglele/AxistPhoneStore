import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, RefreshCw, ScanLine, ShieldCheck } from 'lucide-react';
import {
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  useSeo,
  useSeoConfig,
} from '../../features/seo/SeoContext';

export function About() {
  const { config: seoConfig } = useSeoConfig();
  const jsonLd = useMemo(
    () => [
      buildBreadcrumbJsonLd(seoConfig, [
        { name: 'Trang chủ', path: '/' },
        { name: 'Về AxistPhoneStore', path: '/about' },
      ]),
      ...(seoConfig.enableOrganizationSchema ? [buildOrganizationJsonLd(seoConfig)] : []),
    ],
    [seoConfig],
  );

  useSeo({
    pageKey: 'about',
    canonicalPath: '/about',
    jsonLd,
  });

  return (
    <article className="sk-gutter-box py-12 sm:py-16 space-y-10">
      <header className="max-w-3xl space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#b64400]">
          Về {seoConfig.siteName}
        </p>
        <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-[#1d1d1f]">
          Chuẩn mực bán lẻ smartphone minh bạch từng IMEI.
        </h1>
        <p className="text-base sm:text-lg leading-relaxed text-[#6e6e73]">
          {seoConfig.organization.legalName || seoConfig.siteName} xây dựng trải nghiệm mua sắm điện
          thoại chính hãng và máy thu cũ kiểm định 24 bước với lịch sử vòng đời thiết bị minh bạch từ
          khâu nhập kho, bán hàng đến bảo hành.
        </p>
      </header>

      <section aria-label="Giá trị cốt lõi" className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {[
          {
            icon: ScanLine,
            color: 'text-[#0071e3]',
            title: 'Định danh xuyên suốt theo IMEI',
            desc: 'Mỗi máy có mã IMEI duy nhất được ghi nhận toàn bộ lịch sử nhập kho, giao bán và bảo hành.',
          },
          {
            icon: CheckCircle2,
            color: 'text-[#008009]',
            title: 'Kiểm định kỹ thuật 24 bước',
            desc: 'Công khai tình trạng pin, màn hình, Face ID và linh kiện nguyên bản trước khi tới tay khách hàng.',
          },
          {
            icon: RefreshCw,
            color: 'text-[#b64400]',
            title: 'Thu cũ đổi mới minh bạch',
            desc: 'Định giá tại quầy rõ ràng, thiết bị qua khu cách ly kiểm định trước khi duyệt tái bán.',
          },
          {
            icon: ShieldCheck,
            color: 'text-[#008009]',
            title: 'Bảo hành điện tử theo đơn bán',
            desc: 'Tự động tra cứu hạn bảo hành, lịch sử tiếp nhận và phụ kiện bàn giao ngay trên tài khoản.',
          },
        ].map((item) => (
          <div
            key={item.title}
            className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-3"
          >
            <item.icon className={`size-8 ${item.color}`} aria-hidden="true" />
            <h2 className="text-xl font-semibold text-[#1d1d1f]">{item.title}</h2>
            <p className="text-sm leading-relaxed text-[#6e6e73]">{item.desc}</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-3">
        <Link to="/products" className="sk-btn sk-btn-primary no-underline">
          Khám phá sản phẩm
        </Link>
        <Link to="/contact" className="sk-btn sk-btn-secondary-neutral no-underline">
          Liên hệ chuyên gia
        </Link>
      </div>
    </article>
  );
}
