import type {
  RelatedShelfConfigDTO,
  ShelfCardIconName,
  ShelfEditorialCardDTO,
  StorefrontShelfDTO,
  StorefrontShelvesConfigDTO,
} from '../../contracts/types';

export const SHELF_ICON_OPTIONS: Array<{ value: ShelfCardIconName; label: string }> = [
  { value: 'none', label: 'Không dùng icon' },
  { value: 'check-circle', label: 'Kiểm định (CheckCircle)' },
  { value: 'scan-line', label: 'Quét IMEI (ScanLine)' },
  { value: 'shield-check', label: 'Bảo hành (ShieldCheck)' },
  { value: 'refresh-cw', label: 'Thu cũ đổi mới (RefreshCw)' },
  { value: 'truck', label: 'Giao hàng (Truck)' },
  { value: 'sparkles', label: 'Nổi bật (Sparkles)' },
  { value: 'award', label: 'Chính hãng (Award)' },
  { value: 'credit-card', label: 'Trả góp / Thanh toán (CreditCard)' },
  { value: 'headphones', label: 'Tư vấn chuyên gia (Headphones)' },
  { value: 'smartphone', label: 'Smartphone (Smartphone)' },
  { value: 'zap', label: 'Nhanh / Hiệu năng (Zap)' },
  { value: 'gift', label: 'Quà tặng (Gift)' },
  { value: 'tag', label: 'Ưu đãi (Tag)' },
];

export const DEFAULT_RELATED_SHELF_CONFIG: RelatedShelfConfigDTO = {
  enabled: true,
  mainTitle: 'Sản phẩm liên quan.',
  secondaryTemplate: 'Khám phá thêm lựa chọn nổi bật trong {category} và hệ sinh thái Axist.',
  fallbackSecondary: 'Có thể bạn cũng sẽ yêu thích.',
  actionLabel: 'Xem thêm →',
  limit: 8,
};

