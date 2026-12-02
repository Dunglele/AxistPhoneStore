import 'dotenv/config';
import { connectDB, disconnectDB } from '../config/db.js';
import { DEFAULT_BRANCH_ID, DEFAULT_LOCATIONS } from '../contracts/types.js';
import type { DeviceStatus } from '../contracts/types.js';
import { Category, Product } from '../models/core.models.js';
import { User } from '../models/user.model.js';
import {
  Device,
  DeviceEvent,
  Inventory,
  InventoryMovement,
} from '../models/operations.models.js';
import { toDecimal128 } from '../utils/money.js';
import { seedDatabase } from './seed.js';

interface CatalogVariantSeed {
  sku: string;
  color: string;
  colorHex: string;
  storageGb?: number;
  ramGb?: number;
  conditionGrade?: 'new' | 'used_a' | 'used_b';
  price: string;
  originalPrice?: string;
  cost: string;
  warrantyMonths: number;
  images: string[];
  initialQty: number;
}

interface CatalogProductSeed {
  name: string;
  slug: string;
  categoryCode: 'CAT_PHONE' | 'CAT_USED_PHONE' | 'CAT_WATCH' | 'CAT_TABLET' | 'CAT_ACCESSORY';
  brand: string;
  trackingMode: 'serialized' | 'bulk';
  violator?: string;
  tagline: string;
  description: string;
  isFeatured: boolean;
  cardTheme: 'light' | 'dark';
  specifications: Record<string, unknown>;
  variants: CatalogVariantSeed[];
}

