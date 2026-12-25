import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  Car,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  FileSpreadsheet,
  FileText,
  Flame,
  Layers,
  Link2,
  ListFilter,
  Loader2,
  MapPin,
  MapPinOff,
  RefreshCw,
  Search,
  ShieldPlus,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Truck,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { IncidentReportDrawer } from '../../components/admin/reports/IncidentReportDrawer';
import { ReportAnalyticsOverview, ReportFleetPanel } from '../../components/admin/reports/ReportAnalyticsPanel';
import {
  REPORT_CANCEL_REASONS,
  REPORT_EVENT_TYPES,
  REPORT_SEVERITIES,
  cancellationLabel,
  eventTypeLabel,
  formatDateTime,
  formatMinutes,
  severityMeta,
} from '../../components/admin/reports/reportMeta';
import { DateRangeFilter, YMD_PATTERN } from '../../components/admin/common/DateRangeFilter';
import { Notice, Pagination, type NoticeState } from '../../components/admin/common/ui';
import { showToast } from '../../components/admin/common/toastStore';
import { inputClass, labelClass, thClass } from '../../components/admin/common/styles';
import { useDebouncedValue, useInitialQueryParams, useServiceQuery } from '../../components/admin/common/hooks';
import { reportAdminService } from '../../services/admin/reportAdminService';
import {
  buildReportSummary,
  exportFilteredReportCsv,
  filterReportItems,
  hasClientOnlyReportFilter,
  invalidateReportDatasetCache,
  loadRichReportDataset,
  subscribeReportDatasetEnriched,
  type RichIncidentRecord,
  type RichReportDataset,
} from '../../services/admin/reportAnalytics';
import { stationAdminService } from '../../services/admin/stationAdminService';
import { getApiErrorMessage } from '../../services/apiClient';
import type {
  BackendEventType,
  BackendSeverityLevel,
  CancellationReasonCode,
} from '../../types/incident';
import type { ClosedIncidentFilter, IncidentHistoryItemDto, IncidentReportFilter, ReportFormat } from '../../types/report';
import { useTranslation } from '../../i18n';

const PAGE_SIZE = 20;

const STATUS_VALUES = ['All', 'Completed', 'Duplicate', 'Cancelled', 'Active', 'AllIncidents'] as const;
const STATUSES = [
  { value: 'All', labelKey: 'closedAll' },
  { value: 'Completed', labelKey: 'completed' },
  { value: 'Duplicate', labelKey: 'duplicate' },
  { value: 'Cancelled', labelKey: 'cancelled' },
  { value: 'Active', labelKey: 'active' },
  { value: 'AllIncidents', labelKey: 'allIncidents' },
] as const satisfies readonly { value: ClosedIncidentFilter; labelKey: string }[];

type ReportTab = 'incidents' | 'analytics' | 'fleet';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Ngày giờ rút gọn: bỏ năm hiện tại để bảng đỡ rối (hover vẫn hiện đầy đủ dd/MM/yyyy HH:mm). */
function formatShortDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const datePart = sameYear
    ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`
    : `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`;
  return `${datePart} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Ảnh thu nhỏ hiện trường (nếu có) kèm biểu tượng loại sự cố; tự chuyển sang icon màu nếu ảnh lỗi / không có ảnh. */
