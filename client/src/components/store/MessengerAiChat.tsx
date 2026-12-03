import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Minus,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  ThumbsUp,
  X,
} from 'lucide-react';
import { formatVnd } from '../../contracts/format';
import {
  isN8nWebhookConfigured,
  sendAiChatMessage,
  type ChatProductCard,
} from '../../services/aiChatService';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  timestamp: string;
  products?: ChatProductCard[];
  quickReplies?: string[];
  engine?: 'n8n' | 'store-ai';
}

const STORAGE_MESSAGES_KEY = 'axist_messenger_ai_messages_v1';
const STORAGE_SESSION_KEY = 'axist_messenger_ai_session_v1';

const DEFAULT_QUICK_REPLIES = [
  'Tư vấn iPhone chính hãng',
  'Điện thoại dưới 20 triệu',
  'Có mã khuyến mãi nào không?',
  'Máy thu cũ kiểm định 24 bước',
  'Tra cứu bảo hành IMEI',
];

function nowTimeLabel(): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());
  } catch {
    return '';
  }
}

function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return 'guest-session';
  const existing = window.sessionStorage.getItem(STORAGE_SESSION_KEY);
  if (existing) return existing;
  const created = `axist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  window.sessionStorage.setItem(STORAGE_SESSION_KEY, created);
  return created;
}

function createWelcomeMessages(): ChatMessage[] {
  return [
    {
      id: 'welcome-1',
      sender: 'bot',
      text: 'Xin chào! Mình là **Trợ lý AI của AxistPhoneStore**.\nBạn cần tư vấn chọn smartphone, xem giá & khuyến mãi hôm nay, hay tra cứu bảo hành IMEI?',
      timestamp: nowTimeLabel(),
      quickReplies: DEFAULT_QUICK_REPLIES,
    },
  ];
}

function loadSavedMessages(): ChatMessage[] {
  if (typeof window === 'undefined') return createWelcomeMessages();
  try {
    const raw = window.sessionStorage.getItem(STORAGE_MESSAGES_KEY);
    if (!raw) return createWelcomeMessages();
    const parsed = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : createWelcomeMessages();
  } catch {
    return createWelcomeMessages();
  }
}

/** Render lightweight Markdown (**bold**, [label](/internal-path), and raw /products/:id links) */
function renderRichMessage(text: string, onNavigate?: () => void): ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const tokens: ReactNode[] = [];
    // Matches **bold** or [label](url)
    const regex = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let keyIdx = 0;

    while ((match = regex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        tokens.push(line.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (token.startsWith('**') && token.endsWith('**')) {
        tokens.push(
          <strong key={`b-${lineIdx}-${keyIdx++}`} className="font-semibold">
            {token.slice(2, -2)}
          </strong>,
        );
      } else if (token.startsWith('[')) {
        const parts = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (parts) {
          const [, label, href] = parts;
          if (href.startsWith('/')) {
            tokens.push(
              <Link
                key={`l-${lineIdx}-${keyIdx++}`}
                to={href}
                onClick={onNavigate}
                className="font-semibold text-[#0084ff] underline underline-offset-2 hover:text-[#0066cc]"
              >
                {label}
              </Link>,
            );
          } else {
            tokens.push(
              <a
                key={`a-${lineIdx}-${keyIdx++}`}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#0084ff] underline underline-offset-2 hover:text-[#0066cc]"
              >
                {label}
              </a>,
            );
          }
        }
      }
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < line.length) {
      tokens.push(line.slice(lastIndex));
    }

    return (
      <Fragment key={`line-${lineIdx}`}>
        {tokens}
        {lineIdx < lines.length - 1 && <br />}
      </Fragment>
    );
  });
}

export function MessengerAiChat() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(1);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedMessages());
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [showQuickReplies, setShowQuickReplies] = useState(true);
  const n8nConfigured = isN8nWebhookConfigured();

  const sessionIdRef = useRef<string>(getOrCreateSessionId());
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(messages.slice(-40)));
    } catch {
      // ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    if (open) {
      setUnreadCount(0);
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      window.setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, typing, open]);

  async function handleSend(textToSend?: string) {
    const clean = (textToSend ?? input).trim();
    if (!clean || typing) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: clean,
      timestamp: nowTimeLabel(),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInput('');
    setTyping(true);

    try {
      const res = await sendAiChatMessage(clean, sessionIdRef.current);
      const botMsg: ChatMessage = {
        id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'bot',
        text: res.reply,
        timestamp: nowTimeLabel(),
        products: res.products,
        quickReplies: res.quickReplies,
        engine: res.engine,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (!open) {
        setUnreadCount((c) => c + 1);
      }
    } finally {
      setTyping(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void handleSend();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  function handleResetConversation() {
    const fresh = createWelcomeMessages();
    setMessages(fresh);
    setShowQuickReplies(true);
    sessionIdRef.current = `axist-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      window.sessionStorage.setItem(STORAGE_SESSION_KEY, sessionIdRef.current);
      window.sessionStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(fresh));
    } catch {
      // ignore
    }
  }

  const latestQuickReplies =
    [...messages].reverse().find((m) => m.sender === 'bot' && m.quickReplies?.length)?.quickReplies ??
    DEFAULT_QUICK_REPLIES;

  const lastUserMsgId = [...messages].reverse().find((m) => m.sender === 'user')?.id;

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-[9990] flex flex-col items-end">
      {/* FACEBOOK MESSENGER PC CONVERSATION WINDOW */}
      {open && (
        <section
          aria-label="Hội thoại Trợ lý AI AxistPhoneStore"
          className="mb-3 flex h-[540px] max-h-[calc(100dvh-100px)] w-[360px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[16px] border border-[#dadde1] bg-white shadow-[0_12px_28px_rgba(0,0,0,0.2),0_2px_4px_rgba(0,0,0,0.1)]"
        >
          {/* Messenger Header */}
          <header className="flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[#e4e6eb] bg-white px-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <div className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-[#00b2ff] to-[#006aff] text-white shadow-2xs overflow-hidden">
                  <img
                    src="/axist-logo.png"
                    alt="Axist AI"
                    className="size-5 object-contain brightness-0 invert"
                  />
                </div>
                <span
                  className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-[#31a24c]"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[14px] font-semibold text-[#050505]">
                  Trợ lý AI AxistPhoneStore
                </p>
                <p className="truncate text-[11px] text-[#65676b]">
                  {n8nConfigured ? 'Đang hoạt động · n8n AI' : 'Đang hoạt động'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleResetConversation}
                title="Tạo cuộc trò chuyện mới"
                aria-label="Tạo cuộc trò chuyện mới"
                className="flex size-8 items-center justify-center rounded-full border-0 bg-transparent text-[#0084ff] hover:bg-[#f2f2f2] cursor-pointer transition-colors"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Thu nhỏ"
                aria-label="Thu nhỏ cửa sổ chat"
                className="flex size-8 items-center justify-center rounded-full border-0 bg-transparent text-[#0084ff] hover:bg-[#f2f2f2] cursor-pointer transition-colors"
              >
                <Minus className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Đóng"
                aria-label="Đóng cửa sổ chat"
                className="flex size-8 items-center justify-center rounded-full border-0 bg-transparent text-[#0084ff] hover:bg-[#f2f2f2] cursor-pointer transition-colors"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Messenger Scrollable Conversation Area */}
          <div className="flex-1 overflow-y-auto bg-white px-3 py-3 space-y-1">
            {/* Messenger Fanpage Intro Block */}
            <div className="flex flex-col items-center text-center pt-3 pb-4 px-4">
              <div className="relative">
                <div className="flex size-[60px] items-center justify-center rounded-full bg-gradient-to-br from-[#00b2ff] to-[#006aff] text-white shadow-sm">
                  <img
                    src="/axist-logo.png"
                    alt="AxistPhoneStore"
                    className="size-8 object-contain brightness-0 invert"
                  />
                </div>
                <span
                  className="absolute bottom-0 right-0 size-4 rounded-full border-[3px] border-white bg-[#31a24c]"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2.5 text-[15px] font-bold text-[#050505]">
                Trợ lý AI AxistPhoneStore
              </p>
              <p className="mt-0.5 text-[12px] text-[#65676b]">
                Cửa hàng smartphone chính hãng · Minh bạch từng IMEI
              </p>
              <p className="mt-1 text-[11px] text-[#65676b]">
                Thường phản hồi ngay lập tức
              </p>
            </div>

            {/* Timestamp divider */}
            <p className="pb-2 text-center text-[11px] font-medium text-[#65676b]">
              Hôm nay {messages[0]?.timestamp}
            </p>

            {/* Message Bubbles */}
            {messages.map((msg, idx) => {
              const prev = messages[idx - 1];
              const next = messages[idx + 1];
              const isUser = msg.sender === 'user';
              const sameAsPrev = prev?.sender === msg.sender;
              const sameAsNext = next?.sender === msg.sender;
              const isThumbsUpOnly = msg.text === '👍';

              // Authentic Messenger grouped border-radius
              const userRadius = sameAsPrev && sameAsNext
                ? 'rounded-[18px] rounded-r-[4px]'
                : sameAsPrev
                  ? 'rounded-[18px] rounded-tr-[4px]'
                  : sameAsNext
                    ? 'rounded-[18px] rounded-br-[4px]'
                    : 'rounded-[18px]';

              const botRadius = sameAsPrev && sameAsNext
                ? 'rounded-[18px] rounded-l-[4px]'
                : sameAsPrev
                  ? 'rounded-[18px] rounded-tl-[4px]'
                  : sameAsNext
                    ? 'rounded-[18px] rounded-bl-[4px]'
                    : 'rounded-[18px]';

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} ${
                    sameAsPrev ? 'mt-0.5' : 'mt-2.5'
                  }`}
                >
                  <div
                    className={`flex max-w-[85%] items-end gap-2 ${
                      isUser ? 'flex-row-reverse' : 'flex-row'
                    }`}
                  >
                    {!isUser && (
                      <div className="w-7 shrink-0">
                        {!sameAsNext && (
                          <div className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-[#00b2ff] to-[#006aff] text-white">
                            <img
                              src="/axist-logo.png"
                              alt=""
                              className="size-3.5 object-contain brightness-0 invert"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {isThumbsUpOnly ? (
                      <span className="text-3xl leading-none py-0.5 select-none" aria-label="Thích">
                        👍
                      </span>
                    ) : (
                      <div
                        title={msg.timestamp}
                        className={`px-3 py-2 text-[13.5px] leading-[1.38] break-words ${
                          isUser
                            ? `bg-[#0084ff] text-white ${userRadius}`
                            : `bg-[#f0f0f0] text-[#050505] ${botRadius}`
                        }`}
                      >
                        {isUser ? msg.text : renderRichMessage(msg.text)}
                      </div>
                    )}
                  </div>

                  {/* Mini Product Cards attached to bot answer */}
                  {!isUser && msg.products && msg.products.length > 0 && (
                    <div className="mt-2 ml-9 flex w-[calc(100%-36px)] flex-col gap-2">
                      {msg.products.map((prod) => (
                        <Link
                          key={prod._id}
                          to={`/products/${prod._id}`}
                          className="group flex items-center gap-2.5 rounded-2xl border border-[#e4e6eb] bg-white p-2 no-underline shadow-2xs transition-colors hover:border-[#0084ff] hover:bg-[#f7fbff]"
                        >
                          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#f5f5f7] p-1">
                            {prod.image ? (
                              <img
                                src={prod.image}
                                alt={prod.name}
                                className="h-full w-full object-contain"
                                loading="lazy"
                              />
                            ) : (
                              <Sparkles className="size-4 text-[#0084ff]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] font-semibold text-[#050505] group-hover:text-[#0084ff]">
                              {prod.name}
                            </p>
                            <p className="text-[12px] font-bold text-[#0084ff]">
                              Từ {formatVnd(prod.price)}
                            </p>
                            <p className="text-[10.5px] text-[#65676b]">
                              {prod.brand}
                              {typeof prod.availableStock === 'number'
                                ? prod.availableStock > 0
                                  ? ` · Còn ${prod.availableStock} máy`
                                  : ' · Đặt trước'
                                : ''}
                            </p>
                          </div>
                          <ArrowUpRight className="size-4 shrink-0 text-[#65676b] group-hover:text-[#0084ff]" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {/* Messenger "Đã xem" / "Đã gửi" indicator under latest user bubble */}
                  {isUser && msg.id === lastUserMsgId && (
                    <span className="mt-1 mr-1 text-[10.5px] font-medium text-[#65676b]">
                      {typing ? 'Đã gửi' : 'Đã xem'}
                    </span>
                  )}
                </div>
              );
            })}

            {/* Messenger Typing Indicator (3 bouncing dots) */}
            {typing && (
              <div className="mt-2.5 flex items-end gap-2">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#00b2ff] to-[#006aff] text-white">
                  <img
                    src="/axist-logo.png"
                    alt=""
                    className="size-3.5 object-contain brightness-0 invert"
                  />
                </div>
                <div
                  className="inline-flex items-center gap-1 rounded-[18px] bg-[#f0f0f0] px-3.5 py-2.5"
                  aria-label="Trợ lý AI đang nhập..."
                >
                  <span className="size-1.5 rounded-full bg-[#65676b] animate-bounce [animation-delay:-0.3s]" />
                  <span className="size-1.5 rounded-full bg-[#65676b] animate-bounce [animation-delay:-0.15s]" />
                  <span className="size-1.5 rounded-full bg-[#65676b] animate-bounce" />
                </div>
              </div>
            )}

            {/* Quick Reply Chips */}
            {showQuickReplies && !typing && latestQuickReplies.length > 0 && (
              <div className="pt-3 pl-9 flex flex-wrap gap-1.5">
                {latestQuickReplies.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleSend(q)}
                    className="rounded-full border border-[#0084ff]/40 bg-white px-3 py-1 text-[12px] font-medium text-[#0084ff] hover:bg-[#e7f3ff] cursor-pointer transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Messenger Bottom Composer */}
          <form
            onSubmit={handleFormSubmit}
            className="flex shrink-0 items-center gap-1.5 border-t border-[#e4e6eb] bg-white px-2.5 py-2"
          >
            <button
              type="button"
              onClick={() => setShowQuickReplies((s) => !s)}
              title={showQuickReplies ? 'Ẩn gợi ý nhanh' : 'Hiện gợi ý nhanh'}
              aria-label="Bật hoặc tắt gợi ý câu hỏi nhanh"
              className={`flex size-8 shrink-0 items-center justify-center rounded-full border-0 cursor-pointer transition-colors ${
                showQuickReplies
                  ? 'bg-[#e7f3ff] text-[#0084ff]'
                  : 'bg-transparent text-[#0084ff] hover:bg-[#f2f2f2]'
              }`}
            >
              <Sparkles className="size-4" aria-hidden="true" />
            </button>

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Aa"
              aria-label="Nhập tin nhắn gửi Trợ lý AI"
              className="h-9 flex-1 rounded-full border-0 bg-[#f0f2f5] px-3.5 text-[14px] text-[#050505] placeholder:text-[#65676b] focus:outline-none focus:ring-2 focus:ring-[#0084ff]/30"
            />

            {input.trim() ? (
              <button
                type="submit"
                disabled={typing}
                aria-label="Gửi tin nhắn"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[#0084ff] hover:bg-[#f2f2f2] disabled:opacity-40 cursor-pointer transition-colors"
              >
                <SendHorizontal className="size-5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={typing}
                onClick={() => void handleSend('👍')}
                title="Gửi biểu tượng Thích"
                aria-label="Gửi biểu tượng Thích"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[#0084ff] hover:bg-[#f2f2f2] disabled:opacity-40 cursor-pointer transition-colors"
              >
                <ThumbsUp className="size-5" aria-hidden="true" />
              </button>
            )}
          </form>
        </section>
      )}

      {/* FLOATING MESSENGER LAUNCHER BUTTON */}
      <div className="group flex items-center gap-2.5">
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#e4e6eb] bg-white px-3.5 py-2 text-xs font-semibold text-[#050505] shadow-[0_4px_16px_rgba(0,0,0,0.12)] transition-all hover:border-[#0084ff]/40 hover:text-[#0084ff] cursor-pointer"
          >
            <span className="size-2 rounded-full bg-[#31a24c]" aria-hidden="true" />
            Chat với Trợ lý AI
          </button>
        )}

        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? 'Thu gọn hộp chat Trợ lý AI' : 'Mở hộp chat Trợ lý AI'}
          className="relative flex size-14 items-center justify-center rounded-full border-0 bg-gradient-to-br from-[#00b2ff] via-[#0084ff] to-[#006aff] text-white shadow-[0_8px_24px_rgba(0,132,255,0.42)] transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer"
        >
          {open ? (
            <X className="size-6" aria-hidden="true" />
          ) : (
            <img
              src="/axist-logo.png"
              alt="Trợ lý AI AxistPhoneStore"
              className="size-8 object-contain brightness-0 invert"
            />
          )}

          {/* Unread Notification Badge */}
          {!open && unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full border-2 border-white bg-[#e41e3f] text-[10px] font-bold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
