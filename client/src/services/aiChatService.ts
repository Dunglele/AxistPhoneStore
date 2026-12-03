import { api } from '../api/client';
import type { CategoryDTO, ProductDTO, PromotionDTO } from '../contracts/types';
import { formatVnd } from '../contracts/format';

export interface ChatProductCard {
  _id: string;
  name: string;
  brand: string;
  price: string;
  image?: string;
  availableStock?: number;
}

export interface AiChatResponse {
  reply: string;
  products?: ChatProductCard[];
  quickReplies?: string[];
  engine: 'n8n' | 'store-ai';
}

const ENV_WEBHOOK_URL = (import.meta.env.VITE_N8N_CHAT_WEBHOOK_URL as string | undefined)?.trim() || '';

export function isN8nWebhookConfigured(): boolean {
  return Boolean(ENV_WEBHOOK_URL);
}

function normalizeVi(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function extractMaxBudgetVnd(text: string): number | null {
  const norm = normalizeVi(text);
  // Match patterns like "duoi 20 trieu", "20tr", "tam 15 cu", "khoang 30 trieu"
  const match = norm.match(/(?:duoi|<=|tam|khoang|toi da|ngan sach|gia)?\s*(\d+(?:[.,]\d+)?)\s*(?:trieu|tr|cu)\b/);
  if (!match) return null;
  const num = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 1_000_000);
}

function toProductCards(list: ProductDTO[], limit = 3): ChatProductCard[] {
  return list.slice(0, limit).map((p) => {
    const firstActive = p.variants.find((v) => v.active !== false) ?? p.variants[0];
    return {
      _id: p._id,
      name: p.name,
      brand: p.brand,
      price: p.minPrice ?? firstActive?.price ?? '0',
      image: firstActive?.images?.[0],
      availableStock: p.availableStock,
    };
  });
}

async function callN8nWebhook(
  webhookUrl: string,
  message: string,
  sessionId: string,
): Promise<string> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 18_000);
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        chatInput: message,
        sessionId,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Webhook trả về HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as Record<string, unknown>;
      const reply =
        (typeof data.reply === 'string' && data.reply) ||
        (typeof data.output === 'string' && data.output) ||
        (typeof data.text === 'string' && data.text) ||
        (typeof data.message === 'string' && data.message);
      if (reply) return reply.trim();
    }
    const plain = await res.text();
    if (plain.trim()) return plain.trim();
    throw new Error('Phản hồi từ n8n trống.');
  } finally {
    window.clearTimeout(timeout);
  }
}