export const DEFAULT_STOREFRONT_SHELVES_LIST: StorefrontShelfDTO[] = [
  {
    id: 'shelf-latest',
    enabled: true,
    mainTitle: 'Sản phẩm mới nhất.',
    secondaryTitle: 'Hiệu năng đỉnh cao, minh bạch từng IMEI.',
    actionLabel: 'Xem tất cả →',
    actionTo: '/products',
    scrollStep: 420,
    productSource: 'featured',
    productCardStyle: 'editorial',
    productEditorialTheme: 'auto',
    productLimit: 10,
    emptyTitle: 'Chưa có sản phẩm nổi bật',
    emptyDescription: 'Sản phẩm mới sẽ sớm xuất hiện tại đây.',
    leadingSlots: [],
    trailingSlots: [],
  },
  {
    id: 'shelf-featured',
    enabled: true,
    mainTitle: 'Lựa chọn nổi bật.',
    secondaryTitle: 'Đủ phiên bản, đủ sắc màu.',
    scrollStep: 333,
    productSource: 'all',
    productCardStyle: 'product',
    productEditorialTheme: 'auto',
    productLimit: 12,
    emptyTitle: 'Danh mục đang trống',
    emptyDescription: 'Vui lòng quay lại sau.',
    leadingSlots: [],
    trailingSlots: [],
  },
  {
    id: 'shelf-tradein',
    enabled: true,
    mainTitle: 'Thu cũ kiểm định.',
    secondaryTitle: 'Định giá minh bạch, bảo toàn vòng đời thiết bị.',
    scrollStep: 360,
    productSource: 'used',
    productCardStyle: 'product',
    productEditorialTheme: 'auto',
    productLimit: 10,
    leadingSlots: [
      {
        id: 'slot-tradein-lead',
        kind: 'editorial',
        card: {
          id: 'card-tradein-lead',
          size: 'default',
          theme: 'dark',
          eyebrow: 'THU CŨ ĐỔI MỚI',
          eyebrowTone: 'orange',
          title: 'Nâng đời dễ dàng với máy đã kiểm định 24 bước.',
          description:
            'Công khai dung lượng pin, tình trạng linh kiện nguyên bản và lịch sử IMEI rõ ràng trước khi mua.',
          priceText: 'Bảo hành tối thiểu 6 tháng',
          imageSrc: 'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro.jpg',
          imageAlt: 'Thiết bị thu cũ kiểm định 24 bước',
          to: '/products?category=smartphone-thu-cu',
          indicator: 'chevron',
        },
      },
    ],
    trailingSlots: [
      {
        id: 'slot-tradein-trail',
        kind: 'editorial',
        card: {
          id: 'card-tradein-trail',
          size: 'default',
          theme: 'light',
          eyebrow: 'QUY TRÌNH MINH BẠCH',
          eyebrowTone: 'default',
          title: 'Định giá tại quầy. Thanh toán tách bạch.',
          description:
            'Kỹ thuật viên kiểm định trực tiếp, quản lý duyệt giá và ghi nhận chứng từ mua lại minh bạch.',
          imageSrc:
            'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=900&q=80',
          imageAlt: 'Quy trình kiểm định thu cũ tại quầy',
          to: '/contact',
          indicator: 'external',
        },
      },
    ],
  },
  {
    id: 'shelf-services',
    enabled: true,
    mainTitle: 'Chỉ có tại AxistPhoneStore.',
    secondaryTitle: 'Dịch vụ trọn gói.',
    scrollStep: 420,
    productSource: 'none',
    productCardStyle: 'editorial',
    productEditorialTheme: 'auto',
    leadingSlots: [
      {
        id: 'slot-srv-1',
        kind: 'editorial',
        card: {
          id: 'card-srv-1',
          size: 'default',
          theme: 'light',
          backgroundColor: '#ffffff',
          icon: 'check-circle',
          iconColor: '#008009',
          eyebrow: 'KIỂM ĐỊNH 24 BƯỚC',
          eyebrowTone: 'default',
          title: 'Mỗi thiết bị đều vượt qua quy trình kiểm tra nghiêm ngặt.',
          description:
            'Từ ngoại hình, màn hình, Face ID đến sức khỏe pin — mọi thông số kỹ thuật được lưu trữ chính xác.',
          to: '/products?category=smartphone-thu-cu',
          indicator: 'plus',
        },
      },
      {
        id: 'slot-srv-stack',
        kind: 'stack',
        stackCards: [
          {
            id: 'card-srv-stack-1',
            size: 'half',
            theme: 'light',
            backgroundColor: '#e8f2fc',
            textColor: '#00224d',
            icon: 'scan-line',
            iconColor: '#0071e3',
            title: 'Tra cứu vòng đời IMEI.',
            description: 'Theo dõi xuyên suốt từ nhập kho, bán hàng đến bảo hành.',
            to: '/account/orders',
            indicator: 'chevron',
          },
          {
            id: 'card-srv-stack-2',
            size: 'half',
            theme: 'light',
            backgroundColor: '#e8f6ea',
            textColor: '#103819',
            icon: 'shield-check',
            iconColor: '#008009',
            title: 'Bảo hành theo đơn bán.',
            description: 'Tự động đối chiếu ngày mua, thời hạn và phụ kiện tiếp nhận.',
            to: '/account/orders',
            indicator: 'chevron',
          },
        ],
      },
      {
        id: 'slot-srv-3',
        kind: 'editorial',
        card: {
          id: 'card-srv-3',
          size: 'default',
          theme: 'light',
          backgroundColor: '#fff4eb',
          textColor: '#571f00',
          icon: 'refresh-cw',
          iconColor: '#b64400',
          eyebrow: 'THU CŨ ĐỔI MỚI',
          eyebrowTone: 'default',
          title: 'Tái sử dụng định danh, bảo toàn lịch sử máy.',
          description:
            'Thiết bị thu cũ vào khu cách ly kiểm định kỹ thuật trước khi được quản lý duyệt tái bán.',
          to: '/products?category=smartphone-thu-cu',
          indicator: 'chevron',
        },
      },
      {
        id: 'slot-srv-4',
        kind: 'editorial',
        card: {
          id: 'card-srv-4',
          size: 'default',
          theme: 'dark',
          backgroundColor: '#1d1d1f',
          icon: 'truck',
          iconColor: '#2997ff',
          eyebrow: 'GIAO HÀNG & COD',
          eyebrowTone: 'default',
          title: 'Xuất kho đúng IMEI. Giao hàng toàn quốc.',
          description:
            'Kiểm tra đúng mã máy trước khi bàn giao vận chuyển, tách bạch trạng thái giao hàng và đối soát COD.',
          to: '/cart',
          indicator: 'chevron',
        },
      },
      {
        id: 'slot-srv-5',
        kind: 'editorial',
        card: {
          id: 'card-srv-5',
          size: 'wide',
          theme: 'light',
          backgroundColor: '#ffffff',
          eyebrow: 'KHO HÀNG THỰC TẾ',
          eyebrowTone: 'default',
          title: 'Tồn kho chuẩn xác theo từng SKU và chi nhánh.',
          description:
            'Cập nhật tồn khả dụng tức thời giữa bán hàng tại quầy POS và đặt hàng trực tuyến — không bán vượt tồn.',
          imageSrc: 'https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s25-ultra-sm-s938.jpg',
          imageAlt: 'Quản lý tồn kho chuẩn xác tại AxistPhoneStore',
          to: '/products',
          indicator: 'chevron',
        },
      },
    ],
    trailingSlots: [],
  },
];

export const DEFAULT_STOREFRONT_SHELVES_CONFIG: StorefrontShelvesConfigDTO = {
  shelves: DEFAULT_STOREFRONT_SHELVES_LIST,
  relatedShelf: DEFAULT_RELATED_SHELF_CONFIG,
};

