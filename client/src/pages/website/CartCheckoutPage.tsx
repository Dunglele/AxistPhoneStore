import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  CreditCard,
  Lock,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Smartphone,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, parseApiError, withIdempotency } from '../../api/client';
import type { AccountProfileDTO, CustomerAddressDTO, OrderDTO } from '../../contracts/types';
import { formatDateTimeVN, formatVnd, generateIdempotencyKey } from '../../contracts/format';
import { useCart } from '../../features/cart/CartContext';
import { useAuth } from '../../features/auth/AuthContext';
import { useSeo } from '../../features/seo/SeoContext';
import { ConfirmActionModal, EmptyState } from '../../components/store/FeedbackStates';

export function CartCheckoutPage() {
  useSeo({
    title: 'Giỏ Hàng & Thanh Toán — AxistPhoneStore',
    description: 'Kiểm tra giỏ hàng và hoàn tất đặt hàng tại AxistPhoneStore.',
    noindex: true,
    nofollow: true,
  });
  const navigate = useNavigate();
  const { items, removeItem, updateQuantity, clearCart, itemCount, subtotal } = useCart();
  const { isAuthenticated } = useAuth();
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddressDTO[]>([]);

  // Shipping & Checkout Form
  const [recipient, setRecipient] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [ward, setWard] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('TP. Hồ Chí Minh');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'transfer'>('cod');
  const [promotionCode, setPromotionCode] = useState('');
  const [notes, setNotes] = useState('');

  // State & Errors
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey('online_order'));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Auto-fill shipping info from user's saved address book when logged in
  useEffect(() => {
    if (!isAuthenticated) {
      setSavedAddresses([]);
      return;
    }
    let cancelled = false;
    api
      .get('/auth/profile')
      .then(({ data }) => {
        if (cancelled) return;
        const prof: AccountProfileDTO | undefined = data?.data;
        const list = prof?.customer?.addresses ?? [];
        setSavedAddresses(list);
        const def = list.find((a) => a.isDefault) ?? list[0];
        if (def) {
          setRecipient((prev) => prev || def.recipient);
          setPhone((prev) => prev || def.phone);
          setAddress((prev) => prev || def.address);
        } else if (prof?.user) {
          setRecipient((prev) => prev || prof.user.name);
          if (prof.customer?.phoneNormalized) {
            setPhone((prev) => prev || prof.customer!.phoneNormalized!);
          }
        }
      })
      .catch(() => {
        // Silent — user can still enter shipping info manually
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  const applySavedAddress = (addr: CustomerAddressDTO) => {
    setRecipient(addr.recipient);
    setPhone(addr.phone);
    setAddress(addr.address);
    resetIntent();
    toast.success(`Đã áp dụng địa chỉ "${addr.label}".`);
  };

  const resetIntent = () => {
    setIdemKey(generateIdempotencyKey('online_order'));
    setSubmitError('');
  };

  const validateForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (items.length === 0) errs.items = 'Giỏ hàng của bạn đang trống.';
    if (!recipient.trim()) errs.recipient = 'Vui lòng nhập họ tên người nhận.';
    if (!phone.trim() || phone.replace(/[^\d]/g, '').length < 9) {
      errs.phone = 'Vui lòng nhập số điện thoại hợp lệ (tối thiểu 9 chữ số).';
    }
    if (!address.trim()) errs.address = 'Vui lòng nhập số nhà, tên đường.';
    if (!city.trim()) errs.city = 'Vui lòng nhập Tỉnh / Thành phố.';
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleCheckout = async () => {
    if (!validateForm()) {
      setConfirmOpen(false);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    setRequiresLogin(false);
    setFieldErrors({});

    const payload = {
      channel: 'online' as const,
      branchId: 'CN01',
      customerName: recipient.trim(),
      customerPhone: phone.trim(),
      paymentMethod,
      promotionCode: promotionCode.trim() ? promotionCode.trim().toUpperCase() : undefined,
      notes: notes.trim() || undefined,
      shippingAddress: {
        recipient: recipient.trim(),
        phone: phone.trim(),
        address: address.trim(),
        ward: ward.trim() || undefined,
        district: district.trim() || undefined,
        city: city.trim(),
      },
      items: items.map((it) => ({
        sku: it.sku,
        quantity: it.quantity,
      })),
    };

    try {
      const res = await api.post('/orders', payload, withIdempotency(idemKey));
      const order: OrderDTO = res.data?.data ?? res.data;
      setConfirmOpen(false);
      clearCart();
      setIdemKey(generateIdempotencyKey('online_order'));
      toast.success(
        `Đặt hàng thành công (${order.code})! Máy đã được giữ chỗ đến ${formatDateTimeVN(order.reservationExpiresAt)}.`,
      );
      navigate('/account/orders', {
        state: {
          justCreatedOrderCode: order.code,
          reservationExpiresAt: order.reservationExpiresAt,
        },
      });
    } catch (err) {
      setConfirmOpen(false);
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        setRequiresLogin(true);
        toast.info('Vui lòng đăng nhập tài khoản khách hàng để hoàn tất đặt hàng.');
        return;
      }
      const parsed = parseApiError(err);
      if (parsed.fieldErrors) setFieldErrors(parsed.fieldErrors);
      setSubmitError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sk-gutter-box py-10 pb-20 space-y-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="sk-headline text-[36px] sm:text-[44px]">Giỏ hàng & Thanh toán.</h1>
          <p className="mt-1 text-[17px] text-[#6e6e73]">
            Kiểm tra sản phẩm, nhập địa chỉ giao hàng và giữ chỗ máy chính hãng ngay lập tức.
          </p>
        </div>
        <Link to="/products" className="text-sm font-medium text-[#0066cc] no-underline hover:underline">
          Tiếp tục mua sắm
        </Link>
      </div>

      {requiresLogin && (
        <div
          role="alert"
          className="rounded-[24px] bg-[#fff4eb] border border-[#f56300]/30 p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <Lock className="size-5 shrink-0 text-[#b64400] mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-[#1d1d1f]">
                Cần đăng nhập để đặt hàng trực tuyến
              </p>
              <p className="text-xs text-[#424245] mt-0.5">
                Giỏ hàng của bạn vẫn được lưu nguyên vẹn. Đăng nhập để gắn đơn hàng vào tài khoản và theo dõi bảo hành.
              </p>
            </div>
          </div>
          <Link to="/login" className="sk-btn sk-btn-primary">
            Đăng nhập ngay
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="size-7" aria-hidden="true" />}
          title="Giỏ hàng của bạn đang trống"
          description="Khám phá iPhone, Samsung Galaxy, đồng hồ thông minh và phụ kiện chính hãng tại AxistPhoneStore."
          action={
            <Link to="/products" className="sk-btn sk-btn-primary sk-btn-elevated">
              Khám phá sản phẩm
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* LEFT: Bag Summary */}
          <section aria-label="Danh sách sản phẩm trong giỏ" className="lg:col-span-7 space-y-4">
            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)]">
              <div className="flex items-center justify-between pb-4 border-b border-[#e8e8ed]">
                <h2 className="text-lg font-semibold text-[#1d1d1f]">
                  Sản phẩm trong túi ({itemCount})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    clearCart();
                    resetIntent();
                  }}
                  className="text-xs font-medium text-[#6e6e73] hover:text-[#e30000] bg-transparent border-0 cursor-pointer"
                >
                  Xóa toàn bộ
                </button>
              </div>

              <ul className="divide-y divide-[#e8e8ed]">
                {items.map((item) => (
                  <li key={item.sku} className="py-5 flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="size-24 shrink-0 rounded-2xl bg-[#f5f5f7] p-2 flex items-center justify-center">
                      {item.image ? (
                        <img
                          src={item.image}
                          alt={item.productName}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <Smartphone className="size-8 text-[#86868b]" aria-hidden="true" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <Link
                        to={`/products/${item.productId}`}
                        className="text-base font-semibold text-[#1d1d1f] hover:text-[#0066cc] no-underline"
                      >
                        {item.productName}
                      </Link>
                      <p className="mt-0.5 text-xs text-[#6e6e73]">
                        Màu {item.color}
                        {item.storageGb ? ` · ${item.storageGb}GB` : ''} · Bảo hành {item.warrantyMonths} tháng
                      </p>
                      <p className="mt-0.5 text-xs font-mono text-[#86868b]">SKU: {item.sku}</p>
                    </div>

                    <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                      <span className="text-base font-semibold text-[#1d1d1f]">
                        {formatVnd(item.price)}
                      </span>
                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center rounded-full border border-[#d2d2d7] bg-[#fafafc]">
                          <button
                            type="button"
                            aria-label={`Giảm số lượng ${item.productName}`}
                            onClick={() => {
                              updateQuantity(item.sku, item.quantity - 1);
                              resetIntent();
                            }}
                            className="inline-flex size-8 items-center justify-center bg-transparent border-0 cursor-pointer"
                          >
                            <Minus className="size-3.5" aria-hidden="true" />
                          </button>
                          <span className="w-7 text-center text-xs font-semibold">{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Tăng số lượng ${item.productName}`}
                            onClick={() => {
                              updateQuantity(item.sku, item.quantity + 1);
                              resetIntent();
                            }}
                            className="inline-flex size-8 items-center justify-center bg-transparent border-0 cursor-pointer"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Xóa ${item.productName}`}
                          onClick={() => {
                            removeItem(item.sku);
                            resetIntent();
                          }}
                          className="inline-flex size-9 items-center justify-center rounded-full text-[#6e6e73] hover:bg-[#fdecec] hover:text-[#e30000] bg-transparent border-0 cursor-pointer"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.05)] flex items-start gap-3 text-xs text-[#424245]">
              <Clock className="size-4 shrink-0 text-[#0071e3] mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>Cơ chế giữ chỗ minh bạch:</strong> Giá cuối cùng và phân bổ IMEI được máy chủ xác nhận nguyên tử khi bạn bấm Đặt hàng. Đơn chuyển khoản chưa thanh toán sẽ tự động hết hạn giữ chỗ sau thời gian quy định.
              </p>
            </div>
          </section>

          {/* RIGHT: Shipping & Payment Form */}
          <section aria-label="Thông tin giao hàng và thanh toán" className="lg:col-span-5">
            <div className="rounded-[28px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.08)] space-y-5">
              <h2 className="text-lg font-semibold text-[#1d1d1f]">Thông tin nhận hàng</h2>

              {savedAddresses.length > 0 && (
                <div className="rounded-2xl bg-[#f5f5f7] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1d1d1f]">
                      <MapPin className="size-3.5 text-[#0071e3]" aria-hidden="true" />
                      Chọn nhanh từ Sổ địa chỉ
                    </span>
                    <Link
                      to="/account?tab=profile"
                      className="text-[#0066cc] no-underline hover:underline"
                    >
                      Quản lý
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {savedAddresses.map((addr, idx) => (
                      <button
                        key={`${addr.label}-${idx}`}
                        type="button"
                        onClick={() => applySavedAddress(addr)}
                        className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[#1d1d1f] border border-[#d2d2d7] hover:border-[#0071e3] hover:text-[#0071e3] cursor-pointer"
                      >
                        {addr.label} {addr.isDefault ? '(Mặc định)' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#fdecec] p-3.5 text-xs text-[#c40000] flex items-start gap-2"
                >
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="chk-recipient" className="block text-xs font-medium text-[#424245] mb-1">
                      Họ tên người nhận *
                    </label>
                    <input
                      id="chk-recipient"
                      type="text"
                      value={recipient}
                      onChange={(e) => {
                        setRecipient(e.target.value);
                        resetIntent();
                      }}
                      aria-invalid={Boolean(fieldErrors.recipient)}
                      placeholder="Nguyễn Văn A"
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                    />
                    {fieldErrors.recipient && (
                      <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.recipient}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="chk-phone" className="block text-xs font-medium text-[#424245] mb-1">
                      Số điện thoại *
                    </label>
                    <input
                      id="chk-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        resetIntent();
                      }}
                      aria-invalid={Boolean(fieldErrors.phone)}
                      placeholder="0901234567"
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                    />
                    {fieldErrors.phone && (
                      <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.phone}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="chk-address" className="block text-xs font-medium text-[#424245] mb-1">
                    Địa chỉ chi tiết (Số nhà, đường) *
                  </label>
                  <input
                    id="chk-address"
                    type="text"
                    value={address}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      resetIntent();
                    }}
                    aria-invalid={Boolean(fieldErrors.address)}
                    placeholder="123 Nguyễn Huệ"
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                  {fieldErrors.address && (
                    <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.address}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    value={ward}
                    onChange={(e) => setWard(e.target.value)}
                    placeholder="Phường / Xã"
                    aria-label="Phường / Xã"
                    className="min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-xs"
                  />
                  <input
                    type="text"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="Quận / Huyện"
                    aria-label="Quận / Huyện"
                    className="min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-xs"
                  />
                  <div>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Tỉnh / Thành phố *"
                      aria-label="Tỉnh / Thành phố"
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-xs"
                    />
                    {fieldErrors.city && (
                      <p className="mt-1 text-[11px] text-[#e30000]">{fieldErrors.city}</p>
                    )}
                  </div>
                </div>

                {/* Payment Method */}
                <div className="pt-2">
                  <span className="block text-xs font-medium text-[#424245] mb-2">
                    Phương thức thanh toán
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('cod');
                        resetIntent();
                      }}
                      className={`flex items-center justify-center gap-2 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                        paymentMethod === 'cod'
                          ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                          : 'border-[#d2d2d7] bg-white text-[#1d1d1f]'
                      }`}
                    >
                      <Truck className="size-4" aria-hidden="true" />
                      Thanh toán COD
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('transfer');
                        resetIntent();
                      }}
                      className={`flex items-center justify-center gap-2 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer ${
                        paymentMethod === 'transfer'
                          ? 'border-[#0071e3] bg-[#e8f2fc] text-[#0066cc]'
                          : 'border-[#d2d2d7] bg-white text-[#1d1d1f]'
                      }`}
                    >
                      <CreditCard className="size-4" aria-hidden="true" />
                      Chuyển khoản
                    </button>
                  </div>
                </div>

                {/* Promotion Code */}
                <div>
                  <label htmlFor="chk-promo" className="block text-xs font-medium text-[#424245] mb-1">
                    Mã khuyến mãi (tùy chọn)
                  </label>
                  <div className="relative">
                    <Tag
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6e6e73]"
                      aria-hidden="true"
                    />
                    <input
                      id="chk-promo"
                      type="text"
                      value={promotionCode}
                      onChange={(e) => {
                        setPromotionCode(e.target.value.toUpperCase());
                        resetIntent();
                      }}
                      placeholder="Nhập mã ưu đãi..."
                      className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] pl-9 pr-3 text-sm font-mono uppercase"
                    />
                  </div>
                  {fieldErrors.promotionCode && (
                    <p className="mt-1 text-xs text-[#e30000]">{fieldErrors.promotionCode}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="chk-notes" className="block text-xs font-medium text-[#424245] mb-1">
                    Ghi chú giao hàng
                  </label>
                  <input
                    id="chk-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Giao giờ hành chính, gọi trước khi giao..."
                    className="w-full min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
                  />
                </div>
              </div>

              {/* Order Summary */}
              <div className="border-t border-[#e8e8ed] pt-4 space-y-2 text-sm">
                <div className="flex justify-between text-[#6e6e73]">
                  <span>Tạm tính ({itemCount} sản phẩm)</span>
                  <span>{formatVnd(subtotal)}</span>
                </div>
                <div className="flex justify-between text-[#6e6e73]">
                  <span>Phí giao hàng tiêu chuẩn</span>
                  <span className="text-[#008009] font-medium">Miễn phí</span>
                </div>
                <div className="flex justify-between border-t border-[#e8e8ed] pt-3 text-lg font-semibold text-[#1d1d1f]">
                  <span>Tổng ước tính</span>
                  <span>{formatVnd(subtotal)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={submitting || items.length === 0}
                onClick={() => {
                  if (validateForm()) setConfirmOpen(true);
                }}
                className="sk-btn sk-btn-primary sk-btn-elevated w-full min-h-[48px]"
              >
                {submitting ? 'Đang xử lý đặt hàng...' : 'Xác nhận đặt hàng'}
              </button>
            </div>
          </section>
        </div>
      )}

      <ConfirmActionModal
        open={confirmOpen}
        title="Xác nhận đặt hàng trực tuyến"
        description={`Hệ thống sẽ kiểm tra tồn kho thực tế, giữ máy và áp dụng khuyến mãi (nếu hợp lệ) cho đơn hàng ${paymentMethod === 'cod' ? 'COD' : 'Chuyển khoản'}.`}
        affectedCount={itemCount}
        affectedUnit="sản phẩm"
        affectedAmountVnd={subtotal}
        confirmLabel="Đặt hàng ngay"
        pending={submitting}
        onConfirm={() => void handleCheckout()}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}

export default CartCheckoutPage;
