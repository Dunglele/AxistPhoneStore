import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Headphones, Mail, MapPin, Phone } from 'lucide-react';
import {
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  useSeo,
  useSeoConfig,
} from '../../features/seo/SeoContext';

export function Contact() {
  const { config: seoConfig } = useSeoConfig();
  const org = seoConfig.organization;

  const jsonLd = useMemo(
    () => [
      buildBreadcrumbJsonLd(seoConfig, [
        { name: 'Trang chủ', path: '/' },
        { name: 'Liên hệ', path: '/contact' },
      ]),
      ...(seoConfig.enableOrganizationSchema ? [buildOrganizationJsonLd(seoConfig)] : []),
    ],
    [seoConfig],
  );

  useSeo({
    pageKey: 'contact',
    canonicalPath: '/contact',
    jsonLd,
  });

  return (
    <article className="sk-gutter-box py-12 sm:py-16 space-y-10">
      <header className="max-w-3xl space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#0071e3]">
          Hỗ trợ & Tư vấn
        </p>
        <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-[#1d1d1f]">
          Kết nối trực tiếp với Chuyên Gia {seoConfig.siteName}.
        </h1>
        <p className="text-base sm:text-lg leading-relaxed text-[#6e6e73]">
          Đội ngũ tư vấn và kỹ thuật viên luôn sẵn sàng hỗ trợ chọn máy, định giá thu cũ đổi mới và
          tra cứu bảo hành IMEI.
        </p>
      </header>

      <section aria-label="Thông tin liên hệ" className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-2">
          <Phone className="size-7 text-[#0071e3]" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-[#1d1d1f]">Hotline tư vấn</h2>
          <p className="text-sm text-[#6e6e73]">{org.phone || '+84-1900-6868'}</p>
          <p className="text-xs text-[#86868b]">Phục vụ 08:30 – 21:30 hằng ngày</p>
        </div>

        <div className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-2">
          <Mail className="size-7 text-[#008009]" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-[#1d1d1f]">Email hỗ trợ</h2>
          <p className="text-sm text-[#6e6e73]">{org.email || 'support@axistphonestore.vn'}</p>
          <p className="text-xs text-[#86868b]">Phản hồi trong vòng 2 giờ làm việc</p>
        </div>

        <div className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-2">
          <MapPin className="size-7 text-[#b64400]" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-[#1d1d1f]">Cửa hàng chính</h2>
          <p className="text-sm text-[#6e6e73]">
            {[org.streetAddress, org.city].filter(Boolean).join(', ') ||
              '245 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh'}
          </p>
          <p className="text-xs text-[#86868b]">Hỗ trợ kiểm định thu cũ & bảo hành trực tiếp</p>
        </div>
      </section>

      <div className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-[#e8f2fc] text-[#0071e3]">
            <Headphones className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-[#1d1d1f]">
              Cần tra cứu bảo hành hoặc đơn hàng ngay?
            </h2>
            <p className="text-xs text-[#6e6e73]">
              Xem lịch sử đơn mua và kiểm tra thời hạn bảo hành IMEI trực tuyến.
            </p>
          </div>
        </div>
        <Link to="/account?tab=warranties" className="sk-btn sk-btn-primary no-underline shrink-0">
          Tra cứu bảo hành IMEI
        </Link>
      </div>
    </article>
  );
}
