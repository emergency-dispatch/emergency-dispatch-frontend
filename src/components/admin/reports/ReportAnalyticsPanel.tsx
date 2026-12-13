import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDown, ArrowUp, Building2, ChevronLeft, ChevronRight, Clock, ShieldAlert, Sparkles, TrendingUp, Truck } from 'lucide-react';
import { thClass } from '../common/styles';
import {
  REPORT_CANCEL_REASONS,
  REPORT_EVENT_TYPES,
  REPORT_SEVERITIES,
  cancellationLabel,
  eventTypeLabel,
  formatMinutes,
  severityMeta,
  unitTypeLabel,
} from './reportMeta';
import type { IncidentHistoryItemDto, IncidentReportSummaryDto } from '../../../types/report';
import { useTranslation } from '../../../i18n';

interface DonutDatum {
  key: string;
  name: string;
  value: number;
  color: string;
  onClick?: () => void;
}

const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  borderRadius: 10,
  border: '1px solid #e2e8f0',
  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.08)',
  fontSize: 12,
};

const DonutCard: React.FC<{ title: string; data: DonutDatum[]; emptyText: string }> = ({ title, data, emptyText }) => {
  const visible = data.filter((d) => d.value > 0);
  const total = visible.reduce((sum, d) => sum + d.value, 0);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">{title}</h3>
      {visible.length === 0 ? (
        <p className="text-xs text-slate-400 py-10 text-center">{emptyText}</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-[190px_1fr] items-center gap-4">
          <div className="h-[190px] w-full relative">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 190, height: 190 }}>
              <PieChart>
                <Pie
                  data={visible}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={80}
                  paddingAngle={visible.length > 1 ? 2 : 0}
                  onClick={(_, idx) => visible[idx]?.onClick?.()}
                  className="cursor-pointer outline-none"
                >
                  {visible.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={CHART_TOOLTIP_STYLE}
                  formatter={(val) => {
                    const n = Number(val ?? 0);
                    const pct = total > 0 ? Math.round((n * 100) / total) : 0;
                    return [`${n} (${pct}%)`, ''];
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-black font-mono-data tabular-nums text-slate-900">{total}</span>
            </div>
          </div>

          <ul className="space-y-1.5">
            {visible.map((row) => {
              const pct = total > 0 ? Math.round((row.value * 100) / total) : 0;
              return (
                <li key={row.key}>
                  <button
                    type="button"
                    onClick={row.onClick}
                    className="w-full flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                      <span className="font-medium text-slate-700 truncate">{row.name}</span>
                    </span>
                    <span className="font-mono-data tabular-nums font-bold text-slate-900 shrink-0">
                      {row.value} <span className="text-slate-400 font-normal">({pct}%)</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};

interface ReportAnalyticsOverviewProps {
  summary: IncidentReportSummaryDto;
  items: readonly IncidentHistoryItemDto[];
  fromDate?: string;
  toDate?: string;
  onChangeDateRange?: (from: string, to: string) => void;
  onFilterEventType: (v: string) => void;
  onFilterSeverity: (v: string) => void;
  onFilterCancelReason: (v: string) => void;
  onFilterDuplicate: () => void;
  onSelectStation: (stationId: string) => void;
  onToggleFlag: (flag: 'hasBackup' | 'hasEscalation' | 'autoDispatched') => void;
}

const WINDOW_SIZES = [7, 14, 30] as const;
type TrendWindowDays = (typeof WINDOW_SIZES)[number];

const pad2 = (n: number) => String(n).padStart(2, '0');
const toLocalYmd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseLocalYmd = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const addDays = (d: Date, delta: number) => {
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
  return next;
};
const fmtShortDay = (d: Date) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;

/** Tab Phân tích tổng quan bằng biểu đồ Recharts: xu hướng theo kỳ 7/14/30 ngày, donut loại & mức độ, cột trùng/hủy, 4 chặng thời gian, so sánh trạm. */
export const ReportAnalyticsOverview: React.FC<ReportAnalyticsOverviewProps> = ({
  summary,
  items,
  fromDate,
  toDate,
  onChangeDateRange,
  onFilterEventType,
  onFilterSeverity,
  onFilterCancelReason,
  onFilterDuplicate,
  onSelectStation,
  onToggleFlag,
}) => {
  const { t } = useTranslation();
  const emptyText = t('admin.monitoring.reports.analytics.noData');
  const [windowDays, setWindowDays] = useState<TrendWindowDays>(7);
  const [pageBack, setPageBack] = useState(0);

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const hasExplicitRange = Boolean(fromDate || toDate);

  // Tự động neo về ngày gần nhất có sự cố nếu 7 ngày tính đến hôm nay đều trống (tránh hiện biểu đồ trống).
  const autoAnchorEnd = useMemo(() => {
    let latest: Date | null = null;
    for (const it of items) {
      if (!it.reportedAt) continue;
      const d = new Date(it.reportedAt);
      if (Number.isNaN(d.getTime())) continue;
      const localDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      if (!latest || localDay > latest) latest = localDay;
    }
    if (!latest) return today;
    const recentStart = addDays(today, -(windowDays - 1));
    return latest < recentStart ? latest : today;
  }, [items, today, windowDays]);

  const { rangeStart, rangeEnd, canGoNext, isAtToday } = useMemo(() => {
    if (hasExplicitRange) {
      const end = toDate ? parseLocalYmd(toDate) : today;
      const start = fromDate ? parseLocalYmd(fromDate) : addDays(end, -(windowDays - 1));
      const atToday = toLocalYmd(end) >= toLocalYmd(today);
      return {
        rangeStart: start <= end ? start : end,
        rangeEnd: end,
        canGoNext: !atToday,
        isAtToday: atToday,
      };
    }
    const end = addDays(autoAnchorEnd, -pageBack * windowDays);
    const start = addDays(end, -(windowDays - 1));
    const atToday = toLocalYmd(end) >= toLocalYmd(today);
    return { rangeStart: start, rangeEnd: end, canGoNext: !atToday, isAtToday: atToday };
  }, [hasExplicitRange, fromDate, toDate, today, autoAnchorEnd, pageBack, windowDays]);

  const stepPeriod = (dir: -1 | 1) => {
    if (onChangeDateRange) {
      const span = Math.max(
        1,
        Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000) + 1,
      );
      let nextStart = addDays(rangeStart, dir * span);
      let nextEnd = addDays(rangeEnd, dir * span);
      if (dir === 1 && nextEnd > today) {
        nextEnd = today;
        nextStart = addDays(today, -(span - 1));
      }
      onChangeDateRange(toLocalYmd(nextStart), toLocalYmd(nextEnd));
      return;
    }
    setPageBack((p) => {
      const next = p - dir;
      if (dir === 1) {
        const candidateEnd = addDays(autoAnchorEnd, -next * windowDays);
        if (candidateEnd > today) return Math.ceil((autoAnchorEnd.getTime() - today.getTime()) / (windowDays * 86_400_000));
      }
      return next;
    });
  };

  const selectWindow = (days: TrendWindowDays) => {
    setWindowDays(days);
    setPageBack(0);
    if (onChangeDateRange) {
      const anchor = hasExplicitRange ? rangeEnd : autoAnchorEnd;
      onChangeDateRange(toLocalYmd(addDays(anchor, -(days - 1))), toLocalYmd(anchor));
    }
  };

  const jumpCurrent = () => {
    if (onChangeDateRange) {
      onChangeDateRange(toLocalYmd(addDays(today, -(windowDays - 1))), toLocalYmd(today));
      return;
    }
    setPageBack(Math.round((autoAnchorEnd.getTime() - today.getTime()) / (windowDays * 86_400_000)));
  };

  const trendData = useMemo(() => {
    const counts = new Map<
      string,
      { completed: number; duplicate: number; cancelledOther: number; active: number }
    >();
    for (const it of items) {
      if (!it.reportedAt) continue;
      const d = new Date(it.reportedAt);
      if (Number.isNaN(d.getTime())) continue;
      const key = toLocalYmd(d);
      let row = counts.get(key);
      if (!row) {
        row = { completed: 0, duplicate: 0, cancelledOther: 0, active: 0 };
        counts.set(key, row);
      }
      const isDup = it.status === 'Linked' || (it.status === 'Cancelled' && it.cancellationReason === 'Duplicate');
      if (it.status === 'Completed') row.completed++;
      else if (isDup) row.duplicate++;
      else if (it.status === 'Cancelled') row.cancelledOther++;
      else row.active++;
    }

    const spanDays = Math.min(
      90,
      Math.max(1, Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000) + 1),
    );
    const out: {
      dateKey: string;
      label: string;
      completed: number;
      duplicate: number;
      cancelledOther: number;
      active: number;
    }[] = [];
    for (let i = 0; i < spanDays; i++) {
      const cur = addDays(rangeStart, i);
      const key = toLocalYmd(cur);
      const c = counts.get(key);
      out.push({
        dateKey: key,
        label: fmtShortDay(cur),
        completed: c?.completed ?? 0,
        duplicate: c?.duplicate ?? 0,
        cancelledOther: c?.cancelledOther ?? 0,
        active: c?.active ?? 0,
      });
    }
    return out;
  }, [items, rangeStart, rangeEnd]);

  const trendHasAnyData = trendData.some((d) => d.completed + d.duplicate + d.cancelledOther + d.active > 0);
  const rangeLabel = `${fmtShortDay(rangeStart)} – ${fmtShortDay(rangeEnd)}/${rangeEnd.getFullYear()}`;

  const hasActiveInTrend = trendData.some((d) => d.active > 0);

  const eventData: DonutDatum[] = REPORT_EVENT_TYPES.map((ev) => ({
    key: ev,
    name: eventTypeLabel(ev),
    value: summary.byEventType?.[ev] ?? 0,
    color:
      ev === 'FireExplosion'
        ? '#dc2626'
        : ev === 'TrafficAccident'
          ? '#f59e0b'
          : ev === 'Other'
            ? '#0284c7'
            : '#94a3b8',
    onClick: () => onFilterEventType(ev),
  }));

  const severityData: DonutDatum[] = REPORT_SEVERITIES.map((lv) => ({
    key: lv,
    name: severityMeta(lv).label,
    value: summary.bySeverity?.[lv] ?? 0,
    color:
      lv === 'Level3' ? '#dc2626' : lv === 'Level2' ? '#f59e0b' : lv === 'Level1' ? '#059669' : '#94a3b8',
    onClick: () => onFilterSeverity(lv),
  }));

  const cancelData = [
    ...(summary.linkedPendingConfirm
      ? [
          {
            key: '__linked__',
            name: t('admin.monitoring.reports.badges.linked'),
            count: summary.linkedPendingConfirm,
            color: '#8b5cf6',
            onClick: onFilterDuplicate,
          },
        ]
      : []),
    ...REPORT_CANCEL_REASONS.map((reason) => ({
      key: reason,
      name: cancellationLabel(reason) ?? reason,
      count: summary.byCancellationReason?.[reason] ?? 0,
      color:
        reason === 'Duplicate'
          ? '#7c3aed'
          : reason === 'FalseReport'
            ? '#e11d48'
            : reason === 'CitizenCancelled'
              ? '#f59e0b'
              : '#64748b',
      onClick: () => onFilterCancelReason(reason),
    })),
  ].filter((r) => r.count > 0);

  const timingData = [
    { name: t('admin.monitoring.reports.analytics.stageVerify'), minutes: summary.avgVerifyMinutes ?? 0, hasValue: summary.avgVerifyMinutes != null, color: '#6366f1' },
    { name: t('admin.monitoring.reports.analytics.stageDispatch'), minutes: summary.avgDispatchMinutes ?? 0, hasValue: summary.avgDispatchMinutes != null, color: '#0ea5e9' },
    { name: t('admin.monitoring.reports.analytics.stageResponse'), minutes: summary.avgResponseMinutes ?? 0, hasValue: summary.avgResponseMinutes != null, color: '#f59e0b' },
    { name: t('admin.monitoring.reports.analytics.stageResolution'), minutes: summary.avgResolutionMinutes ?? 0, hasValue: summary.avgResolutionMinutes != null, color: '#059669' },
  ];
  const hasAnyTiming = timingData.some((d) => d.hasValue);

  const stationChartData = (summary.byStation ?? [])
    .filter((st) => st.primaryDispatches > 0 || st.reinforcementDispatches > 0)
    .slice(0, 8)
    .map((st) => ({
      stationId: st.stationId,
      name: st.stationName,
      primary: st.primaryDispatches,
      reinforcement: st.reinforcementDispatches,
    }));

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-red-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              {t('admin.monitoring.reports.analytics.byDateTrend')}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {WINDOW_SIZES.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => selectWindow(days)}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                    windowDays === days
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {t('admin.monitoring.reports.analytics.trendWindowDays', { days })}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                aria-label={t('admin.monitoring.reports.analytics.trendPrev')}
                onClick={() => stepPeriod(-1)}
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-l-lg cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 text-[11px] font-mono-data font-semibold text-slate-700 whitespace-nowrap">
                {rangeLabel}
              </span>
              <button
                type="button"
                aria-label={t('admin.monitoring.reports.analytics.trendNext')}
                onClick={() => stepPeriod(1)}
                disabled={!canGoNext}
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-r-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {!isAtToday && (
              <button
                type="button"
                onClick={jumpCurrent}
                className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
              >
                {t('admin.monitoring.reports.analytics.trendToday')}
              </button>
            )}
          </div>
        </div>
        {!trendHasAnyData ? (
          <p className="text-xs text-slate-400 py-10 text-center">{emptyText}</p>
        ) : (
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
              <BarChart data={trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} cursor={{ fill: 'rgba(148, 163, 184, 0.14)' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="completed" name={t('admin.monitoring.reports.completed')} stackId="a" fill="#059669" maxBarSize={32} />
                <Bar dataKey="duplicate" name={t('admin.monitoring.reports.statDuplicate')} stackId="a" fill="#7c3aed" maxBarSize={32} />
                <Bar dataKey="cancelledOther" name={t('admin.monitoring.reports.statCancelledOther')} stackId="a" fill="#64748b" maxBarSize={32} />
                {hasActiveInTrend && (
                  <Bar dataKey="active" name={t('admin.monitoring.reports.active')} stackId="a" fill="#0284c7" maxBarSize={32} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DonutCard title={t('admin.monitoring.reports.analytics.byEventType')} data={eventData} emptyText={emptyText} />
        <DonutCard title={t('admin.monitoring.reports.analytics.bySeverity')} data={severityData} emptyText={emptyText} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            {t('admin.monitoring.reports.analytics.byCancellation')}
          </h3>
          {cancelData.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">{emptyText}</p>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 420, height: 220 }}>
                <BarChart data={cancelData} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                  <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: '#334155' }} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Bar
                    dataKey="count"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={24}
                    onClick={(_, idx) => cancelData[idx]?.onClick?.()}
                    className="cursor-pointer"
                  >
                    {cancelData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              {t('admin.monitoring.reports.analytics.timingBreakdown')}
            </h3>
          </div>
          {!hasAnyTiming ? (
            <p className="text-xs text-slate-400 py-10 text-center">{emptyText}</p>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 420, height: 220 }}>
                <BarChart data={timingData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP_STYLE}
                    formatter={(val) => [formatMinutes(Number(val ?? 0)), '']}
                  />
                  <Bar dataKey="minutes" radius={[6, 6, 0, 0]} maxBarSize={42}>
                    {timingData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-red-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              {t('admin.monitoring.reports.analytics.stationDispatchChart')}
            </h3>
          </div>
          {stationChartData.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">{emptyText}</p>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 420, height: 220 }}>
                <BarChart data={stationChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="primary"
                    name={t('admin.monitoring.reports.fleet.primaryCol')}
                    fill="#059669"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                    onClick={(_, idx) => stationChartData[idx] && onSelectStation(stationChartData[idx].stationId)}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="reinforcement"
                    name={t('admin.monitoring.reports.fleet.reinforcementCol')}
                    fill="#0284c7"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                    onClick={(_, idx) => stationChartData[idx] && onSelectStation(stationChartData[idx].stationId)}
                    className="cursor-pointer"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-red-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              {t('admin.monitoring.reports.analytics.operationalHighlights')}
            </h3>
          </div>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="flex items-center justify-between py-2 gap-2">
              <dt className="text-slate-600">{t('admin.monitoring.reports.analytics.backupIncidents')}</dt>
              <dd className="text-right">
                <button
                  type="button"
                  onClick={() => onToggleFlag('hasBackup')}
                  className="font-mono-data tabular-nums font-bold text-sky-700 hover:underline cursor-pointer"
                >
                  {summary.backupRequestedIncidents ?? 0}
                </button>
                <span className="text-slate-400 ml-1.5">
                  ({t('admin.monitoring.reports.analytics.backupRequestsDetail', {
                    total: summary.totalBackupRequests ?? 0,
                    fulfilled: summary.backupFulfilledCount ?? 0,
                  })})
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between py-2 gap-2">
              <dt className="text-slate-600">{t('admin.monitoring.reports.analytics.escalatedIncidents')}</dt>
              <dd className="text-right">
                <button
                  type="button"
                  onClick={() => onToggleFlag('hasEscalation')}
                  className="font-mono-data tabular-nums font-bold text-red-700 hover:underline cursor-pointer"
                >
                  {summary.escalatedIncidentCount ?? 0}
                </button>
                <span className="text-slate-400 ml-1.5">
                  ({t('admin.monitoring.reports.analytics.escalationsTotal', { total: summary.totalEscalations ?? 0 })})
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between py-2 gap-2">
              <dt className="text-slate-600">{t('admin.monitoring.reports.analytics.autoDispatched')}</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => onToggleFlag('autoDispatched')}
                  className="font-mono-data tabular-nums font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  {summary.autoDispatchedCount ?? 0}
                </button>
              </dd>
            </div>
            <div className="flex items-center justify-between py-2 gap-2">
              <dt className="text-slate-600">{t('admin.monitoring.reports.analytics.aiOverridden')}</dt>
              <dd className="font-mono-data tabular-nums font-bold text-slate-800">{summary.aiOverriddenCount ?? 0}</dd>
            </div>
            <div className="flex items-center justify-between py-2 gap-2">
              <dt className="text-slate-600">{t('admin.monitoring.reports.analytics.outOfArea')}</dt>
              <dd className="font-mono-data tabular-nums font-bold text-amber-700">{summary.outOfServiceAreaCount ?? 0}</dd>
            </div>
            <div className="flex items-center justify-between py-2 gap-2">
              <dt className="text-slate-600">{t('admin.monitoring.reports.analytics.rejectedDispatches')}</dt>
              <dd className="font-mono-data tabular-nums font-bold text-rose-700">{summary.totalRejectedDispatches ?? 0}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
};

interface ReportFleetPanelProps {
  summary: IncidentReportSummaryDto;
  onSelectStation: (stationId: string) => void;
  onSelectUnit: (unitId: string, plateNumber: string) => void;
}

type UnitSortKey = 'totalHandled' | 'primaryHandled' | 'reinforcementHandled' | 'completedCount' | 'rejectedCount' | 'avgResponseMinutes';

/** Tab Hiệu suất Trạm & Đội xe: xem rõ từng trạm / xe đã xử lý chính bao nhiêu lần & chi viện bao nhiêu lần, hỗ trợ sắp xếp theo cột. */
export const ReportFleetPanel: React.FC<ReportFleetPanelProps> = ({ summary, onSelectStation, onSelectUnit }) => {
  const { t } = useTranslation();
  const stations = summary.byStation ?? [];
  const rawUnits = summary.byUnit ?? [];
  const [sortKey, setSortKey] = useState<UnitSortKey>('totalHandled');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const showDistance = rawUnits.some((u) => u.totalDistanceKm > 0);

  const toggleSort = (key: UnitSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'avgResponseMinutes' ? 'asc' : 'desc');
    }
  };

  const units = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...rawUnits].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return (av - bv) * dir;
    });
  }, [rawUnits, sortKey, sortDir]);

  const sortHeader = (key: UnitSortKey, label: string, title?: string) => {
    const active = sortKey === key;
    const SortIcon = sortDir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th className={`${thClass} text-right`} title={title}>
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={`inline-flex items-center justify-end gap-1 uppercase tracking-wider cursor-pointer transition-colors ${
            active ? 'text-red-700 font-bold' : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          {label}
          {active && <SortIcon className="w-3 h-3" />}
        </button>
      </th>
    );
  };

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-red-600" />
              {t('admin.monitoring.reports.fleet.stationTitle')}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{t('admin.monitoring.reports.fleet.stationHint')}</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left">
                <th className={thClass}>{t('admin.monitoring.reports.fleet.stationCol')}</th>
                <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.fleet.responsibleCol')}</th>
                <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.fleet.completedCol')}</th>
                <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.fleet.primaryCol')}</th>
                <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.fleet.reinforcementCol')}</th>
                <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.fleet.rejectedCol')}</th>
                <th className={`${thClass} text-right`} title={t('admin.monitoring.reports.fleet.avgResponseTooltip')}>
                  {t('admin.monitoring.reports.fleet.avgResponseCol')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400 text-xs">
                    {t('admin.monitoring.reports.fleet.emptyStations')}
                  </td>
                </tr>
              ) : (
                stations.map((st) => (
                  <tr
                    key={st.stationId}
                    onClick={() => onSelectStation(st.stationId)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3 font-semibold text-slate-900">{st.stationName}</td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums text-slate-700">
                      {st.responsibleIncidents}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums font-bold text-emerald-700">
                      {st.completedIncidents}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums font-bold text-slate-900">
                      {st.primaryDispatches}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums font-bold text-sky-700">
                      {st.reinforcementDispatches}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums text-rose-600">
                      {st.rejectedDispatches}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums text-slate-600">
                      {formatMinutes(st.avgResponseMinutes)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-red-600" />
              {t('admin.monitoring.reports.fleet.unitTitle')}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{t('admin.monitoring.reports.fleet.unitHint')}</p>
          </div>
          {units.length > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-mono-data text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg shrink-0">
              <ShieldAlert className="w-3.5 h-3.5 text-sky-600" />
              {summary.primaryDispatches ?? 0} / {summary.reinforcementDispatches ?? 0}
            </span>
          )}
        </div>
        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-sm min-w-[920px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 text-left">
                <th className={thClass}>{t('admin.monitoring.reports.fleet.unitCol')}</th>
                <th className={thClass}>{t('admin.monitoring.reports.fleet.stationCol')}</th>
                {sortHeader('totalHandled', t('admin.monitoring.reports.fleet.totalHandledCol'))}
                {sortHeader('primaryHandled', t('admin.monitoring.reports.fleet.primaryCol'))}
                {sortHeader('reinforcementHandled', t('admin.monitoring.reports.fleet.reinforcementCol'))}
                {sortHeader('completedCount', t('admin.monitoring.reports.fleet.completedCol'))}
                {sortHeader('rejectedCount', t('admin.monitoring.reports.fleet.rejectedCol'))}
                {showDistance && <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.fleet.distanceCol')}</th>}
                {sortHeader('avgResponseMinutes', t('admin.monitoring.reports.fleet.avgResponseCol'), t('admin.monitoring.reports.fleet.avgResponseTooltip'))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {units.length === 0 ? (
                <tr>
                  <td colSpan={showDistance ? 9 : 8} className="px-4 py-8 text-center text-slate-400 text-xs">
                    {t('admin.monitoring.reports.fleet.emptyUnits')}
                  </td>
                </tr>
              ) : (
                units.map((u) => (
                  <tr
                    key={u.rescueUnitId}
                    onClick={() => onSelectUnit(u.rescueUnitId, u.plateNumber)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="font-mono-data font-bold text-slate-900">{u.plateNumber}</div>
                      <div className="text-[11px] text-slate-500">{unitTypeLabel(u.unitType)}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{u.stationName}</td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums font-black text-slate-900">
                      {u.totalHandled}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums font-bold text-emerald-700">
                      {u.primaryHandled}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums font-bold text-sky-700">
                      {u.reinforcementHandled}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums text-slate-700">{u.completedCount}</td>
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums text-rose-600">{u.rejectedCount}</td>
                    {showDistance && (
                      <td className="px-4 py-3 text-right font-mono-data tabular-nums text-slate-600">
                        {u.totalDistanceKm > 0 ? `${u.totalDistanceKm.toFixed(1)} km` : '—'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right font-mono-data tabular-nums text-slate-600">
                      {formatMinutes(u.avgResponseMinutes)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