async function builtInStoreAiReply(rawMessage: string): Promise<AiChatResponse> {
  const trimmed = rawMessage.trim();
  const norm = normalizeVi(trimmed);

  // Quick thumbs-up reaction like Facebook Messenger
  if (trimmed === '👍' || norm === 'like' || norm === 'ok' || norm === 'cam on' || norm === 'thanks') {
    return {
      reply: 'Rất vui được hỗ trợ bạn! Nếu cần tư vấn chọn máy, xem khuyến mãi hay tra cứu bảo hành IMEI, cứ nhắn cho mình bất cứ lúc nào nhé.',
      quickReplies: ['Tư vấn iPhone chính hãng', 'Mã khuyến mãi hôm nay', 'Máy thu cũ kiểm định'],
      engine: 'store-ai',
    };
  }

  // Greeting
  if (/^(xin chao|chao|hello|hi|hey|alo|shop oi|ad oi)\b/.test(norm) && norm.length < 30) {
    return {
      reply:
        'Xin chào bạn! Mình là **Trợ lý AI của AxistPhoneStore**.\nMình có thể tra cứu trực tiếp kho hàng thật để giúp bạn:\n• Tư vấn chọn smartphone theo nhu cầu & ngân sách\n• Kiểm tra mã khuyến mãi đang áp dụng\n• Hướng dẫn thu cũ kiểm định 24 bước & tra cứu bảo hành IMEI\n\nBạn đang quan tâm dòng máy nào ạ?',
      quickReplies: [
        'Tư vấn iPhone chính hãng',
        'Điện thoại dưới 20 triệu',
        'Có mã khuyến mãi nào không?',
        'Máy thu cũ kiểm định 24 bước',
      ],
      engine: 'store-ai',
    };
  }

  // Promotions intent
  if (/(khuyen mai|giam gia|voucher|ma giam|uu dai|promo)/.test(norm)) {
    try {
      const { data } = await api.get('/promotions');
      const promos: PromotionDTO[] = Array.isArray(data) ? data : (data?.data ?? []);
      const activePromos = promos.filter((p) => p.active);
      if (activePromos.length > 0) {
        const lines = activePromos.slice(0, 4).map((p) => {
          const val = p.type === 'percent' ? `Giảm ${p.value}%` : `Giảm ${formatVnd(p.value)}`;
          const minOrder = p.minOrderTotal ? ` (đơn từ ${formatVnd(p.minOrderTotal)})` : '';
          return `• Mã **${p.code}**: ${val}${minOrder} — ${p.name}`;
        });
        return {
          reply: `Hiện tại **AxistPhoneStore** đang có các ưu đãi sau:\n${lines.join('\n')}\n\nBạn có thể nhập mã trực tiếp tại bước thanh toán trong [Giỏ hàng](/cart) nhé!`,
          quickReplies: ['Xem sản phẩm nổi bật', 'Tư vấn iPhone chính hãng', 'Xem tất cả sản phẩm'],
          engine: 'store-ai',
        };
      }
    } catch {
      // fall through gracefully
    }
    return {
      reply:
        'Hiện chưa có mã voucher công khai nào được kích hoạt, nhưng tất cả đơn hàng đều được **miễn phí kiểm định 24 bước** và **minh bạch vòng đời IMEI**.\nBạn có thể xem thêm các mẫu giá tốt tại [Danh mục sản phẩm](/products).',
      quickReplies: ['Xem sản phẩm nổi bật', 'Máy thu cũ kiểm định 24 bước'],
      engine: 'store-ai',
    };
  }

  // Warranty / IMEI / Order tracking intent
  if (/(bao hanh|imei|don hang|tra cuu|doi tra|sua chua)/.test(norm)) {
    return {
      reply:
        'Mọi thiết bị tại **AxistPhoneStore** đều gắn mã **IMEI định danh xuyên suốt** từ lúc nhập kho, bán hàng đến bảo hành:\n• **Tra cứu bảo hành & vòng đời IMEI:** Vào [Tra cứu bảo hành IMEI](/account?tab=warranties)\n• **Theo dõi trạng thái đơn hàng:** Vào [Đơn hàng của tôi](/account/orders)\n• Máy chính hãng bảo hành theo tiêu chuẩn hãng (12 tháng+), máy thu cũ kiểm định bảo hành tối thiểu 6 tháng.\n\nBạn cần mình hỗ trợ thêm về sản phẩm hay liên hệ kỹ thuật viên không?',
      quickReplies: ['Địa chỉ & Hotline cửa hàng', 'Máy thu cũ kiểm định 24 bước', 'Xem sản phẩm nổi bật'],
      engine: 'store-ai',
    };
  }

  // Branches / Contact / Shipping / COD intent
  if (/(dia chi|chi nhanh|cua hang|hotline|lien he|so dien thoai|giao hang|cod|van chuyen)/.test(norm)) {
    try {
      const { data } = await api.get('/branches');
      const branches: Array<{ name: string; address?: string; phone?: string }> = Array.isArray(data)
        ? data
        : (data?.data ?? []);
      const branchText =
        branches.length > 0
          ? branches
              .slice(0, 3)
              .map((b) => `• **${b.name}**: ${b.address || 'Trung tâm Quận 1, TP.HCM'}${b.phone ? ` · SĐT: ${b.phone}` : ''}`)
              .join('\n')
          : '• **AxistPhoneStore Chính**: 245 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh · Hotline: 1900-6868';
      return {
        reply: `Thông tin liên hệ & giao hàng tại **AxistPhoneStore**:\n${branchText}\n• Hỗ trợ mua trực tiếp tại quầy POS, chuyển khoản và **giao hàng toàn quốc thu hộ COD** (quét đúng IMEI trước khi bàn giao).\n• Xem chi tiết tại trang [Liên hệ Chuyên Gia](/contact).`,
        quickReplies: ['Xem sản phẩm nổi bật', 'Có mã khuyến mãi nào không?', 'Tra cứu bảo hành IMEI'],
        engine: 'store-ai',
      };
    } catch {
      return {
        reply:
          'Bạn có thể kết nối trực tiếp với chuyên gia tư vấn tại [Trang Liên Hệ](/contact) hoặc gọi Hotline **1900-6868** (08:30 – 21:30 hằng ngày). Cửa hàng hỗ trợ giao hàng toàn quốc COD và kiểm tra đúng IMEI trước khi nhận máy.',
        quickReplies: ['Xem sản phẩm nổi bật', 'Tra cứu bảo hành IMEI'],
        engine: 'store-ai',
      };
    }
  }

  // Trade-in / Used phones intent
  if (/(thu cu|may cu|doi moi|likenew|like new|kiem dinh)/.test(norm)) {
    try {
      const [catRes, prodRes] = await Promise.all([
        api.get('/categories'),
        api.get('/products', { params: { limit: 24 } }),
      ]);
      const cats: CategoryDTO[] = Array.isArray(catRes.data) ? catRes.data : (catRes.data?.data ?? []);
      const prods: ProductDTO[] = Array.isArray(prodRes.data) ? prodRes.data : (prodRes.data?.data ?? []);
      const usedCatIds = new Set(
        cats.filter((c) => c.slug.includes('thu-cu') || c.code.includes('USED')).map((c) => c._id),
      );
      const used = prods.filter(
        (p) =>
          usedCatIds.has(p.categoryId) ||
          p.variants.some((v) => v.conditionGrade === 'used_a' || v.conditionGrade === 'used_b'),
      );
      return {
        reply:
          used.length > 0
            ? `**Thu cũ kiểm định 24 bước** tại AxistPhoneStore công khai rõ tình trạng pin, màn hình, Face ID và lịch sử IMEI (bảo hành tối thiểu 6 tháng).\nDưới đây là một số máy thu cũ đang sẵn hàng:`
            : 'AxistPhoneStore hỗ trợ **Thu cũ đổi mới kiểm định 24 bước** tại quầy: định giá minh bạch, bảo toàn lịch sử IMEI và bảo hành tối thiểu 6 tháng. Bạn có thể xem thêm tại [Máy thu cũ kiểm định](/products?category=smartphone-thu-cu).',
        products: toProductCards(used, 3),
        quickReplies: ['Tư vấn iPhone chính hãng', 'Địa chỉ & Hotline cửa hàng'],
        engine: 'store-ai',
      };
    } catch {
      return {
        reply:
          'Chương trình **Thu cũ kiểm định 24 bước** tại AxistPhoneStore công khai dung lượng pin, linh kiện nguyên bản và lịch sử IMEI rõ ràng. Xem ngay tại [Máy thu cũ kiểm định](/products?category=smartphone-thu-cu).',
        engine: 'store-ai',
      };
    }
  }

  // Categories listing intent
  if (/(danh muc|co nhung gi|ban gi|loai san pham)/.test(norm)) {
    try {
      const { data } = await api.get('/categories');
      const cats: CategoryDTO[] = Array.isArray(data) ? data : (data?.data ?? []);
      const activeCats = cats.filter((c) => c.active !== false);
      if (activeCats.length > 0) {
        const list = activeCats.map((c) => `• **${c.name}** — ${c.description || 'Chính hãng, tồn kho thực tế'}`).join('\n');
        return {
          reply: `Hiện **AxistPhoneStore** đang kinh doanh các danh mục sau:\n${list}\n\nKhám phá toàn bộ tại [Danh mục sản phẩm](/products).`,
          quickReplies: ['Tư vấn iPhone chính hãng', 'Samsung nổi bật', 'Máy thu cũ kiểm định 24 bước'],
          engine: 'store-ai',
        };
      }
    } catch {
      // fall through
    }
  }

  // Product search & budget advisor (default intelligent search against real MongoDB API)
  const maxBudget = extractMaxBudgetVnd(trimmed);
  const brandMatch =
    (norm.includes('iphone') || norm.includes('apple') || norm.includes('ipad') || norm.includes('watch'))
      ? 'Apple'
      : norm.includes('samsung') || norm.includes('galaxy')
        ? 'Samsung'
        : norm.includes('xiaomi') || norm.includes('redmi')
          ? 'Xiaomi'
          : norm.includes('oppo')
            ? 'OPPO'
            : undefined;

  // Clean search keyword for `/products?q=...`
  const cleanedQuery = trimmed
    .replace(/(tư vấn|cho mình|giúp mình|tìm|mua|xem|giá|chính hãng|nổi bật|dưới \d+\s*(?:triệu|tr|củ))/gi, '')
    .trim();

  try {
    const params: Record<string, string | number> = { limit: 12 };
    if (brandMatch) params.brand = brandMatch;
    else if (cleanedQuery.length >= 2 && !/(san pham|dien thoai|smartphone|noi bat)/.test(norm)) {
      params.q = cleanedQuery;
    }
    if (maxBudget) params.maxPrice = String(maxBudget);

    let { data } = await api.get('/products', { params });
    let list: ProductDTO[] = Array.isArray(data) ? data : (data?.data ?? []);

    // Fallback to featured/all products if strict query returned empty
    let isFallbackList = false;
    if (list.length === 0) {
      isFallbackList = true;
      const fallbackRes = await api.get('/products', { params: { limit: 6 } });
      list = Array.isArray(fallbackRes.data) ? fallbackRes.data : (fallbackRes.data?.data ?? []);
    }

    if (list.length > 0) {
      const cards = toProductCards(list, 3);
      const intro = isFallbackList
        ? `Mình chưa tìm thấy mẫu khớp chính xác với **"${trimmed}"**, nhưng đây là những mẫu smartphone nổi bật đang sẵn hàng tại **AxistPhoneStore**:`
        : maxBudget
          ? `Dưới đây là các lựa chọn tốt nhất trong tầm giá **dưới ${formatVnd(String(maxBudget))}** đang có tại **AxistPhoneStore**:`
          : brandMatch
            ? `Đây là các mẫu **${brandMatch}** chính hãng nổi bật đang có sẵn tại **AxistPhoneStore** (minh bạch từng IMEI):`
            : `Mình tìm thấy các sản phẩm phù hợp với yêu cầu của bạn tại **AxistPhoneStore**:`;

      return {
        reply: `${intro}\nBạn bấm trực tiếp vào thẻ máy bên dưới để xem chi tiết cấu hình, màu sắc và tồn kho thực tế nhé!`,
        products: cards,
        quickReplies: ['Có mã khuyến mãi nào không?', 'Máy thu cũ kiểm định 24 bước', 'Xem tất cả sản phẩm'],
        engine: 'store-ai',
      };
    }
  } catch {
    // offline fallback
  }

  return {
    reply:
      'Mình đã ghi nhận câu hỏi của bạn! Bạn có thể khám phá toàn bộ danh sách máy tại [Tất cả sản phẩm](/products) hoặc nhắn rõ tên dòng máy / mức ngân sách (VD: *"iPhone dưới 25 triệu"*, *"Samsung Galaxy"*) để mình tra kho và tư vấn ngay nhé.',
    quickReplies: ['Tư vấn iPhone chính hãng', 'Có mã khuyến mãi nào không?', 'Tra cứu bảo hành IMEI'],
    engine: 'store-ai',
  };
}

export async function sendAiChatMessage(
  message: string,
  sessionId: string,
): Promise<AiChatResponse> {
  if (ENV_WEBHOOK_URL) {
    try {
      const reply = await callN8nWebhook(ENV_WEBHOOK_URL, message, sessionId);
      return {
        reply,
        engine: 'n8n',
      };
    } catch {
      // Graceful fallback to live store AI when n8n server is paused/offline
      const fallback = await builtInStoreAiReply(message);
      return {
        ...fallback,
        reply: `${fallback.reply}`,
      };
    }
  }

  return builtInStoreAiReply(message);
}