export function cloneShelvesConfig(
  cfg: StorefrontShelvesConfigDTO,
): StorefrontShelvesConfigDTO {
  return JSON.parse(JSON.stringify(cfg)) as StorefrontShelvesConfigDTO;
}

export function createNewEditorialCard(size: 'default' | 'wide' | 'half' = 'default'): ShelfEditorialCardDTO {
  const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `card-${uid}`,
    size,
    theme: 'light',
    backgroundColor: '#ffffff',
    eyebrow: size === 'half' ? undefined : 'ĐIỂM NỔI BẬT',
    eyebrowTone: 'default',
    title: size === 'half' ? 'Tiêu đề thẻ nhỏ.' : 'Tiêu đề thẻ nội dung mới.',
    description: 'Nhập mô tả ngắn gọn để thu hút khách hàng trên cửa hàng.',
    to: '/products',
    indicator: 'chevron',
  };
}

export function createShelfTemplate(
  preset: 'editorial_products' | 'product_cards' | 'editorial_cards' | 'mixed_bookend',
): StorefrontShelfDTO {
  const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  if (preset === 'editorial_products') {
    return {
      id: `shelf-ed-${uid}`,
      enabled: true,
      mainTitle: 'Bộ sưu tập mới.',
      secondaryTitle: 'Trải nghiệm thiết kế tràn khung đặc trưng.',
      actionLabel: 'Xem tất cả →',
      actionTo: '/products',
      scrollStep: 420,
      productSource: 'featured',
      productCardStyle: 'editorial',
      productEditorialTheme: 'auto',
      productLimit: 8,
      emptyTitle: 'Chưa có sản phẩm',
      emptyDescription: 'Hãy gắn cờ nổi bật hoặc chọn sản phẩm thủ công.',
      leadingSlots: [],
      trailingSlots: [],
    };
  }
  if (preset === 'product_cards') {
    return {
      id: `shelf-prod-${uid}`,
      enabled: true,
      mainTitle: 'Gợi ý cho bạn.',
      secondaryTitle: 'Đủ phiên bản, đủ sắc màu.',
      actionLabel: 'Khám phá →',
      actionTo: '/products',
      scrollStep: 333,
      productSource: 'all',
      productCardStyle: 'product',
      productEditorialTheme: 'auto',
      productLimit: 10,
      emptyTitle: 'Chưa có sản phẩm phù hợp',
      emptyDescription: 'Vui lòng chọn lại nguồn sản phẩm.',
      leadingSlots: [],
      trailingSlots: [],
    };
  }
  if (preset === 'mixed_bookend') {
    return {
      id: `shelf-mix-${uid}`,
      enabled: true,
      mainTitle: 'Ưu đãi đặc biệt.',
      secondaryTitle: 'Kết hợp thẻ chiến dịch và sản phẩm thực tế.',
      scrollStep: 360,
      productSource: 'featured',
      productCardStyle: 'product',
      productEditorialTheme: 'auto',
      productLimit: 6,
      leadingSlots: [
        {
          id: `slot-lead-${uid}`,
          kind: 'editorial',
          card: {
            id: `card-lead-${uid}`,
            size: 'default',
            theme: 'dark',
            backgroundColor: '#1d1d1f',
            eyebrow: 'CHIẾN DỊCH NỔI BẬT',
            eyebrowTone: 'orange',
            title: 'Ưu đãi giới hạn dành riêng cho thành viên.',
            description: 'Chính sách bảo hành chính hãng và giao hàng miễn phí toàn quốc.',
            to: '/products',
            indicator: 'chevron',
          },
        },
      ],
      trailingSlots: [],
    };
  }
  return {
    id: `shelf-custom-${uid}`,
    enabled: true,
    mainTitle: 'Dịch vụ & Trải nghiệm.',
    secondaryTitle: 'Tùy biến hoàn toàn bằng thẻ Editorial.',
    scrollStep: 420,
    productSource: 'none',
    productCardStyle: 'editorial',
    productEditorialTheme: 'auto',
    leadingSlots: [
      {
        id: `slot-1-${uid}`,
        kind: 'editorial',
        card: {
          id: `card-1-${uid}`,
          size: 'default',
          theme: 'light',
          backgroundColor: '#ffffff',
          icon: 'sparkles',
          iconColor: '#0071e3',
          eyebrow: 'ĐỘC QUYỀN',
          eyebrowTone: 'default',
          title: 'Trải nghiệm mua sắm chuẩn Apple Store.',
          description: 'Chỉnh sửa tiêu đề, màu sắc, biểu tượng và hình ảnh trực tiếp trong quản trị.',
          to: '/products',
          indicator: 'chevron',
        },
      },
    ],
    trailingSlots: [],
  };
}
