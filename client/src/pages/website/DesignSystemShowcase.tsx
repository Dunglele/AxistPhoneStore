import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { MOCK_PRODUCTS } from '../../mocks/fixtures';
import { formatVnd } from '../../contracts/format';
import { ShelfHeader } from '../../components/store/ShelfHeader';
import { HorizontalShelf } from '../../components/store/HorizontalShelf';
import { EditorialCard } from '../../components/store/EditorialCard';
import { ProductCard } from '../../components/store/ProductCard';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  ConfirmActionModal,
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

const COLOR_TOKENS = [
  { name: '--sk-page-bg', value: '#f5f5f7', label: 'Page Canvas' },
  { name: '--sk-surface', value: '#ffffff', label: 'Card Surface' },
  { name: '--sk-surface-dark', value: '#1d1d1f', label: 'Dark Surface / Text' },
  { name: '--sk-text-secondary', value: '#6e6e73', label: 'Secondary Text' },
  { name: '--sk-blue', value: '#0071e3', label: 'Primary CTA / Focus' },
  { name: '--sk-orange-violator', value: '#b64400', label: 'Violator Orange' },
  { name: '--sk-green', value: '#008009', label: 'Semantic Success' },
  { name: '--sk-red', value: '#e30000', label: 'Semantic Danger' },
];

export function DesignSystemShowcase() {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="py-12 space-y-14">
      <header className="sk-gutter-box">
        <p className="sk-caption font-semibold uppercase tracking-wider text-[#b64400]">
          G1.5 — StoreKit Preview
        </p>
        <h1 className="sk-hero-title mt-2">Hệ thống Thiết kế</h1>
        <p className="sk-body mt-4 max-w-2xl text-[#6e6e73]">
          Trang xem trước nội bộ các design tokens, phân cấp typography, thẻ biên tập, thẻ sản phẩm và trạng thái phản hồi theo chuẩn Apple Store Editorial Commerce.
        </p>
      </header>

      {/* Color Tokens */}
      <section className="sk-gutter-box" aria-labelledby="ds-colors">
        <h2 id="ds-colors" className="sk-shelf-header text-[#1d1d1f] mb-4">
          1. Màu sắc &amp; Tokens.
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {COLOR_TOKENS.map((t) => (
            <div
              key={t.name}
              className="rounded-[20px] bg-white p-4 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]"
            >
              <div
                className="h-14 w-full rounded-xl border border-black/10"
                style={{ backgroundColor: t.value }}
              />
              <p className="mt-3 text-sm font-semibold text-[#1d1d1f]">{t.label}</p>
              <p className="sk-caption font-mono text-[#6e6e73]">
                {t.name} · {t.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Typography & Buttons */}
      <section className="sk-gutter-box grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
          <h2 className="sk-shelf-header text-[#1d1d1f] m-0">2. Typography.</h2>
          <p className="sk-headline">Headline 48px / 32px</p>
          <p className="sk-shelf-header">Shelf Header 28px / 21px</p>
          <p className="sk-body">Body 17px — Định dạng tiền Việt Nam: {formatVnd('34990000')}.</p>
          <p className="sk-price text-[#6e6e73]">Price / Reduced 14px — Từ 19.990.000đ</p>
          <p className="sk-caption text-[#86868b]">Caption 12px — Mã SKU: IP16PM-256-DES</p>
        </div>

        <div className="rounded-[28px] bg-white p-7 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-5">
          <h2 className="sk-shelf-header text-[#1d1d1f] m-0">3. Nút bấm &amp; Trạng thái.</h2>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => toast.success('Thông báo Sonner hoạt động chuẩn.')}
              className="sk-btn sk-btn-primary"
            >
              Primary CTA
            </button>
            <button type="button" className="sk-btn sk-btn-secondary">
              Secondary Blue
            </button>
            <button type="button" className="sk-btn sk-btn-neutral">
              Neutral Dark
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="sk-btn sk-btn-secondary-neutral"
            >
              Mở Modal xác nhận
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status="available" domain="device" />
            <StatusBadge status="reserved" domain="device" />
            <StatusBadge status="quarantined" domain="device" />
            <StatusBadge status="pending_payment" domain="order" />
            <StatusBadge status="completed" domain="order" />
            <StatusBadge status="cancelled" domain="order" />
          </div>
        </div>
      </section>

      {/* Cards & Horizontal Shelf */}
      <section>
        <ShelfHeader
          main="4. Băng chuyền thẻ chuẩn."
          secondary="Editorial 400×500, Wide 480×500 và Product 313×500."
        />
        <HorizontalShelf ariaLabel="Thẻ mẫu StoreKit">
          <EditorialCard
            theme="dark"
            eyebrow="MỚI"
            eyebrowTone="orange"
            title="iPhone 16 Pro Max"
            description="Thẻ biên tập tối 400×500 với bo góc 28px."
            priceText="Từ 34.990.000đ"
            imageSrc="/images/products/iphone-16-pro-desert.svg"
          />
          {MOCK_PRODUCTS.slice(0, 2).map((p) => (
            <ProductCard key={p._id} product={p} layout="shelf" />
          ))}
          <EditorialCard
            size="wide"
            theme="light"
            icon={<ShieldCheck className="size-10 text-[#008009]" aria-hidden="true" />}
            eyebrow="WIDE CARD 480×500"
            title="Kiểm định 24 bước minh bạch."
            description="Minh họa biến thể thẻ rộng 480px trong băng chuyền."
          />
        </HorizontalShelf>
      </section>

      {/* Feedback States */}
      <section className="sk-gutter-box space-y-6">
        <h2 className="sk-shelf-header text-[#1d1d1f]">5. Trạng thái phản hồi.</h2>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <EmptyState
            title="Danh sách trống"
            description="Trạng thái khi không có kết quả khớp bộ lọc hoặc chưa có chứng từ."
          />
          <ErrorState
            title="Lỗi kết nối API"
            message="Hiển thị rõ ràng thông điệp lỗi cùng nút Thử lại — không nuốt lỗi."
            onRetry={() => toast.info('Đã kích hoạt thử lại.')}
          />
        </div>
        <PermissionDeniedState roleLabel="Khách hàng" />
        <div>
          <h3 className="text-sm font-semibold text-[#6e6e73] mb-3">Skeleton Loading</h3>
          <PageSkeleton variant="table" />
        </div>
      </section>

      <ConfirmActionModal
        open={confirmOpen}
        title="Xác nhận ghi sổ phiếu nhập kho?"
        description="Thao tác này sẽ tạo các thiết bị IMEI mới với trạng thái khả dụng và cộng tồn kho nguyên tử."
        affectedCount={12}
        affectedUnit="thiết bị IMEI"
        affectedAmountVnd="354000000"
        confirmLabel="Ghi sổ ngay"
        onConfirm={() => {
          setConfirmOpen(false);
          toast.success('Đã xác nhận thao tác mẫu.');
        }}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}
