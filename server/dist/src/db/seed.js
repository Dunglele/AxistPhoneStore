import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/db.js';
import { runMigrations } from './migrate.js';
import { DEFAULT_BRANCH_ID, DEFAULT_LOCATIONS } from '../contracts/types.js';
import { toDecimal128 } from '../utils/money.js';
import { buildDeviceIdentifiers } from '../utils/sanitize.js';
import { User } from '../models/user.model.js';
import { Branch, Location, Category, Product, Customer, Supplier, } from '../models/core.models.js';
import { Device, DeviceEvent, Inventory, InventoryMovement, Order, Payment, Shipment, Warranty, TradeIn, Promotion, ShiftClosing, } from '../models/operations.models.js';
const DEMO_USERS = [
    {
        name: 'Nguyễn Quản Trị',
        email: 'admin@axist.vn',
        role: 'admin',
        roles: ['admin'],
        canViewCost: true,
    },
    {
        name: 'Trần Minh Quản Lý',
        email: 'manager@axist.vn',
        role: 'manager',
        roles: ['manager'],
        canViewCost: true,
    },
    {
        name: 'Lê Thu Hà (Bán hàng)',
        email: 'sales@axist.vn',
        role: 'sales',
        roles: ['sales'],
        canViewCost: false,
    },
    {
        name: 'Phạm Quốc Kho',
        email: 'warehouse@axist.vn',
        role: 'warehouse',
        roles: ['warehouse'],
        canViewCost: false,
    },
    {
        name: 'Hoàng Kỹ Thuật',
        email: 'tech@axist.vn',
        role: 'technician',
        roles: ['technician'],
        canViewCost: false,
    },
    {
        name: 'Vũ Mai Thu Ngân',
        email: 'cashier@axist.vn',
        role: 'cashier',
        roles: ['cashier'],
        canViewCost: false,
    },
    {
        name: 'Đỗ Anh Tuấn',
        email: 'customer@axist.vn',
        role: 'customer',
        roles: ['customer'],
        canViewCost: false,
    },
];
const SEED_CATEGORIES = [
    {
        code: 'CAT_PHONE',
        name: 'Smartphone',
        slug: 'smartphone',
        description: 'Điện thoại thông minh mới chính hãng, quản lý theo từng IMEI 15 số.',
        trackingMode: 'serialized',
        attributes: [
            { key: 'chip', label: 'Vi xử lý', type: 'string', required: true, filterable: true, displayOrder: 1 },
            { key: 'ram', label: 'RAM', type: 'number', required: true, unit: 'GB', filterable: true, displayOrder: 2 },
            { key: 'screen', label: 'Màn hình', type: 'number', required: true, unit: 'inch', filterable: true, displayOrder: 3 },
            { key: 'battery', label: 'Dung lượng pin', type: 'number', required: false, unit: 'mAh', filterable: false, displayOrder: 4 },
            {
                key: 'sim',
                label: 'Hỗ trợ SIM',
                type: 'enum',
                required: false,
                options: ['1 Nano SIM + eSIM', '2 Nano SIM', 'Dual eSIM'],
                filterable: true,
                displayOrder: 5,
            },
            { key: 'has5G', label: 'Hỗ trợ 5G', type: 'boolean', required: false, filterable: true, displayOrder: 6 },
        ],
    },
    {
        code: 'CAT_USED_PHONE',
        name: 'Smartphone Thu Cũ',
        slug: 'smartphone-thu-cu',
        description: 'Điện thoại đã qua sử dụng kiểm định minh bạch ngoại hình và pin.',
        trackingMode: 'serialized',
        attributes: [
            { key: 'chip', label: 'Vi xử lý', type: 'string', required: true, filterable: true, displayOrder: 1 },
            { key: 'ram', label: 'RAM', type: 'number', required: true, unit: 'GB', filterable: true, displayOrder: 2 },
            { key: 'batteryHealth', label: 'Tình trạng pin tối thiểu', type: 'number', required: true, unit: '%', filterable: true, displayOrder: 3 },
            {
                key: 'appearance',
                label: 'Ngoại hình',
                type: 'enum',
                required: true,
                options: ['Như mới 99%', 'Đẹp 98%', 'Trầy nhẹ 95%'],
                filterable: true,
                displayOrder: 4,
            },
            {
                key: 'replacedParts',
                label: 'Linh kiện đã thay',
                type: 'array',
                required: false,
                options: ['Nguyên zin', 'Pin mới', 'Màn hình chính hãng'],
                filterable: false,
                displayOrder: 5,
            },
        ],
    },
    {
        code: 'CAT_WATCH',
        name: 'Smartwatch',
        slug: 'smartwatch',
        description: 'Đồng hồ thông minh theo dõi sức khỏe và kết nối di động.',
        trackingMode: 'serialized',
        attributes: [
            { key: 'size', label: 'Kích thước mặt', type: 'number', required: true, unit: 'mm', filterable: true, displayOrder: 1 },
            {
                key: 'material',
                label: 'Chất liệu vỏ',
                type: 'enum',
                required: true,
                options: ['Nhôm', 'Titan', 'Thép không gỉ'],
                filterable: true,
                displayOrder: 2,
            },
            { key: 'waterResistance', label: 'Kháng nước', type: 'string', required: false, filterable: false, displayOrder: 3 },
            {
                key: 'sensors',
                label: 'Cảm biến',
                type: 'array',
                required: false,
                options: ['ECG', 'SpO2', 'HeartRate', 'Nhiệt độ'],
                filterable: true,
                displayOrder: 4,
            },
            {
                key: 'connectivity',
                label: 'Kết nối',
                type: 'array',
                required: true,
                options: ['GPS', 'LTE', 'Bluetooth 5.3'],
                filterable: true,
                displayOrder: 5,
            },
        ],
    },
    {
        code: 'CAT_TABLET',
        name: 'Tablet',
        slug: 'tablet',
        description: 'Máy tính bảng hiệu năng cao phục vụ học tập và sáng tạo.',
        trackingMode: 'serialized',
        attributes: [
            { key: 'chip', label: 'Vi xử lý', type: 'string', required: true, filterable: true, displayOrder: 1 },
            { key: 'screen', label: 'Màn hình', type: 'number', required: true, unit: 'inch', filterable: true, displayOrder: 2 },
            { key: 'stylusSupport', label: 'Hỗ trợ bút cảm ứng', type: 'boolean', required: true, filterable: true, displayOrder: 3 },
            {
                key: 'connectivity',
                label: 'Kết nối mạng',
                type: 'enum',
                required: true,
                options: ['Wi-Fi', 'Wi-Fi + 5G'],
                filterable: true,
                displayOrder: 4,
            },
        ],
    },
    {
        code: 'CAT_ACCESSORY',
        name: 'Phụ kiện',
        slug: 'phu-kien',
        description: 'Củ sạc nhanh, cáp, ốp lưng quản lý tồn kho theo số lượng.',
        trackingMode: 'bulk',
        attributes: [
            { key: 'wattage', label: 'Công suất', type: 'number', required: true, unit: 'W', filterable: true, displayOrder: 1 },
            {
                key: 'portType',
                label: 'Chuẩn kết nối',
                type: 'enum',
                required: true,
                options: ['USB-C PD', 'USB-C + USB-A', 'MagSafe'],
                filterable: true,
                displayOrder: 2,
            },
            { key: 'voltage', label: 'Điện áp', type: 'string', required: false, filterable: false, displayOrder: 3 },
            {
                key: 'compatibleDevices',
                label: 'Tương thích',
                type: 'array',
                required: false,
                options: ['iPhone', 'Samsung Galaxy', 'iPad', 'MacBook'],
                filterable: true,
                displayOrder: 4,
            },
        ],
    },
];
export async function seedDatabase(db) {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('Refusing to run demo seed script in NODE_ENV=production.');
    }
    const targetDb = db || mongoose.connection.db;
    if (!targetDb) {
        throw new Error('MongoDB connection must be established before seeding.');
    }
    await runMigrations(targetDb);
    // 1. Branch & Locations
    await Branch.updateOne({ code: DEFAULT_BRANCH_ID }, {
        $setOnInsert: {
            code: DEFAULT_BRANCH_ID,
            name: 'Axist Flagship — Quận 1, TP.HCM',
            address: '128 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
            phone: '02838889999',
            active: true,
        },
    }, { upsert: true });
    const locationDefs = [
        { code: DEFAULT_LOCATIONS.SALES, name: 'Khu trưng bày & bán hàng', kind: 'sales' },
        { code: DEFAULT_LOCATIONS.STORAGE, name: 'Kho lưu trữ chính', kind: 'storage' },
        { code: DEFAULT_LOCATIONS.QUARANTINE, name: 'Khu cách ly kiểm định', kind: 'quarantine' },
    ];
    for (const loc of locationDefs) {
        await Location.updateOne({ branchId: DEFAULT_BRANCH_ID, code: loc.code }, {
            $setOnInsert: {
                code: loc.code,
                branchId: DEFAULT_BRANCH_ID,
                name: loc.name,
                kind: loc.kind,
                active: true,
            },
        }, { upsert: true });
    }
    // 2. Customers (create before demo users so customer@axist.vn links cleanly)
    const customerDefs = [
        {
            fullName: 'Đỗ Anh Tuấn',
            phoneNormalized: '0909123456',
            emailNormalized: 'customer@axist.vn',
            addresses: [
                {
                    label: 'Nhà riêng',
                    recipient: 'Đỗ Anh Tuấn',
                    phone: '0909123456',
                    address: '45 Lê Lợi, Phường Bến Nghé, Quận 1, TP.HCM',
                    isDefault: true,
                },
            ],
            notes: 'Khách hàng thành viên ưu tiên',
        },
        {
            fullName: 'Nguyễn Thị Minh Châu',
            phoneNormalized: '0918222333',
            emailNormalized: 'minhchau.nguyen@example.vn',
            addresses: [
                {
                    label: 'Văn phòng',
                    recipient: 'Nguyễn Thị Minh Châu',
                    phone: '0918222333',
                    address: '210 Võ Văn Tần, Quận 3, TP.HCM',
                    isDefault: true,
                },
            ],
        },
        {
            fullName: 'Lê Hoàng Nam',
            phoneNormalized: '0938444555',
            emailNormalized: 'hoangnam.le@example.vn',
            addresses: [
                {
                    label: 'Nhà riêng',
                    recipient: 'Lê Hoàng Nam',
                    phone: '0938444555',
                    address: '88 Phan Xích Long, Phú Nhuận, TP.HCM',
                    isDefault: true,
                },
            ],
        },
    ];
    const customerMap = new Map();
    for (const c of customerDefs) {
        const existing = await Customer.findOne({ emailNormalized: c.emailNormalized }).lean();
        if (existing) {
            customerMap.set(c.emailNormalized, existing._id);
        }
        else {
            const created = await Customer.create(c);
            customerMap.set(c.emailNormalized, created._id);
        }
    }
    // 3. Demo Users (bcrypt 12 rounds)
    const passwordHash = await bcrypt.hash('Axist@2026', 12);
    const userMap = new Map();
    for (const u of DEMO_USERS) {
        const existing = await User.findOne({ email: u.email }).lean();
        if (existing) {
            userMap.set(u.email, existing._id);
        }
        else {
            const created = await User.create({
                name: u.name,
                email: u.email,
                passwordHash,
                role: u.role,
                roles: u.roles,
                canViewCost: u.canViewCost,
                customerId: u.email === 'customer@axist.vn' ? customerMap.get('customer@axist.vn') : undefined,
                active: true,
                sessionVersion: 1,
            });
            userMap.set(u.email, created._id);
        }
    }
    const adminId = userMap.get('admin@axist.vn');
    const managerId = userMap.get('manager@axist.vn');
    const salesId = userMap.get('sales@axist.vn');
    const warehouseId = userMap.get('warehouse@axist.vn');
    const techId = userMap.get('tech@axist.vn');
    const cashierId = userMap.get('cashier@axist.vn');
    const primaryCustomerId = customerMap.get('customer@axist.vn');
    const secondCustomerId = customerMap.get('minhchau.nguyen@example.vn');
    const thirdCustomerId = customerMap.get('hoangnam.le@example.vn');
    // 4. Suppliers
    const supplierDefs = [
        {
            code: 'SUP-APPLE-VN',
            name: 'Apple Authorized Distributor Vietnam',
            contactName: 'Phạm Hữu Tín',
            phone: '02839100100',
            email: 'orders@apple-dist.vn',
            address: 'Khu Công Nghệ Cao, TP. Thủ Đức, TP.HCM',
            paymentTerms: 'NET 15',
            active: true,
        },
        {
            code: 'SUP-SAMSUNG-VN',
            name: 'Samsung & Xiaomi Mobile Distribution',
            contactName: 'Trần Lan Anh',
            phone: '02839200200',
            email: 'supply@mobile-dist.vn',
            address: 'Quận 7, TP.HCM',
            paymentTerms: 'NET 30',
            active: true,
        },
    ];
    for (const s of supplierDefs) {
        await Supplier.updateOne({ code: s.code }, { $setOnInsert: s }, { upsert: true });
    }
    // 5. Categories
    const categoryMap = new Map();
    for (const cat of SEED_CATEGORIES) {
        const existing = await Category.findOne({ code: cat.code }).lean();
        if (existing) {
            categoryMap.set(cat.code, existing._id);
        }
        else {
            const created = await Category.create({
                ...cat,
                active: true,
                schemaVersion: 1,
            });
            categoryMap.set(cat.code, created._id);
        }
    }
    // 6. Products (7 products, 14 SKUs)
    const productDefs = [
        {
            name: 'iPhone 16 Pro Max',
            slug: 'iphone-16-pro-max',
            categoryCode: 'CAT_PHONE',
            brand: 'Apple',
            trackingMode: 'serialized',
            violator: 'Mới',
            tagline: 'Thiết kế Titan cấp độ hàng không. Chip A18 Pro bứt phá.',
            description: 'Màn hình Super Retina XDR 6.9 inch, camera Fusion 48MP và thời lượng pin ấn tượng nhất trên iPhone.',
            isFeatured: true,
            cardTheme: 'dark',
            specifications: {
                chip: 'A18 Pro',
                ram: 8,
                screen: 6.9,
                battery: 4685,
                sim: '1 Nano SIM + eSIM',
                has5G: true,
                camera: { main: 48, ultrawide: 48, telephoto: 12 },
            },
            variants: [
                {
                    sku: 'IP16PM-256-NAT',
                    name: '256GB Titan Tự Nhiên',
                    color: 'Titan Tự Nhiên',
                    colorHex: '#C2BCB2',
                    storageGb: 256,
                    ramGb: 8,
                    conditionGrade: 'new',
                    price: toDecimal128('34990000'),
                    originalPrice: toDecimal128('35990000'),
                    warrantyMonths: 12,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro-max.jpg',
                        'https://images.unsplash.com/photo-1726587912121-ea21fcc57ff8?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
                {
                    sku: 'IP16PM-256-BLK',
                    name: '256GB Titan Đen',
                    color: 'Titan Đen',
                    colorHex: '#3B3B3D',
                    storageGb: 256,
                    ramGb: 8,
                    conditionGrade: 'new',
                    price: toDecimal128('34990000'),
                    originalPrice: toDecimal128('35990000'),
                    warrantyMonths: 12,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro.jpg',
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro-max.jpg',
                    ],
                    active: true,
                },
                {
                    sku: 'IP16PM-512-DES',
                    name: '512GB Titan Sa Mạc',
                    color: 'Titan Sa Mạc',
                    colorHex: '#C5A78A',
                    storageGb: 512,
                    ramGb: 8,
                    conditionGrade: 'new',
                    price: toDecimal128('40990000'),
                    originalPrice: toDecimal128('41990000'),
                    warrantyMonths: 12,
                    images: [
                        'https://images.unsplash.com/photo-1726587912121-ea21fcc57ff8?auto=format&fit=crop&w=900&q=80',
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-16-pro-max.jpg',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('34990000'),
        },
        {
            name: 'Samsung Galaxy S25 Ultra',
            slug: 'samsung-galaxy-s25-ultra',
            categoryCode: 'CAT_PHONE',
            brand: 'Samsung',
            trackingMode: 'serialized',
            violator: 'Mới',
            tagline: 'Galaxy AI thế hệ mới. Bút S Pen tích hợp sắc nét.',
            description: 'Trang bị Snapdragon 8 Elite for Galaxy, camera chính 200MP và khung viền Titan siêu bền.',
            isFeatured: true,
            cardTheme: 'dark',
            specifications: {
                chip: 'Snapdragon 8 Elite',
                ram: 12,
                screen: 6.9,
                battery: 5000,
                sim: '2 Nano SIM',
                has5G: true,
                camera: { main: 200, ultrawide: 50, telephoto: 50 },
            },
            variants: [
                {
                    sku: 'S25U-256-BLK',
                    name: '256GB Đen Titan',
                    color: 'Đen Titan',
                    colorHex: '#222225',
                    storageGb: 256,
                    ramGb: 12,
                    conditionGrade: 'new',
                    price: toDecimal128('33990000'),
                    originalPrice: toDecimal128('34990000'),
                    warrantyMonths: 12,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s25-ultra-sm-s938.jpg',
                        'https://images.unsplash.com/photo-1610945415295-d9bbf067e59c?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
                {
                    sku: 'S25U-512-GRY',
                    name: '512GB Xám Titan',
                    color: 'Xám Titan',
                    colorHex: '#8E8E93',
                    storageGb: 512,
                    ramGb: 12,
                    conditionGrade: 'new',
                    price: toDecimal128('37490000'),
                    warrantyMonths: 12,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s24-ultra-5g-sm-s928-stylus.jpg',
                        'https://fdn2.gsmarena.com/vv/bigpic/samsung-galaxy-s25-ultra-sm-s938.jpg',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('33990000'),
        },
        {
            name: 'Xiaomi 15 Ultra',
            slug: 'xiaomi-15-ultra',
            categoryCode: 'CAT_PHONE',
            brand: 'Xiaomi',
            trackingMode: 'serialized',
            violator: 'Leica Optics',
            tagline: 'Hệ thống ống kính Leica Summilux chuyên nghiệp.',
            description: 'Cảm biến chính 1 inch kết hợp ống kính tiềm vọng 200MP cho khả năng nhiếp ảnh di động đỉnh cao.',
            isFeatured: true,
            cardTheme: 'light',
            specifications: {
                chip: 'Snapdragon 8 Elite',
                ram: 16,
                screen: 6.73,
                battery: 5410,
                sim: '2 Nano SIM',
                has5G: true,
            },
            variants: [
                {
                    sku: 'XM15U-512-BLK',
                    name: '512GB Đen Bạc Leica',
                    color: 'Đen Bạc',
                    colorHex: '#1D1D1F',
                    storageGb: 512,
                    ramGb: 16,
                    conditionGrade: 'new',
                    price: toDecimal128('31990000'),
                    warrantyMonths: 18,
                    images: [
                        'https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80',
                        'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
                {
                    sku: 'XM15U-512-WHT',
                    name: '512GB Trắng Ngọc',
                    color: 'Trắng Ngọc',
                    colorHex: '#F2F2F5',
                    storageGb: 512,
                    ramGb: 16,
                    conditionGrade: 'new',
                    price: toDecimal128('31990000'),
                    warrantyMonths: 18,
                    images: [
                        'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80',
                        'https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('31990000'),
        },
        {
            name: 'iPhone 15 Pro Thu Cũ',
            slug: 'iphone-15-pro-thu-cu',
            categoryCode: 'CAT_USED_PHONE',
            brand: 'Apple',
            trackingMode: 'serialized',
            violator: 'Thu cũ chọn lọc',
            tagline: 'Kiểm định 32 bước minh bạch. Bảo hành tại Axist.',
            description: 'Máy đã qua sử dụng tuyển chọn kỹ lưỡng, công khai độ chai pin và lịch sử IMEI.',
            isFeatured: false,
            cardTheme: 'light',
            specifications: {
                chip: 'A17 Pro',
                ram: 8,
                batteryHealth: 91,
                appearance: 'Như mới 99%',
                replacedParts: ['Nguyên zin'],
            },
            variants: [
                {
                    sku: 'IP15P-256-NAT-USED',
                    name: '256GB Titan Tự Nhiên (99%)',
                    color: 'Titan Tự Nhiên',
                    colorHex: '#C2BCB2',
                    storageGb: 256,
                    ramGb: 8,
                    conditionGrade: 'used_a',
                    price: toDecimal128('21990000'),
                    originalPrice: toDecimal128('28990000'),
                    warrantyMonths: 6,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro.jpg',
                        'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
                {
                    sku: 'IP15P-256-BLU-USED',
                    name: '256GB Titan Xanh (98%)',
                    color: 'Titan Xanh',
                    colorHex: '#435163',
                    storageGb: 256,
                    ramGb: 8,
                    conditionGrade: 'used_b',
                    price: toDecimal128('20990000'),
                    originalPrice: toDecimal128('28990000'),
                    warrantyMonths: 6,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro-max.jpg',
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-iphone-15-pro.jpg',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('20990000'),
        },
        {
            name: 'Apple Watch Series 10',
            slug: 'apple-watch-series-10',
            categoryCode: 'CAT_WATCH',
            brand: 'Apple',
            trackingMode: 'serialized',
            violator: 'Mỏng nhất từ trước tới nay',
            tagline: 'Màn hình lớn hơn. Theo dõi sức khỏe toàn diện.',
            description: 'Thiết kế mỏng nhẹ đột phá với màn hình OLED góc nhìn rộng và sạc nhanh 80% trong 30 phút.',
            isFeatured: true,
            cardTheme: 'light',
            specifications: {
                size: 46,
                material: 'Nhôm',
                waterResistance: '50m',
                sensors: ['ECG', 'SpO2', 'HeartRate'],
                connectivity: ['GPS', 'LTE'],
            },
            variants: [
                {
                    sku: 'AW10-46-BLK-GPS',
                    name: '46mm Đen Bóng GPS',
                    color: 'Đen Bóng',
                    colorHex: '#1D1D1F',
                    conditionGrade: 'new',
                    price: toDecimal128('11990000'),
                    warrantyMonths: 12,
                    images: [
                        'https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=80',
                        'https://images.unsplash.com/photo-1579586337278-3befd40fd17a?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
                {
                    sku: 'AW10-42-SLV-LTE',
                    name: '42mm Bạc GPS + LTE',
                    color: 'Bạc',
                    colorHex: '#E5E5EA',
                    conditionGrade: 'new',
                    price: toDecimal128('13990000'),
                    warrantyMonths: 12,
                    images: [
                        'https://images.unsplash.com/photo-1579586337278-3befd40fd17a?auto=format&fit=crop&w=900&q=80',
                        'https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('11990000'),
        },
        {
            name: 'iPad Air M3',
            slug: 'ipad-air-m3',
            categoryCode: 'CAT_TABLET',
            brand: 'Apple',
            trackingMode: 'serialized',
            violator: 'Chip M3',
            tagline: 'Sức mạnh M3 trong thiết kế mỏng nhẹ đáng kinh ngạc.',
            description: 'Màn hình Liquid Retina 11 inch, hỗ trợ Apple Pencil Pro và Magic Keyboard.',
            isFeatured: false,
            cardTheme: 'light',
            specifications: {
                chip: 'Apple M3',
                screen: 11,
                stylusSupport: true,
                connectivity: 'Wi-Fi + 5G',
            },
            variants: [
                {
                    sku: 'IPADAIRM3-256-BLU',
                    name: '256GB Xanh Dương Wi-Fi + 5G',
                    color: 'Xanh Dương',
                    colorHex: '#7FA3C4',
                    storageGb: 256,
                    ramGb: 8,
                    conditionGrade: 'new',
                    price: toDecimal128('21490000'),
                    warrantyMonths: 12,
                    images: [
                        'https://fdn2.gsmarena.com/vv/bigpic/apple-ipad-air-11-2025.jpg',
                        'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('21490000'),
        },
        {
            name: 'Anker GaN 65W Charger',
            slug: 'anker-gan-65w-charger',
            categoryCode: 'CAT_ACCESSORY',
            brand: 'Anker',
            trackingMode: 'bulk',
            violator: 'Phụ kiện thiết yếu',
            tagline: 'Sạc nhanh 3 cổng siêu nhỏ gọn công nghệ GaNPrime.',
            description: 'Tương thích tối ưu cho iPhone, Samsung Galaxy, iPad và MacBook Air với hệ thống bảo vệ ActiveShield 2.0.',
            isFeatured: false,
            cardTheme: 'light',
            specifications: {
                wattage: 65,
                portType: 'USB-C + USB-A',
                voltage: '100-240V',
                compatibleDevices: ['iPhone', 'Samsung Galaxy', 'iPad', 'MacBook'],
            },
            variants: [
                {
                    sku: 'ANK-GAN65-BLK',
                    name: 'Đen Nhám 65W',
                    color: 'Đen Nhám',
                    colorHex: '#1D1D1F',
                    price: toDecimal128('1190000'),
                    warrantyMonths: 18,
                    images: [
                        'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=900&q=80',
                        'https://images.unsplash.com/photo-1615526675159-e248c3021d3f?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
                {
                    sku: 'ANK-GAN65-WHT',
                    name: 'Trắng 65W',
                    color: 'Trắng',
                    colorHex: '#F5F5F7',
                    price: toDecimal128('1190000'),
                    warrantyMonths: 18,
                    images: [
                        'https://images.unsplash.com/photo-1615526675159-e248c3021d3f?auto=format&fit=crop&w=900&q=80',
                        'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=900&q=80',
                    ],
                    active: true,
                },
            ],
            minPrice: toDecimal128('1190000'),
        },
    ];
    const productIdBySlug = new Map();
    const skuMeta = new Map();
    for (const p of productDefs) {
        const categoryId = categoryMap.get(p.categoryCode);
        let doc = await Product.findOne({ slug: p.slug }).lean();
        if (!doc) {
            const created = await Product.create({
                name: p.name,
                slug: p.slug,
                categoryId,
                brand: p.brand,
                trackingMode: p.trackingMode,
                violator: p.violator,
                tagline: p.tagline,
                description: p.description,
                isFeatured: p.isFeatured,
                cardTheme: p.cardTheme,
                specifications: p.specifications,
                variants: p.variants,
                minPrice: p.minPrice,
                active: true,
                schemaVersion: 1,
            });
            doc = created.toObject();
        }
        else {
            // Upgrade any legacy local /images/* placeholders to verified online product photo URLs
            const needsImageRefresh = (doc.variants ?? []).some((v) => (v.images ?? []).some((img) => typeof img === 'string' && img.startsWith('/images/')));
            if (needsImageRefresh) {
                const imageMap = new Map(p.variants.map((v) => [v.sku, v.images]));
                const nextVariants = (doc.variants ?? []).map((v) => {
                    const freshImages = imageMap.get(v.sku);
                    return freshImages ? { ...v, images: freshImages } : v;
                });
                await Product.updateOne({ _id: doc._id }, { $set: { variants: nextVariants } });
            }
        }
        productIdBySlug.set(p.slug, doc._id);
        for (const v of p.variants) {
            skuMeta.set(v.sku, {
                productId: doc._id,
                productName: p.name,
                brand: p.brand,
                trackingMode: p.trackingMode,
            });
        }
    }
    // 7. Open Shift for cashier
    let openShift = await ShiftClosing.findOne({ code: 'SHIFT-CN01-001' }).lean();
    if (!openShift) {
        const created = await ShiftClosing.create({
            code: 'SHIFT-CN01-001',
            branchId: DEFAULT_BRANCH_ID,
            cashierId,
            status: 'open',
            openedAt: new Date(Date.now() - 2 * 3600_000),
            openingCash: toDecimal128('5000000'),
            expectedCash: toDecimal128('39990000'),
            cashCaptured: toDecimal128('34990000'),
            transferCaptured: toDecimal128('0'),
            cashRefunded: toDecimal128('0'),
            formulaVersion: 1,
        });
        openShift = created.toObject();
    }
    // 8. Active Promotion (AXIST500, quota 20)
    const promoStart = new Date(Date.now() - 7 * 86400_000);
    const promoEnd = new Date(Date.now() + 90 * 86400_000);
    await Promotion.updateOne({ code: 'AXIST500' }, {
        $setOnInsert: {
            code: 'AXIST500',
            name: 'Ưu đãi khai trương giảm 500.000đ',
            type: 'fixed',
            value: toDecimal128('500000'),
            minOrderTotal: toDecimal128('10000000'),
            startAt: promoStart,
            endAt: promoEnd,
            quota: 20,
            reservedCount: 0,
            usedCount: 1,
            active: true,
            createdBy: managerId,
            approvedBy: adminId,
        },
    }, { upsert: true });
    // Pre-allocate deterministic order IDs if orders don't exist yet so devices can link cleanly
    const existingCompletedOrder = await Order.findOne({ code: 'ORD-2026-0001' }).lean();
    const existingCodOrder = await Order.findOne({ code: 'ORD-2026-0002' }).lean();
    const existingReservedOrder = await Order.findOne({ code: 'ORD-2026-0003' }).lean();
    const completedOrderId = existingCompletedOrder?._id ?? new mongoose.Types.ObjectId();
    const codOrderId = existingCodOrder?._id ?? new mongoose.Types.ObjectId();
    const reservedOrderId = existingReservedOrder?._id ?? new mongoose.Types.ObjectId();
    const now = new Date();
    const soldDate = new Date(now.getTime() - 10 * 86400_000);
    const warrantyEnd = new Date(soldDate.getTime() + 365 * 86400_000);
    const reservationExpiry = new Date(now.getTime() + 15 * 60_000);
    const deviceSpecs = [
        // iPhone 16 Pro Max 256 Natural (3 available + 1 sold + 1 reserved)
        { sku: 'IP16PM-256-NAT', imei: '350160000000001', secondaryImei: '350160000000101', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '29500000', grade: 'new', batteryHealth: 100 },
        { sku: 'IP16PM-256-NAT', imei: '350160000000002', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '29500000', grade: 'new', batteryHealth: 100 },
        { sku: 'IP16PM-256-NAT', imei: '350160000000003', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.STORAGE, cost: '29600000', grade: 'new', batteryHealth: 100 },
        { sku: 'IP16PM-256-NAT', imei: '350160000000004', status: 'sold', ownership: 'customer', locationId: DEFAULT_LOCATIONS.SALES, cost: '29500000', grade: 'new', batteryHealth: 100, soldOrderId: completedOrderId, soldAt: soldDate, warrantyExpiresAt: warrantyEnd },
        { sku: 'IP16PM-256-NAT', imei: '350160000000005', status: 'reserved', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '29500000', grade: 'new', batteryHealth: 100, reservedOrderId, reservationExpiresAt: reservationExpiry },
        // iPhone 16 Pro Max 256 Black (2 available)
        { sku: 'IP16PM-256-BLK', imei: '350160000000006', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '29500000', grade: 'new', batteryHealth: 100 },
        { sku: 'IP16PM-256-BLK', imei: '350160000000007', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.STORAGE, cost: '29500000', grade: 'new', batteryHealth: 100 },
        // iPhone 16 Pro Max 512 Desert (2 available)
        { sku: 'IP16PM-512-DES', imei: '350160000000008', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '35200000', grade: 'new', batteryHealth: 100 },
        { sku: 'IP16PM-512-DES', imei: '350160000000009', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.STORAGE, cost: '35200000', grade: 'new', batteryHealth: 100 },
        // Samsung Galaxy S25 Ultra (2 available + 1 shipped COD)
        { sku: 'S25U-256-BLK', imei: '350250000000010', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '27800000', grade: 'new', batteryHealth: 100 },
        { sku: 'S25U-256-BLK', imei: '350250000000011', status: 'shipped', ownership: 'store', locationId: DEFAULT_LOCATIONS.STORAGE, cost: '27800000', grade: 'new', batteryHealth: 100 },
        { sku: 'S25U-512-GRY', imei: '350250000000012', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '31000000', grade: 'new', batteryHealth: 100 },
        // Xiaomi 15 Ultra (2 available)
        { sku: 'XM15U-512-BLK', imei: '860150000000013', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '25800000', grade: 'new', batteryHealth: 100 },
        { sku: 'XM15U-512-WHT', imei: '860150000000014', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '25800000', grade: 'new', batteryHealth: 100 },
        // iPhone 15 Pro Used (1 available + 1 quarantined from trade-in)
        { sku: 'IP15P-256-NAT-USED', imei: '350150000000015', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '17500000', grade: 'like_new', batteryHealth: 93 },
        { sku: 'IP15P-256-BLU-USED', imei: '350150000000016', status: 'quarantined', ownership: 'store', locationId: DEFAULT_LOCATIONS.QUARANTINE, cost: '16200000', grade: 'good', batteryHealth: 89 },
        // Apple Watch Series 10 (serial-only devices, 2 available)
        { sku: 'AW10-46-BLK-GPS', serialNumber: 'AW10BLK20260001', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '9600000', grade: 'new', batteryHealth: 100 },
        { sku: 'AW10-42-SLV-LTE', serialNumber: 'AW10SLV20260002', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '11200000', grade: 'new', batteryHealth: 100 },
        // iPad Air M3 (2 available)
        { sku: 'IPADAIRM3-256-BLU', imei: '350990000000019', serialNumber: 'IPADM320260019', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.SALES, cost: '17900000', grade: 'new', batteryHealth: 100 },
        { sku: 'IPADAIRM3-256-BLU', imei: '350990000000020', serialNumber: 'IPADM320260020', status: 'available', ownership: 'store', locationId: DEFAULT_LOCATIONS.STORAGE, cost: '17900000', grade: 'new', batteryHealth: 100 },
    ];
    const deviceIdByKey = new Map();
    for (const spec of deviceSpecs) {
        const meta = skuMeta.get(spec.sku);
        const idInfo = buildDeviceIdentifiers({
            imei: spec.imei,
            secondaryImei: spec.secondaryImei,
            serialNumber: spec.serialNumber,
            brand: meta.brand,
        });
        const lookupKey = spec.imei || spec.serialNumber;
        let dev = await Device.findOne({ identifiers: idInfo.identifiers[0] }).lean();
        if (!dev) {
            const payload = {
                sku: spec.sku,
                productId: meta.productId,
                branchId: DEFAULT_BRANCH_ID,
                locationId: spec.locationId,
                identifiers: idInfo.identifiers,
                status: spec.status,
                ownership: spec.ownership,
                condition: {
                    grade: spec.grade,
                    batteryHealth: spec.batteryHealth,
                    screen: 'good',
                    body: spec.grade === 'new' ? 'mint' : 'good',
                    faceId: true,
                    replacedParts: [],
                },
                currentCost: toDecimal128(spec.cost),
            };
            if (idInfo.imei)
                payload.imei = idInfo.imei;
            if (idInfo.secondaryImei)
                payload.secondaryImei = idInfo.secondaryImei;
            if (idInfo.serialNumber)
                payload.serialNumber = idInfo.serialNumber;
            if (spec.reservedOrderId)
                payload.reservedOrderId = spec.reservedOrderId;
            if (spec.reservationExpiresAt)
                payload.reservationExpiresAt = spec.reservationExpiresAt;
            if (spec.soldOrderId)
                payload.soldOrderId = spec.soldOrderId;
            if (spec.soldAt)
                payload.soldAt = spec.soldAt;
            if (spec.warrantyExpiresAt)
                payload.warrantyExpiresAt = spec.warrantyExpiresAt;
            const created = await Device.create(payload);
            dev = created.toObject();
        }
        deviceIdByKey.set(lookupKey, dev._id);
        // Seed base import event (or trade_in for quarantined trade-in device)
        const isTradeInQuarantined = spec.imei === '350150000000016';
        if (!isTradeInQuarantined) {
            await DeviceEvent.updateOne({ deviceId: dev._id, sourceType: 'seed_goods_receipt', sourceId: `GR-SEED-${lookupKey}`, type: 'import' }, {
                $setOnInsert: {
                    deviceId: dev._id,
                    type: 'import',
                    occurredAt: new Date(now.getTime() - 20 * 86400_000),
                    actorId: warehouseId,
                    actorName: 'Phạm Quốc Kho',
                    sourceType: 'seed_goods_receipt',
                    sourceId: `GR-SEED-${lookupKey}`,
                    sourceCode: 'GR-2026-0001',
                    toStatus: 'available',
                    branchId: DEFAULT_BRANCH_ID,
                    locationId: spec.locationId,
                    amount: toDecimal128(spec.cost),
                    payload: { sku: spec.sku },
                },
            }, { upsert: true });
        }
    }
    const soldDeviceId = deviceIdByKey.get('350160000000004');
    const reservedDeviceId = deviceIdByKey.get('350160000000005');
    const shippedDeviceId = deviceIdByKey.get('350250000000011');
    const tradeInDeviceId = deviceIdByKey.get('350150000000016');
    // 10. Orders, Payment, Shipment
    if (!existingCompletedOrder) {
        await Order.create({
            _id: completedOrderId,
            code: 'ORD-2026-0001',
            channel: 'store',
            branchId: DEFAULT_BRANCH_ID,
            customerId: primaryCustomerId,
            customerName: 'Đỗ Anh Tuấn',
            customerPhone: '0909123456',
            status: 'completed',
            currency: 'VND',
            items: [
                {
                    sku: 'IP16PM-256-NAT',
                    productId: productIdBySlug.get('iphone-16-pro-max'),
                    productName: 'iPhone 16 Pro Max',
                    trackingMode: 'serialized',
                    deviceIds: [soldDeviceId],
                    imeis: ['350160000000004'],
                    quantity: 1,
                    unitPrice: toDecimal128('34990000'),
                    discount: toDecimal128('0'),
                    finalPrice: toDecimal128('34990000'),
                    unitCosts: [toDecimal128('29500000')],
                    warrantyMonths: 12,
                },
            ],
            subtotal: toDecimal128('34990000'),
            discountTotal: toDecimal128('0'),
            deliveryFee: toDecimal128('0'),
            total: toDecimal128('34990000'),
            paymentMethod: 'cash',
            financial: {
                capturedAmount: toDecimal128('34990000'),
                refundedAmount: toDecimal128('0'),
                refundReserved: toDecimal128('0'),
            },
            fulfilledAt: soldDate,
            shiftId: openShift._id,
            createdBy: salesId,
        });
        await Payment.updateOne({ provider: 'pos_cash', providerTransactionId: 'PAY-2026-0001' }, {
            $setOnInsert: {
                orderId: completedOrderId,
                kind: 'capture',
                status: 'succeeded',
                method: 'cash',
                amount: toDecimal128('34990000'),
                currency: 'VND',
                provider: 'pos_cash',
                providerTransactionId: 'PAY-2026-0001',
                evidenceRef: 'CASH-RECEIPT-0001',
                shiftId: openShift._id,
                succeededAt: soldDate,
                createdBy: cashierId,
            },
        }, { upsert: true });
        await DeviceEvent.updateOne({ deviceId: soldDeviceId, sourceType: 'order', sourceId: String(completedOrderId), type: 'sale' }, {
            $setOnInsert: {
                deviceId: soldDeviceId,
                type: 'sale',
                occurredAt: soldDate,
                actorId: salesId,
                actorName: 'Lê Thu Hà (Bán hàng)',
                sourceType: 'order',
                sourceId: String(completedOrderId),
                sourceCode: 'ORD-2026-0001',
                fromStatus: 'reserved',
                toStatus: 'sold',
                branchId: DEFAULT_BRANCH_ID,
                locationId: DEFAULT_LOCATIONS.SALES,
                amount: toDecimal128('34990000'),
                payload: { orderCode: 'ORD-2026-0001', customerName: 'Đỗ Anh Tuấn' },
            },
        }, { upsert: true });
    }
    if (!existingCodOrder) {
        await Order.create({
            _id: codOrderId,
            code: 'ORD-2026-0002',
            channel: 'online',
            branchId: DEFAULT_BRANCH_ID,
            customerId: secondCustomerId,
            customerName: 'Nguyễn Thị Minh Châu',
            customerPhone: '0918222333',
            status: 'delivered_pending_settlement',
            currency: 'VND',
            items: [
                {
                    sku: 'S25U-256-BLK',
                    productId: productIdBySlug.get('samsung-galaxy-s25-ultra'),
                    productName: 'Samsung Galaxy S25 Ultra',
                    trackingMode: 'serialized',
                    deviceIds: [shippedDeviceId],
                    imeis: ['350250000000011'],
                    quantity: 1,
                    unitPrice: toDecimal128('33990000'),
                    discount: toDecimal128('500000'),
                    finalPrice: toDecimal128('33490000'),
                    unitCosts: [toDecimal128('27800000')],
                    warrantyMonths: 12,
                },
            ],
            subtotal: toDecimal128('33990000'),
            discountTotal: toDecimal128('500000'),
            deliveryFee: toDecimal128('0'),
            total: toDecimal128('33490000'),
            paymentMethod: 'cod',
            financial: {
                capturedAmount: toDecimal128('0'),
                refundedAmount: toDecimal128('0'),
                refundReserved: toDecimal128('0'),
            },
            shippingAddress: {
                recipient: 'Nguyễn Thị Minh Châu',
                phone: '0918222333',
                address: '210 Võ Văn Tần, Quận 3, TP.HCM',
                city: 'TP.HCM',
            },
            promotionCode: 'AXIST500',
            createdBy: salesId,
        });
        await Shipment.updateOne({ code: 'SHP-2026-0001' }, {
            $setOnInsert: {
                code: 'SHP-2026-0001',
                orderId: codOrderId,
                carrier: 'GHN',
                trackingCode: 'GHN-AXIST-20260001',
                status: 'delivered',
                imeis: ['350250000000011'],
                deviceIds: [shippedDeviceId],
                codAmount: toDecimal128('33490000'),
                codSettled: false,
                deliveredAt: new Date(now.getTime() - 4 * 3600_000),
                createdBy: warehouseId,
            },
        }, { upsert: true });
        await DeviceEvent.updateOne({ deviceId: shippedDeviceId, sourceType: 'shipment', sourceId: String(codOrderId), type: 'ship' }, {
            $setOnInsert: {
                deviceId: shippedDeviceId,
                type: 'ship',
                occurredAt: new Date(now.getTime() - 24 * 3600_000),
                actorId: warehouseId,
                actorName: 'Phạm Quốc Kho',
                sourceType: 'shipment',
                sourceId: String(codOrderId),
                sourceCode: 'SHP-2026-0001',
                fromStatus: 'reserved',
                toStatus: 'shipped',
                branchId: DEFAULT_BRANCH_ID,
                locationId: DEFAULT_LOCATIONS.STORAGE,
                payload: { carrier: 'GHN', trackingCode: 'GHN-AXIST-20260001' },
            },
        }, { upsert: true });
    }
    if (!existingReservedOrder) {
        await Order.create({
            _id: reservedOrderId,
            code: 'ORD-2026-0003',
            channel: 'store',
            branchId: DEFAULT_BRANCH_ID,
            customerId: thirdCustomerId,
            customerName: 'Lê Hoàng Nam',
            customerPhone: '0938444555',
            status: 'pending_payment',
            currency: 'VND',
            items: [
                {
                    sku: 'IP16PM-256-NAT',
                    productId: productIdBySlug.get('iphone-16-pro-max'),
                    productName: 'iPhone 16 Pro Max',
                    trackingMode: 'serialized',
                    deviceIds: [reservedDeviceId],
                    imeis: ['350160000000005'],
                    quantity: 1,
                    unitPrice: toDecimal128('34990000'),
                    discount: toDecimal128('0'),
                    finalPrice: toDecimal128('34990000'),
                    unitCosts: [toDecimal128('29500000')],
                    warrantyMonths: 12,
                },
            ],
            subtotal: toDecimal128('34990000'),
            discountTotal: toDecimal128('0'),
            deliveryFee: toDecimal128('0'),
            total: toDecimal128('34990000'),
            paymentMethod: 'transfer',
            financial: {
                capturedAmount: toDecimal128('0'),
                refundedAmount: toDecimal128('0'),
                refundReserved: toDecimal128('0'),
            },
            reservationExpiresAt: reservationExpiry,
            shiftId: openShift._id,
            createdBy: salesId,
        });
        await DeviceEvent.updateOne({ deviceId: reservedDeviceId, sourceType: 'order', sourceId: String(reservedOrderId), type: 'reserve' }, {
            $setOnInsert: {
                deviceId: reservedDeviceId,
                type: 'reserve',
                occurredAt: now,
                actorId: salesId,
                actorName: 'Lê Thu Hà (Bán hàng)',
                sourceType: 'order',
                sourceId: String(reservedOrderId),
                sourceCode: 'ORD-2026-0003',
                fromStatus: 'available',
                toStatus: 'reserved',
                branchId: DEFAULT_BRANCH_ID,
                locationId: DEFAULT_LOCATIONS.SALES,
                payload: { orderCode: 'ORD-2026-0003' },
            },
        }, { upsert: true });
    }
    // 11. Warranty ticket (customer custody — does NOT add to store inventory!)
    await Warranty.updateOne({ code: 'WRT-2026-0001' }, {
        $setOnInsert: {
            code: 'WRT-2026-0001',
            deviceId: soldDeviceId,
            imei: '350160000000004',
            sku: 'IP16PM-256-NAT',
            productName: 'iPhone 16 Pro Max',
            customerId: primaryCustomerId,
            customerName: 'Đỗ Anh Tuấn',
            customerPhone: '0909123456',
            orderId: completedOrderId,
            orderCode: 'ORD-2026-0001',
            inWarranty: true,
            warrantyExpiresAt: warrantyEnd,
            status: 'diagnosing',
            custodyStatus: 'store_custody',
            issueDescription: 'Loa thoại đôi lúc bị rè khi gọi ngoài trời.',
            accessories: ['Hộp gốc', 'Cáp USB-C'],
            diagnosis: 'Đang kiểm tra màng loa và phần mềm iOS.',
            estimatedFee: toDecimal128('0'),
            receivedBy: techId,
            technicianId: techId,
        },
    }, { upsert: true });
    await DeviceEvent.updateOne({ deviceId: soldDeviceId, sourceType: 'warranty', sourceId: 'WRT-2026-0001', type: 'warranty_in' }, {
        $setOnInsert: {
            deviceId: soldDeviceId,
            type: 'warranty_in',
            occurredAt: new Date(now.getTime() - 2 * 86400_000),
            actorId: techId,
            actorName: 'Hoàng Kỹ Thuật',
            sourceType: 'warranty',
            sourceId: 'WRT-2026-0001',
            sourceCode: 'WRT-2026-0001',
            fromStatus: 'sold',
            toStatus: 'sold',
            branchId: DEFAULT_BRANCH_ID,
            payload: { custody: 'store_custody', issue: 'Loa thoại bị rè' },
        },
    }, { upsert: true });
    // 12. Trade-In record (purchased & quarantined awaiting resale approval)
    await TradeIn.updateOne({ code: 'TRD-2026-0001' }, {
        $setOnInsert: {
            code: 'TRD-2026-0001',
            branchId: DEFAULT_BRANCH_ID,
            customerId: thirdCustomerId,
            customerName: 'Lê Hoàng Nam',
            customerPhone: '0938444555',
            origin: 'external',
            sku: 'IP15P-256-BLU-USED',
            productName: 'iPhone 15 Pro Thu Cũ',
            imei: '350150000000016',
            deviceId: tradeInDeviceId,
            inspection: {
                batteryHealth: 89,
                screen: 'Không trầy xước, hiển thị tốt',
                body: 'Khung Titan trầy nhẹ góc dưới',
                faceId: true,
                functionalityOk: true,
                replacedParts: [],
                notes: 'Đạt tiêu chuẩn thu mua tái bán hạng B',
            },
            proposedPrice: toDecimal128('16200000'),
            approvedPrice: toDecimal128('16200000'),
            resalePrice: toDecimal128('20990000'),
            status: 'purchased',
            inspectedBy: techId,
            approvedBy: managerId,
            purchasedAt: new Date(now.getTime() - 3 * 86400_000),
        },
    }, { upsert: true });
    await DeviceEvent.updateOne({ deviceId: tradeInDeviceId, sourceType: 'trade_in', sourceId: 'TRD-2026-0001', type: 'trade_in' }, {
        $setOnInsert: {
            deviceId: tradeInDeviceId,
            type: 'trade_in',
            occurredAt: new Date(now.getTime() - 3 * 86400_000),
            actorId: techId,
            actorName: 'Hoàng Kỹ Thuật',
            sourceType: 'trade_in',
            sourceId: 'TRD-2026-0001',
            sourceCode: 'TRD-2026-0001',
            toStatus: 'quarantined',
            branchId: DEFAULT_BRANCH_ID,
            locationId: DEFAULT_LOCATIONS.QUARANTINE,
            amount: toDecimal128('16200000'),
            payload: { batteryHealth: 89, origin: 'external' },
        },
    }, { upsert: true });
    // 13. Reconcile & Seed Inventory 100% matching devices (serialized) + bulk stock
    for (const [sku, meta] of skuMeta.entries()) {
        if (meta.trackingMode === 'serialized') {
            const counts = await Device.aggregate([
                { $match: { sku, branchId: DEFAULT_BRANCH_ID, ownership: 'store' } },
                { $group: { _id: '$status', count: { $sum: 1 } } },
            ]);
            const bucket = { stock: 0, reserved: 0, shipped: 0, quarantined: 0 };
            for (const c of counts) {
                if (c._id === 'available')
                    bucket.stock = c.count;
                else if (c._id === 'reserved')
                    bucket.reserved = c.count;
                else if (c._id === 'shipped')
                    bucket.shipped = c.count;
                else if (c._id === 'quarantined')
                    bucket.quarantined = c.count;
            }
            await Inventory.updateOne({ sku, branchId: DEFAULT_BRANCH_ID }, {
                $set: {
                    productId: meta.productId,
                    trackingMode: 'serialized',
                    stock: bucket.stock,
                    reserved: bucket.reserved,
                    shipped: bucket.shipped,
                    quarantined: bucket.quarantined,
                },
            }, { upsert: true });
        }
        else {
            const existingBulk = await Inventory.findOne({ sku, branchId: DEFAULT_BRANCH_ID }).lean();
            if (!existingBulk) {
                const initialStock = sku === 'ANK-GAN65-BLK' ? 50 : 35;
                await Inventory.create({
                    sku,
                    productId: meta.productId,
                    trackingMode: 'bulk',
                    branchId: DEFAULT_BRANCH_ID,
                    stock: initialStock,
                    reserved: 0,
                    shipped: 0,
                    quarantined: 0,
                });
                await InventoryMovement.create({
                    sku,
                    productId: meta.productId,
                    branchId: DEFAULT_BRANCH_ID,
                    type: 'import',
                    bucket: 'stock',
                    delta: initialStock,
                    sourceType: 'seed_goods_receipt',
                    sourceId: `GR-SEED-${sku}`,
                    actorId: warehouseId,
                    notes: 'Khởi tạo tồn kho phụ kiện mẫu',
                    occurredAt: new Date(now.getTime() - 15 * 86400_000),
                });
            }
        }
    }
    return {
        branches: await Branch.countDocuments(),
        locations: await Location.countDocuments(),
        users: await User.countDocuments(),
        categories: await Category.countDocuments(),
        products: await Product.countDocuments(),
        devices: await Device.countDocuments(),
        inventoryRecords: await Inventory.countDocuments(),
        suppliers: await Supplier.countDocuments(),
        customers: await Customer.countDocuments(),
        orders: await Order.countDocuments(),
    };
}
if (import.meta.main) {
    try {
        await connectDB();
        const summary = await seedDatabase();
        console.log('[seed] Completed successfully:', summary);
    }
    catch (err) {
        console.error('[seed] Failed:', err);
        process.exitCode = 1;
    }
    finally {
        await disconnectDB();
    }
}