const IncidentVisualThumb: React.FC<{ item: RichIncidentRecord }> = ({ item }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const typeLabel = eventTypeLabel(item.eventType);
  const meta =
    item.eventType === 'FireExplosion'
      ? { Icon: Flame, box: 'bg-red-50 border-red-200/80 text-red-600', badge: 'bg-red-600 text-white' }
      : item.eventType === 'TrafficAccident'
        ? { Icon: Car, box: 'bg-amber-50 border-amber-200/80 text-amber-600', badge: 'bg-amber-500 text-white' }
        : { Icon: AlertTriangle, box: 'bg-slate-100 border-slate-200 text-slate-500', badge: 'bg-slate-600 text-white' };
  const Icon = meta.Icon;

  if (item.thumbnailUrl && !imgFailed) {
    return (
      <div
        className="relative w-11 h-11 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0"
        title={typeLabel}
      >
        <img
          src={item.thumbnailUrl}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
        <span
          className={`absolute bottom-0.5 right-0.5 w-4 h-4 rounded-md flex items-center justify-center shadow-xs ring-1 ring-white ${meta.badge}`}
        >
          <Icon className="w-2.5 h-2.5" />
        </span>
      </div>
    );
  }

  return (
    <div
      className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${meta.box}`}
      title={typeLabel}
    >
      <Icon className="w-5 h-5" />
    </div>
  );
};

const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: string;
  active?: boolean;
  onClick?: () => void;
}> = ({ label, value, hint, tone = 'text-slate-900', active = false, onClick }) => {
  const cls = `group rounded-xl border px-4 py-3 text-left transition-all ${
    active ? 'border-red-400 bg-red-50/40 ring-1 ring-red-200' : 'border-slate-200 bg-white'
  } ${onClick ? 'hover:border-slate-300 hover:bg-slate-50/80 hover:shadow-xs cursor-pointer' : ''}`;
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {onClick && (
          <ArrowUpRight
            className={`w-3.5 h-3.5 shrink-0 transition-opacity ${
              active ? 'text-red-500 opacity-100' : 'text-slate-400 opacity-50 group-hover:opacity-100'
            }`}
          />
        )}
      </div>
      <p className={`text-2xl font-extrabold tabular-nums tracking-tight mt-1 ${tone}`}>{value}</p>
      {hint && <p className="text-[11px] text-slate-500 mt-0.5 truncate">{hint}</p>}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
};

/** Báo cáo & thống kê sự cố toàn hệ thống: lọc chi tiết theo tình huống, phân tích tổng quan, hiệu suất Trạm & Đội xe, xuất CSV/PDF. */
const ReportsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const initial = useInitialQueryParams();
  const dateParam = (key: string) => (YMD_PATTERN.test(initial.text(key)) ? initial.text(key) : '');

  const [fromDate, setFromDate] = useState(() => dateParam('from'));
  const [toDate, setToDate] = useState(() => dateParam('to'));
  const [stationId, setStationId] = useState(() => initial.text('station'));
  const [rescueUnitId, setRescueUnitId] = useState(() => initial.text('unit'));
  const [rescueUnitPlate, setRescueUnitPlate] = useState('');
  const [status, setStatus] = useState<ClosedIncidentFilter>(
    () => initial.oneOf('status', STATUS_VALUES) || 'All'
  );
  const [severity, setSeverity] = useState<BackendSeverityLevel | ''>(() => initial.oneOf('severity', REPORT_SEVERITIES));
  const [eventType, setEventType] = useState<BackendEventType | ''>(() => initial.oneOf('eventType', REPORT_EVENT_TYPES));
  const [cancellationReason, setCancellationReason] = useState<CancellationReasonCode | ''>(
    () => initial.oneOf('cancelReason', REPORT_CANCEL_REASONS)
  );
  const [hasBackup, setHasBackup] = useState(false);
  const [hasEscalation, setHasEscalation] = useState(false);
  const [autoDispatched, setAutoDispatched] = useState(false);
  const [search, setSearch] = useState(() => initial.text('search'));
  const debouncedSearch = useDebouncedValue(search.trim());
  const hasUrlFilter = Boolean(
    initial.text('from') ||
      initial.text('to') ||
      initial.text('station') ||
      initial.text('unit') ||
      initial.text('status') ||
      initial.text('severity') ||
      initial.text('eventType') ||
      initial.text('cancelReason') ||
      initial.text('search'),
  );
  const [showAdvanced, setShowAdvanced] = useState(
    () => Boolean(initial.text('from') || initial.text('to') || initial.text('severity') || initial.text('eventType') || initial.text('cancelReason')),
  );
  const [showAllStats, setShowAllStats] = useState(false);
  // Mở trực tiếp trang Báo cáo → vào Phân tích tổng quan; nếu mở từ link lọc sẵn (VD biên bản nghiệm thu) → vào Danh sách sự cố.
  const [activeTab, setActiveTab] = useState<ReportTab>(() => (hasUrlFilter ? 'incidents' : 'analytics'));
  const [pageIndex, setPageIndex] = useState(1);
  const [selected, setSelected] = useState<IncidentHistoryItemDto | null>(null);
  const [exporting, setExporting] = useState<ReportFormat | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);

  const filter: IncidentReportFilter = useMemo(
    () => ({
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      stationId: stationId || undefined,
      status,
      severity: severity || undefined,
      search: debouncedSearch || undefined,
      ...(rescueUnitId ? { rescueUnitId } : {}),
      ...(eventType ? { eventType } : {}),
      ...(cancellationReason ? { cancellationReason } : {}),
      ...(hasBackup ? { hasBackup: true } : {}),
      ...(hasEscalation ? { hasEscalation: true } : {}),
      ...(autoDispatched ? { autoDispatched: true } : {}),
    }),
    [
      fromDate,
      toDate,
      stationId,
      status,
      severity,
      debouncedSearch,
      rescueUnitId,
      eventType,
      cancellationReason,
      hasBackup,
      hasEscalation,
      autoDispatched,
    ],
  );

  // Tải pha 1 theo khoảng ngày (lưu cache 60s), tự cập nhật mượt khi pha 2 (audit-trail) xong ở nền.
  const datasetKey = `${fromDate}#${toDate}`;
  const dataset = useServiceQuery(
    () => loadRichReportDataset(fromDate || undefined, toDate || undefined),
    datasetKey,
  );
  const [enrichedOverride, setEnrichedOverride] = useState<{ key: string; data: RichReportDataset } | null>(null);
  useEffect(() => {
    return subscribeReportDatasetEnriched((key, data) => {
      if (key === datasetKey) setEnrichedOverride({ key, data });
    });
  }, [datasetKey]);

  const activeDataset = enrichedOverride?.key === datasetKey ? enrichedOverride.data : dataset.data;
  const stations = useServiceQuery(() => stationAdminService.list({ pageIndex: 1, pageSize: 500 }), 'report-stations');

  const stationNameById = useMemo(
    () => new Map((stations.data?.items ?? []).map((st) => [st.id, st.name])),
    [stations.data],
  );

  const filteredItems = useMemo(
    () => filterReportItems(activeDataset?.items ?? [], filter, stationNameById),
    [activeDataset, filter, stationNameById],
  );
  const s = useMemo(() => (activeDataset ? buildReportSummary(filteredItems) : null), [activeDataset, filteredItems]);

  const handleRefresh = () => {
    invalidateReportDatasetCache(datasetKey);
    setEnrichedOverride(null);
    dataset.reload();
  };
  const total = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePageIndex = Math.min(pageIndex, totalPages);
  const pageItems = useMemo(
    () => filteredItems.slice((safePageIndex - 1) * PAGE_SIZE, safePageIndex * PAGE_SIZE),
    [filteredItems, safePageIndex],
  );

  const withPageReset =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPageIndex(1);
    };

  const hasFilter = !!(
    fromDate ||
    toDate ||
    stationId ||
    rescueUnitId ||
    status !== 'All' ||
    severity ||
    eventType ||
    cancellationReason ||
    hasBackup ||
    hasEscalation ||
    autoDispatched ||
    search
  );

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setStationId('');
    setRescueUnitId('');
    setRescueUnitPlate('');
    setStatus('All');
    setSeverity('');
    setEventType('');
    setCancellationReason('');
    setHasBackup(false);
    setHasEscalation(false);
    setAutoDispatched(false);
    setSearch('');
    setPageIndex(1);
  };

  const drillToIncidents = (apply: () => void) => {
    apply();
    setPageIndex(1);
    setActiveTab('incidents');
  };

  const handleExport = async (format: ReportFormat) => {
    setExporting(format);
    setNotice(null);
    try {
      const name =
        format === 'Csv' && hasClientOnlyReportFilter(filter) && s
          ? exportFilteredReportCsv(filteredItems, s)
          : await reportAdminService.exportIncidents(filter, format);
      setNotice(null);
      showToast(t('admin.monitoring.reports.downloaded', { name }));
    } catch (err) {
      setNotice({ kind: 'error', message: getApiErrorMessage(err, t('admin.monitoring.reports.exportFailed')) });
    } finally {
      setExporting(null);
    }
  };

  const resolvedUnitPlate =
    rescueUnitPlate || s?.byUnit?.find((u) => u.rescueUnitId === rescueUnitId)?.plateNumber || rescueUnitId;

  const flagButtons = [
    { key: 'hasBackup' as const, active: hasBackup, toggle: () => withPageReset(setHasBackup)(!hasBackup), label: t('admin.monitoring.reports.flagBackup') },
    { key: 'hasEscalation' as const, active: hasEscalation, toggle: () => withPageReset(setHasEscalation)(!hasEscalation), label: t('admin.monitoring.reports.flagEscalation') },
    { key: 'autoDispatched' as const, active: autoDispatched, toggle: () => withPageReset(setAutoDispatched)(!autoDispatched), label: t('admin.monitoring.reports.flagAutoDispatch') },
  ];

  const advancedFilterCount = [
    fromDate || toDate,
    severity,
    eventType,
    cancellationReason,
    hasBackup,
    hasEscalation,
    autoDispatched,
  ].filter(Boolean).length;
  const clientOnlyFilterActive = hasClientOnlyReportFilter(filter);

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_auto] gap-3 items-end">
          <div className="space-y-1.5">
            <label className={labelClass}>{t('admin.monitoring.reports.search')}</label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => withPageReset(setSearch)(e.target.value)}
                placeholder={t('admin.monitoring.reports.searchPlaceholder')}
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className={labelClass}>{t('admin.monitoring.reports.station')}</label>
            <select value={stationId} onChange={(e) => withPageReset(setStationId)(e.target.value)} className={inputClass}>
              <option value="">{t('admin.monitoring.reports.allStations')}</option>
              {(stations.data?.items ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className={labelClass}>{t('admin.monitoring.reports.result')}</label>
            <select
              value={status}
              onChange={(e) => withPageReset(setStatus)(e.target.value as ClosedIncidentFilter)}
              className={inputClass}
            >
              {STATUSES.map((st) => (
                <option key={st.value} value={st.value}>
                  {t(`admin.monitoring.reports.${st.labelKey}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                showAdvanced || advancedFilterCount > 0
                  ? 'border-red-300 bg-red-50/70 text-red-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {t('admin.monitoring.reports.advancedFilters')}
              {advancedFilterCount > 0 && (
                <span className="font-mono-data px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] leading-none">
                  {advancedFilterCount}
                </span>
              )}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
            </button>
            {hasFilter && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 px-2.5 py-2.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                {t('admin.common.clearFilters')}
              </button>
            )}
          </div>
        </div>

        {rescueUnitId && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-xs font-semibold text-sky-800">
              <Truck className="w-3.5 h-3.5" />
              {t('admin.monitoring.reports.unitFilterBadge', { plate: resolvedUnitPlate })}
              <button
                type="button"
                aria-label={t('admin.monitoring.reports.clearUnitFilter')}
                onClick={() => {
                  setRescueUnitId('');
                  setRescueUnitPlate('');
                  setPageIndex(1);
                }}
                className="p-0.5 rounded hover:bg-sky-100"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          </div>
        )}

        {showAdvanced && (
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className={labelClass}>{t('admin.monitoring.reports.severity')}</label>
                <select
                  value={severity}
                  onChange={(e) => withPageReset(setSeverity)(e.target.value as BackendSeverityLevel | '')}
                  className={inputClass}
                >
                  <option value="">{t('admin.monitoring.reports.allSeverities')}</option>
                  {REPORT_SEVERITIES.map((lv) => (
                    <option key={lv} value={lv}>
                      {severityMeta(lv).label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className={labelClass}>{t('admin.monitoring.reports.eventType')}</label>
                <select
                  value={eventType}
                  onChange={(e) => withPageReset(setEventType)(e.target.value as BackendEventType | '')}
                  className={inputClass}
                >
                  <option value="">{t('admin.monitoring.reports.allEventTypes')}</option>
                  {REPORT_EVENT_TYPES.map((ev) => (
                    <option key={ev} value={ev}>
                      {eventTypeLabel(ev)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className={labelClass}>{t('admin.monitoring.reports.cancellationReason')}</label>
                <select
                  value={cancellationReason}
                  onChange={(e) => withPageReset(setCancellationReason)(e.target.value as CancellationReasonCode | '')}
                  className={inputClass}
                >
                  <option value="">{t('admin.monitoring.reports.allCancellationReasons')}</option>
                  {REPORT_CANCEL_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {cancellationLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <DateRangeFilter
              fromDate={fromDate}
              toDate={toDate}
              onChange={(from, to) => {
                setFromDate(from);
                setToDate(to);
                setPageIndex(1);
              }}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {flagButtons.map((btn) => (
                  <button
                    key={btn.key}
                    type="button"
                    aria-pressed={btn.active}
                    onClick={btn.toggle}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      btn.active
                        ? 'border-red-500 bg-red-50 text-red-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </DateRangeFilter>
          </div>
        )}
      </div>

      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <StatCard
            label={t('admin.monitoring.reports.statClosed')}
            value={s?.total ?? '—'}
            hint={
              s?.completionRatePct != null
                ? t('admin.monitoring.reports.statCompletionRate', { pct: s.completionRatePct })
                : undefined
            }
          />
          <StatCard
            label={t('admin.monitoring.reports.completed')}
            value={s?.completed ?? '—'}
            tone="text-emerald-700"
            active={status === 'Completed'}
            onClick={() => drillToIncidents(() => setStatus(status === 'Completed' ? 'All' : 'Completed'))}
          />
          <StatCard
            label={t('admin.monitoring.reports.statDispatches')}
            value={s ? (s.totalDispatches ?? 0) : '—'}
            tone="text-sky-700"
            active={activeTab === 'fleet'}
            hint={
              s
                ? t('admin.monitoring.reports.statDispatchesHint', {
                    primary: s.primaryDispatches ?? 0,
                    reinforcement: s.reinforcementDispatches ?? 0,
                  })
                : undefined
            }
            onClick={() => setActiveTab('fleet')}
          />
        </div>

        {showAllStats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              label={t('admin.monitoring.reports.statDuplicate')}
              value={s ? (s.duplicate ?? 0) : '—'}
              tone="text-violet-700"
              active={status === 'Duplicate'}
              hint={
                s
                  ? t('admin.monitoring.reports.statDuplicateHint', {
                      confirmed: s.duplicateConfirmed ?? 0,
                      linked: s.linkedPendingConfirm ?? 0,
                    })
                  : undefined
              }
              onClick={() => drillToIncidents(() => setStatus(status === 'Duplicate' ? 'All' : 'Duplicate'))}
            />
            <StatCard
              label={t('admin.monitoring.reports.statCancelledOther')}
              value={s ? (s.cancelledNonDuplicate ?? s.cancelled) : '—'}
              tone="text-slate-700"
              active={status === 'Cancelled'}
              hint={t('admin.monitoring.reports.statCancelledOtherHint')}
              onClick={() => drillToIncidents(() => setStatus(status === 'Cancelled' ? 'All' : 'Cancelled'))}
            />
            <StatCard
              label={t('admin.monitoring.reports.statAvgResponse')}
              value={s ? formatMinutes(s.avgResponseMinutes) : '—'}
              hint={t('admin.monitoring.reports.statAvgResponseHint')}
            />
            <StatCard
              label={t('admin.monitoring.reports.statAvgResolution')}
              value={s ? formatMinutes(s.avgResolutionMinutes) : '—'}
              hint={t('admin.monitoring.reports.statAvgResolutionHint')}
            />
          </div>
        )}

        <div className="flex justify-center">
          <button
            type="button"
            aria-expanded={showAllStats}
            onClick={() => setShowAllStats((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            {showAllStats ? t('admin.monitoring.reports.collapseStats') : t('admin.monitoring.reports.expandStats')}
            <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${showAllStats ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {dataset.error && <Notice notice={{ kind: 'error', message: dataset.error }} />}
      {activeDataset?.truncated && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-800"
        >
          {t('admin.monitoring.reports.truncatedNotice')}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
          {(
            [
              ['analytics', t('admin.monitoring.reports.tabs.analytics'), BarChart3, null],
              ['fleet', t('admin.monitoring.reports.tabs.fleet'), Truck, s?.byUnit?.length ?? null],
              ['incidents', t('admin.monitoring.reports.tabs.incidents'), ListFilter, total],
            ] as const
          ).map(([id, label, Icon, badge]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {label}
              {badge !== null && (
                <span className="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  {badge}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={dataset.loading}
            title={t('admin.monitoring.refresh')}
            aria-label={t('admin.monitoring.refresh')}
            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-600 hover:border-slate-400 hover:text-slate-900 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${dataset.loading ? 'animate-spin' : ''}`} />
          </button>
          {(
            [
              ['Csv', t('admin.monitoring.reports.exportCsv'), FileSpreadsheet],
              ['Pdf', t('admin.monitoring.reports.exportPdf'), FileText],
            ] as const
          ).map(([format, label, Icon]) => {
            const pdfBlocked = format === 'Pdf' && clientOnlyFilterActive;
            return (
              <button
                key={format}
                type="button"
                onClick={() => handleExport(format)}
                disabled={!!exporting || total === 0 || pdfBlocked}
                title={
                  total === 0
                    ? t('admin.monitoring.reports.nothingToExport')
                    : pdfBlocked
                      ? t('admin.monitoring.reports.pdfClientFilterHint')
                      : t('admin.monitoring.reports.exportNote')
                }
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 whitespace-nowrap shrink-0 hover:border-red-400 hover:text-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {exporting === format ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Icon className="w-3.5 h-3.5 shrink-0" />}
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {dataset.loading && !s && activeTab !== 'incidents' && (
        <div className="rounded-xl border border-slate-200 bg-white p-10 flex items-center justify-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-red-500" />
          <span>{t('admin.common.loading')}</span>
        </div>
      )}

      {activeTab === 'analytics' && s && (
        <ReportAnalyticsOverview
          summary={s}
          items={filteredItems}
          fromDate={fromDate || undefined}
          toDate={toDate || undefined}
          onChangeDateRange={(from, to) => {
            setFromDate(from);
            setToDate(to);
            setPageIndex(1);
          }}
          onFilterEventType={(ev) => drillToIncidents(() => setEventType(ev as BackendEventType))}
          onFilterSeverity={(lv) => drillToIncidents(() => setSeverity(lv as BackendSeverityLevel))}
          onFilterCancelReason={(r) => drillToIncidents(() => setCancellationReason(r as CancellationReasonCode))}
          onFilterDuplicate={() => drillToIncidents(() => setStatus('Duplicate'))}
          onSelectStation={(stId) => drillToIncidents(() => setStationId(stId))}
          onToggleFlag={(flag) =>
            drillToIncidents(() => {
              if (flag === 'hasBackup') setHasBackup(true);
              if (flag === 'hasEscalation') setHasEscalation(true);
              if (flag === 'autoDispatched') setAutoDispatched(true);
            })
          }
        />
      )}

      {activeTab === 'fleet' && s && (
        <ReportFleetPanel
          summary={s}
          onSelectStation={(stId) => drillToIncidents(() => setStationId(stId))}
          onSelectUnit={(unitId, plate) =>
            drillToIncidents(() => {
              setRescueUnitId(unitId);
              setRescueUnitPlate(plate);
            })
          }
        />
      )}

      {activeTab === 'incidents' && (
        <>
          <div
            className={`rounded-xl border border-slate-200 overflow-x-auto bg-white shadow-xs transition-opacity ${
              dataset.loading ? 'opacity-60' : ''
            }`}
          >
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left">
                  <th className={thClass}>{t('admin.monitoring.reports.table.incident')}</th>
                  <th className={thClass}>{t('admin.monitoring.reports.severity')}</th>
                  <th className={thClass}>{t('admin.monitoring.reports.result')}</th>
                  <th className={thClass}>{t('admin.monitoring.reports.table.stationsUnits')}</th>
                  <th className={`${thClass} text-right`}>{t('admin.monitoring.reports.table.reportedAt')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageItems.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-sm">
                      {dataset.loading ? t('admin.common.loading') : t('admin.monitoring.reports.table.empty')}
                    </td>
                  </tr>
                )}
                {pageItems.map((item) => {
                  const sev = severityMeta(item.severity);
                  const sevLevel = Number(item.severity.replace('Level', ''));
                  const shortSeverity =
                    sevLevel === 1 || sevLevel === 2 || sevLevel === 3
                      ? t('admin.monitoring.incident.levelShort', { level: sevLevel })
                      : '—';
                  const stationLabel = item.stations[0] || item.responsibleStationName || '—';
                  const extraStations = item.stations.length > 1 ? item.stations.length - 1 : 0;
                  const extraUnits = item.units.length > 1 ? item.units.length - 1 : 0;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelected(item)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          setSelected(item);
                        }
                      }}
                      tabIndex={0}
                      className={`cursor-pointer focus:outline-none focus:bg-red-50/50 transition-colors ${
                        selected?.id === item.id ? 'bg-red-50/60' : 'hover:bg-slate-50/90'
                      }`}
                    >
                      <td className="px-4 py-3 max-w-[360px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <IncidentVisualThumb item={item} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-slate-900 truncate">{item.title}</span>
                              {item.isDuplicate && item.duplicateOfCode && (
                                <span
                                  title={t('admin.monitoring.reports.badges.duplicateOf', { code: item.duplicateOfCode })}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-violet-700 shrink-0"
                                >
                                  <Copy className="w-3 h-3" />
                                </span>
                              )}
                              {(item.linkedReportCount ?? 0) > 0 && (
                                <span
                                  title={t('admin.monitoring.reports.badges.linkedCount', { count: item.linkedReportCount ?? 0 })}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-[10px] font-bold text-violet-700 font-mono-data shrink-0"
                                >
                                  <Layers className="w-3 h-3" />+{item.linkedReportCount}
                                </span>
                              )}
                              {(item.hasReinforcement || (item.backupRequestCount ?? 0) > 0) && (
                                <span
                                  title={t('admin.monitoring.reports.badges.reinforcement')}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-700 shrink-0"
                                >
                                  <ShieldPlus className="w-3 h-3" />
                                </span>
                              )}
                              {(item.escalationCount ?? 0) > 0 && (
                                <span
                                  title={t('admin.monitoring.reports.badges.escalation', { count: item.escalationCount ?? 0 })}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-[10px] font-bold text-red-700 font-mono-data shrink-0"
                                >
                                  <TrendingUp className="w-3 h-3" />×{item.escalationCount}
                                </span>
                              )}
                              {item.autoDispatchState === 'Dispatched' && (
                                <span
                                  title={t('admin.monitoring.reports.badges.autoDispatch')}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0"
                                >
                                  <Sparkles className="w-3 h-3" />
                                </span>
                              )}
                              {item.isOutOfServiceArea && (
                                <span
                                  title={t('admin.monitoring.reports.badges.outOfArea')}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700 shrink-0"
                                >
                                  <MapPinOff className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 min-w-0">
                              {item.code && (
                                <span className="font-mono-data text-slate-600 shrink-0">{item.code}</span>
                              )}
                              {item.locationAddress && (
                                <span className="inline-flex items-center gap-1 min-w-0 truncate" title={item.locationAddress}>
                                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{item.locationAddress}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          title={sev.label}
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${sev.badgeClass}`}
                        >
                          {shortSeverity}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {item.status === 'Completed' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {t('admin.monitoring.reports.completed')}
                          </span>
                        ) : item.status === 'Linked' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200/80 font-semibold text-violet-700">
                            <Link2 className="w-3.5 h-3.5" />
                            {t('admin.monitoring.reports.badges.linked')}
                          </span>
                        ) : item.status === 'Cancelled' ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-semibold text-slate-600">
                              <XCircle className="w-3.5 h-3.5" />
                              {t('admin.monitoring.incident.status.Cancelled')}
                            </span>
                            {item.cancellationReason && (
                              <div className="text-[11px] text-slate-500 pl-0.5">
                                {cancellationLabel(item.cancellationReason)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200/80 font-semibold text-sky-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                            {t(`admin.monitoring.incident.status.${item.status}`, { defaultValue: item.status })}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-[180px]">
                        <div className="flex items-center gap-1 min-w-0" title={item.stations.join(', ') || stationLabel}>
                          <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{stationLabel}</span>
                          {extraStations > 0 && (
                            <span className="text-[10px] font-mono-data px-1 rounded bg-slate-100 text-slate-600 shrink-0">
                              +{extraStations}
                            </span>
                          )}
                        </div>
                        {item.units.length > 0 && (
                          <div className="mt-1 flex items-center gap-1" title={item.units.join(', ')}>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[11px] font-mono-data text-slate-700">
                              <Truck className="w-3 h-3 text-slate-500" />
                              {item.units[0]}
                            </span>
                            {extraUnits > 0 && (
                              <span className="text-[10px] font-mono-data font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700">
                                +{extraUnits}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
                        <div
                          className="font-mono-data text-slate-700"
                          title={formatDateTime(item.reportedAt)}
                        >
                          {formatShortDateTime(item.reportedAt)}
                        </div>
                        {(item.responseMinutes !== null || item.resolutionMinutes !== null) && (
                          <div className="mt-1 inline-flex items-center justify-end gap-2 text-[11px] tabular-nums text-slate-500">
                            {item.responseMinutes !== null && (
                              <span
                                className="inline-flex items-center gap-0.5 text-sky-700"
                                title={`${t('admin.monitoring.reports.table.response')}: ${formatMinutes(item.responseMinutes)}`}
                              >
                                <Zap className="w-3 h-3" />
                                {formatMinutes(item.responseMinutes)}
                              </span>
                            )}
                            {item.resolutionMinutes !== null && (
                              <span
                                className="inline-flex items-center gap-0.5"
                                title={`${t('admin.monitoring.reports.table.resolution')}: ${formatMinutes(item.resolutionMinutes)}`}
                              >
                                <Clock className="w-3 h-3 text-slate-400" />
                                {formatMinutes(item.resolutionMinutes)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {activeDataset && (
            <Pagination
              pageIndex={safePageIndex}
              totalPages={totalPages}
              totalCount={total}
              onChange={setPageIndex}
            />
          )}
        </>
      )}

      {selected && (
        <IncidentReportDrawer
          item={selected}
          onClose={() => setSelected(null)}
          onOpenAudit={(id) => navigate(`/admin/audit-trail?incident=${id}`)}
          onOpenCompletion={(it) =>
            navigate(
              `/admin/completion-reports?incident=${encodeURIComponent(it.id)}&code=${encodeURIComponent(it.code ?? '')}`
            )
          }
        />
      )}
    </div>
  );
};

export default ReportsPage;
