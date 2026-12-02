import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Banknote,
  BarChart3,
  Boxes,
  Lock,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { api, parseApiError } from '../../api/client';
import type { ReportSummaryDTO } from '../../contracts/types';
import { DEVICE_STATUS_LABEL, formatVnd } from '../../contracts/format';
import { hasPermission, ROLE_LABELS } from '../../contracts/permissions';
import type { DashboardOutletContext } from '../../layout/DashboardLayout';
import { StatusBadge } from '../../components/store/StatusBadge';
import {
  EmptyState,
  ErrorState,
  PageSkeleton,
  PermissionDeniedState,
} from '../../components/store/FeedbackStates';

function formatYmdVN(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function getPresetDates(daysBack: number): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getTime() - daysBack * 86400_000);
  return { start: formatYmdVN(start), end: formatYmdVN(now) };
}

function formatCompactVnd(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)} tỷ`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(0)} tr`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

function formatShortDate(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}`;
}

function formatFullDate(ymd: string): string {
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function ReportsPage() {
  const { user } = useOutletContext<DashboardOutletContext>();
  const canRead = hasPermission(user, 'reports:read');
  const canViewCost = hasPermission(user, 'reports:cost');

  const initialRange = useMemo(() => getPresetDates(29), []);
  const [preset, setPreset] = useState<'today' | '7d' | '14d' | '30d' | 'custom'>('30d');
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [rangeError, setRangeError] = useState('');
  const [chartType, setChartType] = useState<'bar' | 'area'>('bar');

  const [report, setReport] = useState<ReportSummaryDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = useCallback(
    async (sDate: string, eDate: string) => {
      if (!canRead) return;
      if (sDate > eDate) {
        setRangeError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
        return;
      }
      setRangeError('');
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/reports/summary', {
          params: { startDate: sDate, endDate: eDate },
        });
        const data: ReportSummaryDTO = res.data?.data ?? res.data;
        setReport(data);
      } catch (err) {
        setError(parseApiError(err).message);
      } finally {
        setLoading(false);
      }
    },
    [canRead],
  );

  useEffect(() => {
    void loadReport(startDate, endDate);
  }, [loadReport, startDate, endDate]);

  const applyPreset = (kind: 'today' | '7d' | '14d' | '30d') => {
    setPreset(kind);
    const days = kind === 'today' ? 0 : kind === '7d' ? 6 : kind === '14d' ? 13 : 29;
    const { start, end } = getPresetDates(days);
    setStartDate(start);
    setEndDate(end);
  };

  const inventoryEntries = useMemo(() => {
    if (!report?.inventoryByStatus) return [];
    return Object.entries(report.inventoryByStatus).sort((a, b) => b[1] - a[1]);
  }, [report]);

  const totalInventoryDevices = useMemo(
    () => inventoryEntries.reduce((sum, [, count]) => sum + count, 0),
    [inventoryEntries],
  );

  if (!canRead) {
    return (
      <div className="px-4 lg:px-6">
        <PermissionDeniedState
          title="Không có quyền xem Báo cáo kinh doanh"
          description="Chỉ Quản lý, Thu ngân hoặc Quản trị viên mới được truy cập phân hệ Báo cáo."
          roleLabel={ROLE_LABELS[user.role] ?? user.role}
        />
      </div>
    );
  }

  return (
    <div className="px-4 lg:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[#1d1d1f]">
            Báo cáo Doanh số, Dòng tiền & Tồn kho
          </h1>
          <p className="text-sm text-[#6e6e73]">
            Tổng hợp theo múi giờ Việt Nam (<code>Asia/Ho_Chi_Minh</code>), tách biệt doanh số giao hàng, dòng tiền thực thu/hoàn và chi thu cũ.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReport(startDate, endDate)}
          className="sk-btn sk-btn-secondary-neutral min-h-[44px]"
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Làm mới số liệu
        </button>
      </div>

      {/* Date Range Picker Card */}
      <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'today', label: 'Hôm nay' },
                { id: '7d', label: '7 ngày' },
                { id: '14d', label: '14 ngày' },
                { id: '30d', label: '30 ngày' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => applyPreset(btn.id)}
                className={`rounded-full px-4 py-2 text-xs font-semibold border cursor-pointer ${
                  preset === btn.id
                    ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                    : 'bg-[#f5f5f7] text-[#424245] border-transparent hover:bg-[#e8e8ed]'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label htmlFor="rep-start" className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                Từ ngày
              </label>
              <input
                id="rep-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="rep-end" className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                Đến ngày
              </label>
              <input
                id="rep-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="min-h-[44px] rounded-xl border border-[#d2d2d7] px-3 text-sm"
              />
            </div>
          </div>
        </div>
        {rangeError && (
          <p role="alert" className="text-xs font-medium text-[#e30000]">
            {rangeError}
          </p>
        )}
      </div>

      {loading ? (
        <PageSkeleton variant="table" />
      ) : error ? (
        <ErrorState
          title="Không thể tải báo cáo tổng hợp"
          message={error}
          onRetry={() => void loadReport(startDate, endDate)}
        />
      ) : !report ? (
        <EmptyState
          icon={<BarChart3 className="size-6" aria-hidden="true" />}
          title="Chưa có dữ liệu báo cáo trong kỳ đã chọn"
          description="Thử mở rộng khoảng ngày để xem doanh số và dòng tiền."
        />
      ) : (
        <>
          {/* KPI Cards Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* 1. Sales Revenue */}
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                <span className="font-semibold uppercase">Doanh số giao hàng</span>
                <TrendingUp className="size-4 text-[#0071e3]" aria-hidden="true" />
              </div>
              <p className="mt-3 text-2xl font-semibold text-[#1d1d1f]">
                {formatVnd(report.salesRevenue)}
              </p>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-[#6e6e73]">{report.orderCount} đơn hoàn tất</span>
                <Link
                  to="/dashboard/orders?status=completed"
                  className="inline-flex items-center gap-0.5 font-medium text-[#0066cc] no-underline hover:underline"
                >
                  Đơn hàng <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* 2. Gross Profit (Permission Gated) */}
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                <span className="font-semibold uppercase">Lãi gộp (Gross Profit)</span>
                {canViewCost ? (
                  <TrendingUp className="size-4 text-[#008009]" aria-hidden="true" />
                ) : (
                  <Lock className="size-4 text-[#b64400]" aria-hidden="true" />
                )}
              </div>
              {canViewCost && report.grossProfit !== undefined ? (
                <>
                  <p className="mt-3 text-2xl font-semibold text-[#008009]">
                    {formatVnd(report.grossProfit)}
                  </p>
                  <p className="mt-3 text-xs text-[#6e6e73]">
                    Tổng giá vốn máy: <strong className="text-[#1d1d1f]">{formatVnd(report.totalCost ?? '0')}</strong>
                  </p>
                </>
              ) : (
                <div className="mt-3 rounded-xl bg-[#fff4eb] p-3 text-xs text-[#b64400]">
                  <p className="font-semibold">Bị giới hạn quyền giá vốn</p>
                  <p className="mt-0.5">Yêu cầu quyền <code>reports:cost</code> để xem giá vốn và lãi gộp.</p>
                </div>
              )}
            </div>

            {/* 3. Net Cash Flow (Captured - Refunded) */}
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                <span className="font-semibold uppercase">Dòng tiền thuần</span>
                <Banknote className="size-4 text-[#008009]" aria-hidden="true" />
              </div>
              <p className="mt-3 text-2xl font-semibold text-[#1d1d1f]">
                {formatVnd(report.netCash)}
              </p>
              <div className="mt-2 space-y-0.5 text-xs">
                <p className="text-[#008009]">Thực thu: {formatVnd(report.capturedCash)}</p>
                <p className="text-[#e30000]">Tiền hoàn: -{formatVnd(report.refundedCash)}</p>
              </div>
            </div>

            {/* 4. Trade-in Outflow (Explicitly separated!) */}
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                <span className="font-semibold uppercase">Chi thu cũ (Tách riêng)</span>
                <RefreshCw className="size-4 text-[#5c2d91]" aria-hidden="true" />
              </div>
              <p className="mt-3 text-2xl font-semibold text-[#5c2d91]">
                {formatVnd(report.tradeInOutflow)}
              </p>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-[#6e6e73]">{report.tradeInCount} máy thu cũ</span>
                <Link
                  to="/dashboard/trade-ins"
                  className="inline-flex items-center gap-0.5 font-medium text-[#0066cc] no-underline hover:underline"
                >
                  Chi tiết <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>

          {/* Secondary Strip: Warranty Rate + Captured vs Refunded */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase text-[#6e6e73]">Tiền thực thu (Captured)</p>
                <p className="mt-1 text-xl font-semibold text-[#008009]">
                  {formatVnd(report.capturedCash)}
                </p>
              </div>
              <Link to="/dashboard/orders" className="text-xs font-medium text-[#0066cc] no-underline hover:underline">
                Đối chiếu đơn
              </Link>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase text-[#6e6e73]">Tiền hoàn khách (Refunded)</p>
                <p className="mt-1 text-xl font-semibold text-[#e30000]">
                  {formatVnd(report.refundedCash)}
                </p>
              </div>
              <Link to="/dashboard/returns" className="text-xs font-medium text-[#0066cc] no-underline hover:underline">
                Phiếu đổi trả
              </Link>
            </div>
            <div className="rounded-[24px] bg-white p-5 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase text-[#6e6e73] flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-[#0071e3]" aria-hidden="true" />
                  Tỷ lệ bảo hành
                </p>
                <p className="mt-1 text-xl font-semibold text-[#1d1d1f]">
                  {Number(report.warrantyRate ?? 0).toFixed(1)}%{' '}
                  <span className="text-xs font-normal text-[#6e6e73]">
                    ({report.warrantyCount} phiếu)
                  </span>
                </p>
              </div>
              <Link to="/dashboard/warranties" className="text-xs font-medium text-[#0066cc] no-underline hover:underline">
                Xem bảo hành
              </Link>
            </div>
          </div>

          {/* Daily Series Recharts Visualization */}
          <div className="rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#1d1d1f]">
                  Diễn biến Doanh số — Thực thu — Hoàn tiền theo ngày
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  Kỳ báo cáo: {report.period?.startDate || startDate} → {report.period?.endDate || endDate} ({report.period?.timezone || 'Asia/Ho_Chi_Minh'})
                </p>
              </div>
              <div className="inline-flex rounded-full bg-[#f5f5f7] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setChartType('bar')}
                  className={`rounded-full px-3.5 py-1.5 font-semibold border-0 cursor-pointer ${
                    chartType === 'bar' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  Biểu đồ cột
                </button>
                <button
                  type="button"
                  onClick={() => setChartType('area')}
                  className={`rounded-full px-3.5 py-1.5 font-semibold border-0 cursor-pointer ${
                    chartType === 'area' ? 'bg-white text-[#1d1d1f] shadow-xs' : 'bg-transparent text-[#6e6e73]'
                  }`}
                >
                  Biểu đồ miền
                </button>
              </div>
            </div>

            {!report.dailySeries || report.dailySeries.length === 0 ? (
              <p className="py-12 text-center text-sm text-[#6e6e73]">
                Chưa có giao dịch phát sinh trong khoảng ngày đã chọn.
              </p>
            ) : (
              <div className="h-[360px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {chartType === 'bar' ? (
                    <BarChart
                      data={report.dailySeries}
                      margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                      barGap={4}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e8ed" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={{ fontSize: 11, fill: '#6e6e73' }}
                        axisLine={{ stroke: '#e8e8ed' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatCompactVnd}
                        tick={{ fontSize: 11, fill: '#6e6e73' }}
                        axisLine={false}
                        tickLine={false}
                        width={58}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(0, 113, 227, 0.06)' }}
                        contentStyle={{
                          borderRadius: '16px',
                          border: '1px solid #e8e8ed',
                          boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                          fontSize: '12px',
                        }}
                        labelFormatter={(label) => `Ngày ${formatFullDate(String(label))}`}
                        formatter={(value, name) => [
                          formatVnd(typeof value === 'number' || typeof value === 'string' ? value : 0),
                          String(name),
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                      <Bar dataKey="revenue" name="Doanh số" fill="#0071e3" radius={[6, 6, 0, 0]} maxBarSize={24} />
                      <Bar dataKey="captured" name="Thực thu" fill="#008009" radius={[6, 6, 0, 0]} maxBarSize={24} />
                      <Bar dataKey="refunded" name="Hoàn tiền" fill="#e30000" radius={[6, 6, 0, 0]} maxBarSize={24} />
                    </BarChart>
                  ) : (
                    <AreaChart
                      data={report.dailySeries}
                      margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0071e3" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#0071e3" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="gradCaptured" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#008009" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#008009" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="gradRefunded" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#e30000" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#e30000" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e8ed" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={{ fontSize: 11, fill: '#6e6e73' }}
                        axisLine={{ stroke: '#e8e8ed' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={formatCompactVnd}
                        tick={{ fontSize: 11, fill: '#6e6e73' }}
                        axisLine={false}
                        tickLine={false}
                        width={58}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '16px',
                          border: '1px solid #e8e8ed',
                          boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                          fontSize: '12px',
                        }}
                        labelFormatter={(label) => `Ngày ${formatFullDate(String(label))}`}
                        formatter={(value, name) => [
                          formatVnd(typeof value === 'number' || typeof value === 'string' ? value : 0),
                          String(name),
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Doanh số"
                        stroke="#0071e3"
                        strokeWidth={2.5}
                        fill="url(#gradRevenue)"
                        activeDot={{ r: 5 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="captured"
                        name="Thực thu"
                        stroke="#008009"
                        strokeWidth={2.5}
                        fill="url(#gradCaptured)"
                        activeDot={{ r: 5 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="refunded"
                        name="Hoàn tiền"
                        stroke="#e30000"
                        strokeWidth={2}
                        fill="url(#gradRefunded)"
                        activeDot={{ r: 4 }}
                      />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Bottom Split: Top Products & Inventory by Status */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Top Products */}
            <div className="lg:col-span-7 rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#1d1d1f]">Top sản phẩm bán chạy</h2>
                <Link to="/dashboard/orders" className="text-xs font-medium text-[#0066cc] no-underline hover:underline">
                  Xem tất cả đơn
                </Link>
              </div>

              {!report.topProducts || report.topProducts.length === 0 ? (
                <p className="text-sm text-[#6e6e73] py-6 text-center">Chưa có sản phẩm bán trong kỳ.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-[#e8e8ed] text-xs uppercase text-[#6e6e73]">
                        <th className="py-2.5 pr-3">SKU & Sản phẩm</th>
                        <th className="py-2.5 px-3 text-right">Số lượng</th>
                        <th className="py-2.5 pl-3 text-right">Doanh số</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e8e8ed]">
                      {report.topProducts.map((tp) => (
                        <tr key={tp.sku}>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-[#1d1d1f]">{tp.productName}</p>
                            <p className="text-xs font-mono text-[#6e6e73]">{tp.sku}</p>
                          </td>
                          <td className="py-3 px-3 text-right font-semibold">{tp.unitsSold}</td>
                          <td className="py-3 pl-3 text-right font-semibold text-[#0071e3]">
                            {formatVnd(tp.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Inventory by Status */}
            <div className="lg:col-span-5 rounded-[24px] bg-white p-6 shadow-[2px_4px_12px_rgba(0,0,0,0.06)] space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Boxes className="size-4 text-[#0071e3]" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-[#1d1d1f]">Cơ cấu thiết bị theo trạng thái</h2>
                </div>
                <Link to="/dashboard/inventory" className="text-xs font-medium text-[#0066cc] no-underline hover:underline">
                  Chi tiết kho
                </Link>
              </div>

              {inventoryEntries.length === 0 ? (
                <p className="text-sm text-[#6e6e73] py-6 text-center">Chưa có dữ liệu tồn thiết bị.</p>
              ) : (
                <div className="space-y-3">
                  {inventoryEntries.map(([st, count]) => {
                    const pct = totalInventoryDevices > 0 ? Math.round((count / totalInventoryDevices) * 100) : 0;
                    return (
                      <div key={st} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <StatusBadge status={st} domain="device" label={DEVICE_STATUS_LABEL[st] ?? st} />
                          <span className="font-semibold text-[#1d1d1f]">
                            {count} máy ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#f5f5f7] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0071e3]"
                            style={{ width: `${Math.max(pct, 3)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default ReportsPage;