// 23 additional diverse products (+ 7 base seed products = 30 total products across all 5 categories)
const EXTRA_23_PRODUCTS: CatalogProductSeed[] = [
  // ======================== SMARTPHONE (+9 -> 12 total) ========================
  {
    name: 'iPhone 16 Pro',
    slug: 'iphone-16-pro',
    categoryCode: 'CAT_PHONE',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Mới',
    tagline: 'Chip A18 Pro gọn gàng. Màn hình 6.3 inch ProMotion 120Hz.',
    description: 'Khung Titan chuẩn hàng không, nút Điều khiển Camera chuyên dụng và quay phim 4K 120fps Dolby Vision.',
    isFeatured: true,
    cardTheme: 'dark',
    specifications: { chip: 'Apple A18 Pro', ram: 8, screen: 6.3, battery: 3582, sim: '1 Nano SIM + eSIM', has5G: true },
    variants: [
      {
        sku: 'IP16P-128-DES',
        color: 'Titan Sa Mạc',
        colorHex: '#C5A992',
        storageGb: 128,
        ramGb: 8,
        price: '28990000',
        originalPrice: '29990000',
        cost: '24500000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro.jpg'],
        initialQty: 3,
      },
      {
        sku: 'IP16P-256-BLK',
        color: 'Titan Đen',
        colorHex: '#232325',
        storageGb: 256,
        ramGb: 8,
        price: '31990000',
        cost: '27100000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'iPhone 16',
    slug: 'iphone-16',
    categoryCode: 'CAT_PHONE',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Bán chạy',
    tagline: 'Chip A18 mạnh mẽ. Thiết kế sắc màu rực rỡ.',
    description: 'Nâng cấp vượt bậc với chip A18, nút Tác Vụ, Điều Khiển Camera và camera Fusion 48MP thế hệ mới.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: { chip: 'Apple A18', ram: 8, screen: 6.1, battery: 3561, sim: '1 Nano SIM + eSIM', has5G: true },
    variants: [
      {
        sku: 'IP16-128-ULT',
        color: 'Xanh Lưu Ly',
        colorHex: '#6E7FF3',
        storageGb: 128,
        ramGb: 8,
        price: '21990000',
        originalPrice: '22990000',
        cost: '18500000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16.jpg'],
        initialQty: 3,
      },
      {
        sku: 'IP16-256-PNK',
        color: 'Hồng',
        colorHex: '#F2A9C7',
        storageGb: 256,
        ramGb: 8,
        price: '24990000',
        cost: '21100000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'iPhone 16e',
    slug: 'iphone-16e',
    categoryCode: 'CAT_PHONE',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Giá tốt',
    tagline: 'Chip A18 & Apple Intelligence trong tầm giá dễ tiếp cận.',
    description: 'Màn hình OLED Super Retina XDR 6.1 inch, modem Apple C1 tiết kiệm pin vượt trội cùng cổng USB-C.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: { chip: 'Apple A18', ram: 8, screen: 6.1, battery: 4005, sim: '1 Nano SIM + eSIM', has5G: true },
    variants: [
      {
        sku: 'IP16E-128-WHT',
        color: 'Trắng',
        colorHex: '#F5F5F7',
        storageGb: 128,
        ramGb: 8,
        price: '16490000',
        cost: '13900000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16e.jpg'],
        initialQty: 3,
      },
      {
        sku: 'IP16E-256-BLK',
        color: 'Đen',
        colorHex: '#1D1D1F',
        storageGb: 256,
        ramGb: 8,
        price: '19490000',
        cost: '16500000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16e.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Samsung Galaxy Z Fold6',
    slug: 'samsung-galaxy-z-fold6',
    categoryCode: 'CAT_PHONE',
    brand: 'Samsung',
    trackingMode: 'serialized',
    violator: 'Màn gập AI',
    tagline: 'Mở rộng không gian làm việc 7.6 inch cùng Galaxy AI.',
    description: 'Bản lề Armor Flex mỏng nhẹ, khung nhôm Armor Aluminum bền bỉ và đa nhiệm 3 cửa sổ chuyên nghiệp.',
    isFeatured: true,
    cardTheme: 'dark',
    specifications: { chip: 'Snapdragon 8 Gen 3 for Galaxy', ram: 12, screen: 7.6, battery: 4400, sim: '2 Nano SIM', has5G: true },
    variants: [
      {
        sku: 'ZFOLD6-256-SLV',
        color: 'Xám Metal',
        colorHex: '#9FA4AA',
        storageGb: 256,
        ramGb: 12,
        price: '39990000',
        originalPrice: '43990000',
        cost: '33400000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-z-fold6.jpg'],
        initialQty: 2,
      },
      {
        sku: 'ZFOLD6-512-NVY',
        color: 'Xanh Navy',
        colorHex: '#253349',
        storageGb: 512,
        ramGb: 12,
        price: '43990000',
        cost: '36900000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-z-fold6.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Samsung Galaxy Z Flip6',
    slug: 'samsung-galaxy-z-flip6',
    categoryCode: 'CAT_PHONE',
    brand: 'Samsung',
    trackingMode: 'serialized',
    violator: 'Thời trang',
    tagline: 'Gập gọn bỏ túi. Camera 50MP FlexCam chụp rảnh tay.',
    description: 'Màn hình phụ FlexWindow đa năng, tản nhiệt buồng hơi đầu tiên trên dòng Flip và pin 4000mAh.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: { chip: 'Snapdragon 8 Gen 3 for Galaxy', ram: 12, screen: 6.7, battery: 4000, sim: '1 Nano SIM + eSIM', has5G: true },
    variants: [
      {
        sku: 'ZFLIP6-256-MNT',
        color: 'Xanh Mint',
        colorHex: '#B8E0D2',
        storageGb: 256,
        ramGb: 12,
        price: '24990000',
        originalPrice: '28990000',
        cost: '20500000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-z-flip6.jpg'],
        initialQty: 2,
      },
      {
        sku: 'ZFLIP6-512-BLU',
        color: 'Xanh Maya',
        colorHex: '#8FB2D9',
        storageGb: 512,
        ramGb: 12,
        price: '27990000',
        cost: '23100000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-z-flip6.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Samsung Galaxy S25',
    slug: 'samsung-galaxy-s25',
    categoryCode: 'CAT_PHONE',
    brand: 'Samsung',
    trackingMode: 'serialized',
    tagline: 'Flagship nhỏ gọn 6.2 inch trang bị Snapdragon 8 Elite.',
    description: 'Trọng lượng siêu nhẹ 162g, viền mỏng đều cùng trọn bộ công cụ Galaxy AI tiếng Việt tự nhiên.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: { chip: 'Snapdragon 8 Elite for Galaxy', ram: 12, screen: 6.2, battery: 4000, sim: '2 Nano SIM', has5G: true },
    variants: [
      {
        sku: 'S25-256-ICE',
        color: 'Xanh Icy',
        colorHex: '#C5D8EC',
        storageGb: 256,
        ramGb: 12,
        price: '21990000',
        originalPrice: '22990000',
        cost: '18100000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s25-sm-s931.jpg'],
        initialQty: 3,
      },
    ],
  },
  {
    name: 'OPPO Find X8 Pro',
    slug: 'oppo-find-x8-pro',
    categoryCode: 'CAT_PHONE',
    brand: 'OPPO',
    trackingMode: 'serialized',
    violator: 'Hasselblad',
    tagline: 'Hệ thống 2 camera tiềm vọng Hasselblad 50MP đỉnh cao.',
    description: 'Chip Dimensity 9400 3nm, pin Silicon-Carbon 5910mAh sạc nhanh SuperVOOC 80W và kháng nước IP69.',
    isFeatured: true,
    cardTheme: 'dark',
    specifications: { chip: 'MediaTek Dimensity 9400', ram: 16, screen: 6.78, battery: 5910, sim: '2 Nano SIM', has5G: true },
    variants: [
      {
        sku: 'OPFX8P-512-BLK',
        color: 'Đen Không Gian',
        colorHex: '#202226',
        storageGb: 512,
        ramGb: 16,
        price: '28990000',
        originalPrice: '29990000',
        cost: '24100000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/oppo-find-x8-pro.jpg'],
        initialQty: 2,
      },
      {
        sku: 'OPFX8P-512-WHT',
        color: 'Trắng Ngọc Trai',
        colorHex: '#F3F2EE',
        storageGb: 512,
        ramGb: 16,
        price: '28990000',
        cost: '24100000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/oppo-find-x8-pro.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Google Pixel 9 Pro XL',
    slug: 'google-pixel-9-pro-xl',
    categoryCode: 'CAT_PHONE',
    brand: 'Google',
    trackingMode: 'serialized',
    violator: 'Android Gốc',
    tagline: 'Nhiếp ảnh điện toán hàng đầu & Gemini AI tích hợp sâu.',
    description: 'Màn hình Super Actua 6.8 inch siêu sáng 3000 nits, hỗ trợ cập nhật Android chính hãng 7 năm.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: { chip: 'Google Tensor G4', ram: 16, screen: 6.8, battery: 5060, sim: '1 Nano SIM + eSIM', has5G: true },
    variants: [
      {
        sku: 'PX9PXL-256-OBS',
        color: 'Obsidian Đen',
        colorHex: '#222426',
        storageGb: 256,
        ramGb: 16,
        price: '27490000',
        cost: '22800000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/google-pixel-9-pro-xl-.jpg'],
        initialQty: 2,
      },
      {
        sku: 'PX9PXL-256-HZL',
        color: 'Hazel Xám',
        colorHex: '#7A807C',
        storageGb: 256,
        ramGb: 16,
        price: '27490000',
        cost: '22800000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/google-pixel-9-pro-xl-.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'OnePlus 13',
    slug: 'oneplus-13',
    categoryCode: 'CAT_PHONE',
    brand: 'OnePlus',
    trackingMode: 'serialized',
    violator: 'Pin 6000mAh',
    tagline: 'Hiệu năng mượt mà chuẩn OxygenOS. Sạc siêu tốc 100W.',
    description: 'Snapdragon 8 Elite, màn hình 2K ProXDR 120Hz đạt chuẩn DisplayMate A++ và 3 camera 50MP Hasselblad.',
    isFeatured: false,
    cardTheme: 'dark',
    specifications: { chip: 'Snapdragon 8 Elite', ram: 16, screen: 6.82, battery: 6000, sim: '2 Nano SIM', has5G: true },
    variants: [
      {
        sku: 'OP13-512-BLU',
        color: 'Midnight Ocean',
        colorHex: '#1D3557',
        storageGb: 512,
        ramGb: 16,
        price: '23990000',
        cost: '19700000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/oneplus-13.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'vivo X200 Pro',
    slug: 'vivo-x200-pro',
    categoryCode: 'CAT_PHONE',
    brand: 'vivo',
    trackingMode: 'serialized',
    violator: 'ZEISS 200MP',
    tagline: 'Ống kính tele ZEISS APO 200MP. Pin BlueVolt 6000mAh.',
    description: 'Cảm biến Sony LYT-818, chip hình ảnh V3+ quay chân dung 4K 120fps và chuẩn kháng nước IP69.',
    isFeatured: true,
    cardTheme: 'dark',
    specifications: { chip: 'MediaTek Dimensity 9400', ram: 16, screen: 6.78, battery: 6000, sim: '2 Nano SIM', has5G: true },
    variants: [
      {
        sku: 'VVX200P-512-TIT',
        color: 'Xám Titan',
        colorHex: '#8C9197',
        storageGb: 512,
        ramGb: 16,
        price: '27990000',
        originalPrice: '28990000',
        cost: '23200000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/vivo-x200-pro.jpg'],
        initialQty: 2,
      },
    ],
  },

  // ======================== SMARTPHONE THU CŨ (+4 -> 5 total) ========================
  {
    name: 'iPhone 15 Pro Max Thu Cũ',
    slug: 'iphone-15-pro-max-thu-cu',
    categoryCode: 'CAT_USED_PHONE',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Kiểm định 24 bước',
    tagline: 'Titan nguyên bản, pin từ 90%, zoom quang 5x sắc nét.',
    description: 'Máy thu cũ chính hãng VN/A, kiểm định minh bạch từng linh kiện, bảo hành 6 tháng tại AxistPhoneStore.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      chip: 'Apple A17 Pro',
      ram: 8,
      batteryHealth: 91,
      appearance: 'Như mới 99%',
      replacedParts: ['Nguyên zin'],
    },
    variants: [
      {
        sku: 'IP15PM-256-NAT-USED',
        color: 'Titan Tự Nhiên',
        colorHex: '#B6B1A8',
        storageGb: 256,
        ramGb: 8,
        conditionGrade: 'used_a',
        price: '24990000',
        originalPrice: '28990000',
        cost: '20200000',
        warrantyMonths: 6,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro-max.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'iPhone 14 Pro Thu Cũ',
    slug: 'iphone-14-pro-thu-cu',
    categoryCode: 'CAT_USED_PHONE',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Tiết kiệm',
    tagline: 'Dynamic Island & màn hình 120Hz giá cực hợp lý.',
    description: 'Khung thép không gỉ sáng bóng, camera 48MP ProRAW, kiểm định Face ID và áp suất đầy đủ.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      chip: 'Apple A16 Bionic',
      ram: 6,
      batteryHealth: 89,
      appearance: 'Đẹp 98%',
      replacedParts: ['Nguyên zin'],
    },
    variants: [
      {
        sku: 'IP14P-256-PRP-USED',
        color: 'Tím Đậm',
        colorHex: '#594F63',
        storageGb: 256,
        ramGb: 6,
        conditionGrade: 'used_a',
        price: '16990000',
        originalPrice: '19990000',
        cost: '13600000',
        warrantyMonths: 6,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-14-pro.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Samsung Galaxy S24 Ultra Thu Cũ',
    slug: 'samsung-galaxy-s24-ultra-thu-cu',
    categoryCode: 'CAT_USED_PHONE',
    brand: 'Samsung',
    trackingMode: 'serialized',
    violator: 'Đẹp 99%',
    tagline: 'Khung Titan, bút S Pen & kính chống chói Gorilla Armor.',
    description: 'Máy thu cũ chính hãng SSVN, đầy đủ Galaxy AI tiếng Việt, kiểm định màn hình không ám ố.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      chip: 'Snapdragon 8 Gen 3 for Galaxy',
      ram: 12,
      batteryHealth: 94,
      appearance: 'Như mới 99%',
      replacedParts: ['Nguyên zin'],
    },
    variants: [
      {
        sku: 'S24U-256-GRY-USED',
        color: 'Xám Titan',
        colorHex: '#8E8B84',
        storageGb: 256,
        ramGb: 12,
        conditionGrade: 'used_a',
        price: '21490000',
        originalPrice: '25990000',
        cost: '17200000',
        warrantyMonths: 6,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s24-ultra-5g-sm-s928-stylus.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Xiaomi 14 Ultra Thu Cũ',
    slug: 'xiaomi-14-ultra-thu-cu',
    categoryCode: 'CAT_USED_PHONE',
    brand: 'Xiaomi',
    trackingMode: 'serialized',
    violator: 'Leica 1 inch',
    tagline: 'Ống kính Leica Summilux khẩu độ biến thiên f/1.63–f/4.0.',
    description: 'Mặt lưng da thuần chay sang trọng, kiểm định cụm camera quang học 100% nguyên bản.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      chip: 'Snapdragon 8 Gen 3',
      ram: 16,
      batteryHealth: 92,
      appearance: 'Đẹp 98%',
      replacedParts: ['Nguyên zin'],
    },
    variants: [
      {
        sku: 'XM14U-512-BLK-USED',
        color: 'Đen Da',
        colorHex: '#1F1F21',
        storageGb: 512,
        ramGb: 16,
        conditionGrade: 'used_a',
        price: '19990000',
        originalPrice: '24990000',
        cost: '15800000',
        warrantyMonths: 6,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/xiaomi-14-ultra-new.jpg'],
        initialQty: 2,
      },
    ],
  },

  // ======================== SMARTWATCH (+3 -> 4 total) ========================
  {
    name: 'Apple Watch Series 10',
    slug: 'apple-watch-series-10',
    categoryCode: 'CAT_WATCH',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Mỏng nhất',
    tagline: 'Màn hình OLED góc nhìn rộng lớn nhất, thiết kế siêu mỏng.',
    description: 'Hỗ trợ phát hiện ngưng thở khi ngủ, cảm biến độ sâu & nhiệt độ nước và sạc nhanh 80% trong 30 phút.',
    isFeatured: true,
    cardTheme: 'light',
    specifications: {
      size: 46,
      material: 'Nhôm',
      waterResistance: '50m (WR50)',
      sensors: ['ECG', 'SpO2', 'HeartRate', 'Nhiệt độ'],
      connectivity: ['GPS', 'LTE', 'Bluetooth 5.3'],
    },
    variants: [
      {
        sku: 'AWS10-46-JET',
        color: 'Đen Bóng Jet Black',
        colorHex: '#111113',
        price: '11490000',
        cost: '9200000',
        warrantyMonths: 12,
        images: ['https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=80'],
        initialQty: 3,
      },
      {
        sku: 'AWS10-42-RG',
        color: 'Vàng Hồng',
        colorHex: '#E0B4A4',
        price: '10490000',
        cost: '8400000',
        warrantyMonths: 12,
        images: ['https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=80'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Samsung Galaxy Watch Ultra',
    slug: 'samsung-galaxy-watch-ultra',
    categoryCode: 'CAT_WATCH',
    brand: 'Samsung',
    trackingMode: 'serialized',
    violator: 'Titan 47mm',
    tagline: 'Chinh phục mọi địa hình khắc nghiệt. Chuẩn bền 10ATM.',
    description: 'Khung Titan cấp hàng không, GPS băng tần kép chính xác cao, nút Quick Button và thời lượng pin lên đến 100 giờ.',
    isFeatured: false,
    cardTheme: 'dark',
    specifications: {
      size: 47,
      material: 'Titan',
      waterResistance: '100m (10ATM / IP68)',
      sensors: ['ECG', 'SpO2', 'HeartRate', 'Nhiệt độ'],
      connectivity: ['GPS', 'LTE', 'Bluetooth 5.3'],
    },
    variants: [
      {
        sku: 'GWU-47-GRY',
        color: 'Xám Titan Cam',
        colorHex: '#5A5D61',
        price: '15990000',
        originalPrice: '16990000',
        cost: '12800000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-watch-ultra.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'Samsung Galaxy Watch7',
    slug: 'samsung-galaxy-watch7',
    categoryCode: 'CAT_WATCH',
    brand: 'Samsung',
    trackingMode: 'serialized',
    tagline: 'Chip 3nm đầu tiên trên Galaxy Watch cùng Galaxy AI sức khỏe.',
    description: 'Cảm biến BioActive thế hệ mới theo dõi điểm năng lượng, giấc ngủ chuyên sâu và nhịp tim chuẩn xác.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      size: 44,
      material: 'Nhôm',
      waterResistance: '50m (5ATM / IP68)',
      sensors: ['ECG', 'SpO2', 'HeartRate'],
      connectivity: ['GPS', 'Bluetooth 5.3'],
    },
    variants: [
      {
        sku: 'GW7-44-GRN',
        color: 'Xanh Rêu',
        colorHex: '#4E5D52',
        price: '7490000',
        originalPrice: '7990000',
        cost: '5900000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-watch7.jpg'],
        initialQty: 3,
      },
    ],
  },

  // ======================== TABLET (+3 -> 4 total) ========================
  {
    name: 'iPad Pro M4 13 inch',
    slug: 'ipad-pro-m4-13-inch',
    categoryCode: 'CAT_TABLET',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Tandem OLED',
    tagline: 'Thiết bị Apple mỏng nhất lịch sử 5.1mm. Sức mạnh chip M4.',
    description: 'Màn hình Ultra Retina XDR OLED hai lớp độ sáng đỉnh 1600 nits, hỗ trợ Apple Pencil Pro và Magic Keyboard nhôm.',
    isFeatured: true,
    cardTheme: 'dark',
    specifications: {
      chip: 'Apple M4',
      screen: 13.0,
      stylusSupport: true,
      connectivity: 'Wi-Fi + 5G',
    },
    variants: [
      {
        sku: 'IPADPM4-256-BLK',
        color: 'Đen Không Gian',
        colorHex: '#2A2A2D',
        storageGb: 256,
        ramGb: 8,
        price: '36990000',
        originalPrice: '37990000',
        cost: '31200000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-ipad-pro-13-2024.jpg'],
        initialQty: 2,
      },
      {
        sku: 'IPADPM4-512-SLV',
        color: 'Bạc',
        colorHex: '#E3E4E6',
        storageGb: 512,
        ramGb: 8,
        price: '42990000',
        cost: '36400000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-ipad-pro-13-2024.jpg'],
        initialQty: 2,
      },
    ],
  },
  {
    name: 'iPad mini A17 Pro',
    slug: 'ipad-mini-a17-pro',
    categoryCode: 'CAT_TABLET',
    brand: 'Apple',
    trackingMode: 'serialized',
    violator: 'Nhỏ gọn',
    tagline: 'Sức mạnh A17 Pro vừa vặn trong lòng bàn tay 8.3 inch.',
    description: 'Lý tưởng cho đọc sách, ghi chú nhanh bằng Apple Pencil Pro và giải trí di động với Wi-Fi 6E siêu nhanh.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      chip: 'Apple A17 Pro',
      screen: 8.3,
      stylusSupport: true,
      connectivity: 'Wi-Fi',
    },
    variants: [
      {
        sku: 'IPADMINI7-128-PRP',
        color: 'Tím Pastel',
        colorHex: '#C9C2D9',
        storageGb: 128,
        ramGb: 8,
        price: '13990000',
        cost: '11500000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/apple-ipad-mini-2024.jpg'],
        initialQty: 3,
      },
    ],
  },
  {
    name: 'Samsung Galaxy Tab S10 Ultra',
    slug: 'samsung-galaxy-tab-s10-ultra',
    categoryCode: 'CAT_TABLET',
    brand: 'Samsung',
    trackingMode: 'serialized',
    violator: 'Kèm S Pen',
    tagline: 'Màn hình Dynamic AMOLED 2X 14.6 inch chống phản chiếu.',
    description: 'Đi kèm sẵn bút S Pen kháng nước IP68, chế độ Samsung DeX thay thế laptop và tích hợp đầy đủ Galaxy AI.',
    isFeatured: false,
    cardTheme: 'dark',
    specifications: {
      chip: 'MediaTek Dimensity 9300+',
      screen: 14.6,
      stylusSupport: true,
      connectivity: 'Wi-Fi + 5G',
    },
    variants: [
      {
        sku: 'TABS10U-256-GRY',
        color: 'Xám Moonstone',
        colorHex: '#6B6E73',
        storageGb: 256,
        ramGb: 12,
        price: '31990000',
        originalPrice: '33990000',
        cost: '26400000',
        warrantyMonths: 12,
        images: ['https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-tab-s10-ultra.jpg'],
        initialQty: 2,
      },
    ],
  },

  // ======================== PHỤ KIỆN BULK (+4 -> 5 total) ========================
  {
    name: 'Pin Dự Phòng Anker MagGo 10000mAh Qi2',
    slug: 'anker-maggo-10000mah-qi2',
    categoryCode: 'CAT_ACCESSORY',
    brand: 'Anker',
    trackingMode: 'bulk',
    violator: 'Chuẩn Qi2 15W',
    tagline: 'Sạc không dây từ tính 15W kèm màn hình hiển thị thông minh.',
    description: 'Tích hợp chân đế gập tiện lợi, hiển thị phần trăm pin và thời gian sạc còn lại theo thời gian thực.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      wattage: 27,
      portType: 'MagSafe',
      voltage: '5V–15V PD',
      compatibleDevices: ['iPhone', 'Samsung Galaxy'],
    },
    variants: [
      {
        sku: 'ANK-MAGGO10K-BLK',
        color: 'Đen Nhám',
        colorHex: '#1D1D1F',
        price: '1690000',
        originalPrice: '1890000',
        cost: '1120000',
        warrantyMonths: 18,
        images: ['https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=900&q=80'],
        initialQty: 40,
      },
      {
        sku: 'ANK-MAGGO10K-WHT',
        color: 'Trắng Sứ',
        colorHex: '#F5F5F7',
        price: '1690000',
        cost: '1120000',
        warrantyMonths: 18,
        images: ['https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=900&q=80'],
        initialQty: 30,
      },
    ],
  },
  {
    name: 'Đế Sạc 3-in-1 Belkin BoostCharge Pro Qi2',
    slug: 'belkin-boostcharge-pro-3in1-qi2',
    categoryCode: 'CAT_ACCESSORY',
    brand: 'Belkin',
    trackingMode: 'bulk',
    violator: 'MFi Chính Hãng',
    tagline: 'Sạc đồng thời iPhone, Apple Watch & AirPods trên bàn làm việc.',
    description: 'Chứng nhận chuẩn Qi2 15W và sạc nhanh Apple Watch Series 10 / Ultra 2, hoàn thiện tối giản chuẩn Apple.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      wattage: 40,
      portType: 'MagSafe',
      voltage: '100-240V AC',
      compatibleDevices: ['iPhone'],
    },
    variants: [
      {
        sku: 'BLK-3IN1-WHT',
        color: 'Trắng',
        colorHex: '#F5F5F7',
        price: '3290000',
        originalPrice: '3590000',
        cost: '2350000',
        warrantyMonths: 24,
        images: ['https://images.unsplash.com/photo-1586816879360-004f5b0c51e5?auto=format&fit=crop&w=900&q=80'],
        initialQty: 25,
      },
    ],
  },
  {
    name: 'Củ Sạc Apple 35W Dual USB-C Chính Hãng',
    slug: 'apple-35w-dual-usbc-adapter',
    categoryCode: 'CAT_ACCESSORY',
    brand: 'Apple',
    trackingMode: 'bulk',
    tagline: '2 cổng USB-C nhỏ gọn sạc đồng thời iPhone và iPad / MacBook Air.',
    description: 'Phụ kiện chính hãng Apple VN/A phân bổ công suất thông minh, bảo vệ quá dòng và quá nhiệt tuyệt đối.',
    isFeatured: false,
    cardTheme: 'light',
    specifications: {
      wattage: 35,
      portType: 'USB-C PD',
      voltage: '100-240V AC',
      compatibleDevices: ['iPhone', 'iPad', 'MacBook'],
    },
    variants: [
      {
        sku: 'APL-35W-DUAL-WHT',
        color: 'Trắng Apple',
        colorHex: '#FFFFFF',
        price: '1490000',
        originalPrice: '1690000',
        cost: '1050000',
        warrantyMonths: 12,
        images: ['https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=900&q=80'],
        initialQty: 45,
      },
    ],
  },
  {
    name: 'Củ Sạc UGREEN Nexode Pro 100W GaN 3 Cổng',
    slug: 'ugreen-nexode-pro-100w-gan',
    categoryCode: 'CAT_ACCESSORY',
    brand: 'UGREEN',
    trackingMode: 'bulk',
    violator: 'Công suất 100W',
    tagline: 'Một củ sạc duy nhất cho MacBook Pro, iPhone và Galaxy Ultra.',
    description: 'Chip GaNInfinity thế hệ mới kích thước giảm 45%, hỗ trợ PD 3.0 & PPS 45W siêu nhanh cho Samsung.',
    isFeatured: false,
    cardTheme: 'dark',
    specifications: {
      wattage: 100,
      portType: 'USB-C + USB-A',
      voltage: '100-240V AC',
      compatibleDevices: ['iPhone', 'Samsung Galaxy', 'iPad', 'MacBook'],
    },
    variants: [
      {
        sku: 'UGR-NEX100W-GRY',
        color: 'Xám Không Gian',
        colorHex: '#4A4B4E',
        price: '1290000',
        originalPrice: '1490000',
        cost: '820000',
        warrantyMonths: 18,
        images: ['https://images.unsplash.com/photo-1625723044792-44de16ccb4e9?auto=format&fit=crop&w=900&q=80'],
        initialQty: 60,
      },
    ],
  },
];

export async function seedCatalog30(): Promise<{
  totalProducts: number;
  productsAdded: number;
  devicesAdded: number;
  inventoryRecords: number;
}> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo catalog seed in NODE_ENV=production.');
  }

  await seedDatabase();

  const [categories, warehouseUser] = await Promise.all([
    Category.find({}).lean(),
    User.findOne({ email: 'warehouse@axist.vn' }).lean(),
  ]);
  const catByCode = new Map(categories.map((c) => [c.code, c._id]));

  let productsAdded = 0;
  let devicesAdded = 0;
  let imeiCounter = 1;
  const now = new Date();

  for (const prodDef of EXTRA_23_PRODUCTS) {
    const categoryId = catByCode.get(prodDef.categoryCode);
    if (!categoryId) {
      throw new Error(`Missing category ${prodDef.categoryCode}`);
    }

    let product = await Product.findOne({ slug: prodDef.slug }).lean();
    if (!product) {
      const prices = prodDef.variants.map((v) => BigInt(v.price));
      const minPrice = prices.reduce((a, b) => (a < b ? a : b)).toString();

      const created = await Product.create({
        name: prodDef.name,
        slug: prodDef.slug,
        categoryId,
        brand: prodDef.brand,
        trackingMode: prodDef.trackingMode,
        violator: prodDef.violator,
        tagline: prodDef.tagline,
        description: prodDef.description,
        isFeatured: prodDef.isFeatured,
        cardTheme: prodDef.cardTheme,
        specifications: prodDef.specifications,
        variants: prodDef.variants.map((v) => ({
          sku: v.sku,
          color: v.color,
          colorHex: v.colorHex,
          storageGb: v.storageGb,
          ramGb: v.ramGb,
          conditionGrade: v.conditionGrade,
          price: toDecimal128(v.price),
          originalPrice: v.originalPrice ? toDecimal128(v.originalPrice) : undefined,
          warrantyMonths: v.warrantyMonths,
          images: v.images,
          active: true,
        })),
        minPrice: toDecimal128(minPrice),
        active: true,
        schemaVersion: 1,
      });
      product = created.toObject();
      productsAdded += 1;
    }

    // Seed Devices (serialized) or Inventory (bulk) idempotently
    for (const v of prodDef.variants) {
      if (prodDef.trackingMode === 'serialized') {
        const existingCount = await Device.countDocuments({
          sku: v.sku,
          branchId: DEFAULT_BRANCH_ID,
          ownership: 'store',
        });

        const needed = Math.max(0, v.initialQty - existingCount);
        const skuBaseCounter = imeiCounter;
        imeiCounter += v.initialQty;

        for (let k = 0; k < needed; k += 1) {
          const imei = `3508800000${String(skuBaseCounter + existingCount + k).padStart(5, '0')}`;

          const existsImei = await Device.findOne({ imei }).lean();
          if (existsImei) continue;

          const dev = await Device.create({
            sku: v.sku,
            productId: product._id,
            branchId: DEFAULT_BRANCH_ID,
            locationId: DEFAULT_LOCATIONS.SALES,
            imei,
            identifiers: [`imei:${imei}`],
            status: 'available',
            ownership: 'store',
            condition: {
              grade: prodDef.categoryCode === 'CAT_USED_PHONE' ? 'like_new' : 'new',
              batteryHealth: prodDef.categoryCode === 'CAT_USED_PHONE' ? 92 : 100,
            },
            currentCost: toDecimal128(v.cost),
          });
          devicesAdded += 1;

          await DeviceEvent.create({
            deviceId: dev._id,
            type: 'import',
            occurredAt: new Date(now.getTime() - 10 * 86400_000),
            actorId: warehouseUser?._id,
            actorName: warehouseUser?.name ?? 'Phạm Quốc Kho',
            sourceType: 'goods_receipt',
            sourceId: `GR-CAT30-${v.sku}`,
            sourceCode: `GR-CAT30-${v.sku}`,
            toStatus: 'available',
            branchId: DEFAULT_BRANCH_ID,
            locationId: DEFAULT_LOCATIONS.SALES,
            amount: toDecimal128(v.cost),
          });
        }

        // Exact reconciliation of Inventory bucket for this SKU
        const counts = await Device.aggregate<{ _id: DeviceStatus; count: number }>([
          { $match: { sku: v.sku, branchId: DEFAULT_BRANCH_ID, ownership: 'store' } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ]);
        const bucket = { stock: 0, reserved: 0, shipped: 0, quarantined: 0 };
        for (const c of counts) {
          if (c._id === 'available') bucket.stock = c.count;
          else if (c._id === 'reserved') bucket.reserved = c.count;
          else if (c._id === 'shipped') bucket.shipped = c.count;
          else if (c._id === 'quarantined') bucket.quarantined = c.count;
        }
        await Inventory.updateOne(
          { sku: v.sku, branchId: DEFAULT_BRANCH_ID },
          {
            $set: {
              productId: product._id,
              trackingMode: 'serialized',
              stock: bucket.stock,
              reserved: bucket.reserved,
              shipped: bucket.shipped,
              quarantined: bucket.quarantined,
            },
          },
          { upsert: true },
        );
      } else {
        const existingBulk = await Inventory.findOne({
          sku: v.sku,
          branchId: DEFAULT_BRANCH_ID,
        }).lean();
        if (!existingBulk) {
          await Inventory.create({
            sku: v.sku,
            productId: product._id,
            trackingMode: 'bulk',
            branchId: DEFAULT_BRANCH_ID,
            stock: v.initialQty,
            reserved: 0,
            shipped: 0,
            quarantined: 0,
          });
          await InventoryMovement.create({
            sku: v.sku,
            productId: product._id,
            branchId: DEFAULT_BRANCH_ID,
            type: 'import',
            bucket: 'stock',
            delta: v.initialQty,
            sourceType: 'seed_goods_receipt',
            sourceId: `GR-CAT30-${v.sku}`,
            actorId: warehouseUser?._id,
            notes: 'Khởi tạo tồn kho phụ kiện catalog 30 sản phẩm',
            occurredAt: new Date(now.getTime() - 10 * 86400_000),
          });
        }
      }
    }
  }

  return {
    totalProducts: await Product.countDocuments(),
    productsAdded,
    devicesAdded,
    inventoryRecords: await Inventory.countDocuments(),
  };
}

if (import.meta.main) {
  try {
    await connectDB();
    const res = await seedCatalog30();
    console.log('[seed:catalog30] Completed successfully:', res);
  } catch (err) {
    console.error('[seed:catalog30] Failed:', err);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
}
