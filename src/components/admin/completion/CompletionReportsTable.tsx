import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Film,
  HeartHandshake,
  MapPin,
  Navigation,
  Truck,
  Users,
} from 'lucide-react';
import { thClass } from '../common/styles';
import { formatDateTime, formatMinutes, severityMeta } from '../reports/reportMeta';
import { isVideoUrl, reportTeamLabel, reportTiming } from './completionMeta';
import type { CompletionReportHistoryItemDto } from '../../../types/report';
import { useTranslation } from '../../../i18n';

interface CompletionReportsTableProps {
  items: CompletionReportHistoryItemDto[];
  loading: boolean;
  selectedId: string | null;
  onSelect: (report: CompletionReportHistoryItemDto) => void;
  /** Bấm nhãn "N tổ" → lọc các biên bản của sự cố đó. */
  onFilterIncident?: (incident: { id: string; code: string }) => void;
  /** Đang lọc theo một sự cố → nhãn "N tổ" chỉ để xem, không bấm. */
  incidentFiltered?: boolean;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function formatShortSubmittedAt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const datePart = sameYear
    ? `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`
    : `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`;
  return `${datePart} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Ảnh thu nhỏ hiện trường từ biên bản nghiệm thu; fallback sang icon video / biên bản nếu không có ảnh. */
const EvidenceThumb: React.FC<{ urls: string[]; title: string }> = ({ urls, title }) => {
  const [imgError, setImgError] = useState(false);
  const firstPhoto = urls.find((u) => !isVideoUrl(u));
  const hasVideo = urls.some((u) => isVideoUrl(u));
  const extraCount = urls.length > 1 ? urls.length - 1 : 0;

  if (firstPhoto && !imgError) {
    return (
      <div
        className="relative w-12 h-12 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0"
        title={title}
      >
        <img
          src={firstPhoto}
          alt=""
          loading="lazy"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
        {extraCount > 0 && (
          <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-slate-900/80 text-[10px] font-bold text-white leading-tight tabular-nums">
            +{extraCount}
          </span>
        )}
      </div>
    );
  }

  if (hasVideo) {
    return (
      <div
        className="relative w-12 h-12 rounded-xl border border-indigo-200/80 bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"
        title={title}
      >
        <Film className="w-5 h-5" />
        {urls.length > 1 && (
          <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-indigo-600 text-[10px] font-bold text-white leading-tight tabular-nums">
            {urls.length}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className="w-12 h-12 rounded-xl border border-emerald-200/70 bg-emerald-50/70 text-emerald-600 flex items-center justify-center shrink-0"
      title={title}
    >
      <ClipboardCheck className="w-5 h-5" />
    </div>
  );
};

/** §36: lịch sử báo cáo nghiệm thu — mỗi dòng một biên bản (một tổ, có thể nhiều xe). */
export const CompletionReportsTable: React.FC<CompletionReportsTableProps> = ({
  items,
  loading,
  selectedId,
  onSelect,
  onFilterIncident,
  incidentFiltered = false,
}) => {
  const { t } = useTranslation();
  // Ca nhiều tổ: mỗi tổ một biên bản → đếm số biên bản cùng sự cố trên trang đang xem (biên bản các tổ thường nộp
  // gần nhau nên nằm cùng trang; lọc theo sự cố để chắc chắn thấy đủ).
  const teamsByIncident = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((r) => counts.set(r.incidentId, (counts.get(r.incidentId) ?? 0) + 1));
    return counts;
  }, [items]);

  return (
    <div
      className={`rounded-xl border border-slate-200 overflow-x-auto bg-white shadow-xs transition-opacity ${
        loading ? 'opacity-60' : ''
      }`}
    >
      <table className="w-full text-sm min-w-[820px]">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-left">
            <th className={thClass}>{t('admin.monitoring.completion.table.incident')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.team')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.result')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.signer')}</th>
            <th className={`${thClass} text-right`}>{t('admin.monitoring.completion.table.submittedAt')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.length === 0 && (
            <tr>
              <td colSpan={5} className="px-4 py-10 text-center text-slate-400 text-sm">
                {loading ? t('admin.common.loading') : t('admin.monitoring.completion.table.empty')}
              </td>
            </tr>
          )}
          {items.map((report) => {
            const severity = report.incidentSeverity ? severityMeta(report.incidentSeverity) : null;
            const sevLevel = report.incidentSeverity ? Number(report.incidentSeverity.replace('Level', '')) : 0;
            const shortSev =
              sevLevel === 1 || sevLevel === 2 || sevLevel === 3
                ? t('admin.monitoring.incident.levelShort', { level: sevLevel })
                : severity?.label;
            const teamCount = teamsByIncident.get(report.incidentId) ?? 1;
            const timing = reportTiming(report);
            const evidenceCount = report.evidenceMediaUrls.length;
            const firstPlate = report.units[0]?.plateNumber;
            const extraUnits = report.units.length > 1 ? report.units.length - 1 : 0;
            const allPlates = report.units.map((u) => u.plateNumber).join(', ');

            return (
              <tr
                key={report.id}
                onClick={() => onSelect(report)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onSelect(report);
                  }
                }}
                tabIndex={0}
                className={`cursor-pointer focus:outline-none focus:bg-red-50/50 transition-colors ${
                  selectedId === report.id ? 'bg-red-50/60' : 'hover:bg-slate-50/90'
                }`}
              >
                <td className="px-4 py-3 max-w-[330px]">
                  <div className="flex items-center gap-3 min-w-0">
                    <EvidenceThumb
                      urls={report.evidenceMediaUrls}
                      title={t('admin.monitoring.completion.table.evidenceCount', { count: evidenceCount })}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {severity && shortSev && (
                          <span
                            title={severity.label}
                            className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] leading-none font-bold whitespace-nowrap ${severity.badgeClass}`}
                          >
                            {shortSev}
                          </span>
                        )}
                        <span className="font-semibold text-slate-900 truncate">{report.incidentTitle}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] leading-4 text-slate-500 min-w-0">
                        {report.incidentCode && (
                          <span className="font-mono-data text-slate-600 shrink-0">{report.incidentCode}</span>
                        )}
                        {teamCount > 1 &&
                          (onFilterIncident && !incidentFiltered ? (
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onFilterIncident({ id: report.incidentId, code: report.incidentCode });
                              }}
                              onKeyDown={(ev) => ev.stopPropagation()}
                              title={t('admin.monitoring.completion.table.teamsHint')}
                              className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-[10px] leading-none font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                            >
                              <Users className="w-3 h-3 shrink-0" />
                              <span>{t('admin.monitoring.completion.table.teams', { count: teamCount })}</span>
                            </button>
                          ) : (
                            <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-sky-200 bg-sky-50 text-[10px] leading-none font-semibold text-sky-700">
                              <Users className="w-3 h-3 shrink-0" />
                              <span>{t('admin.monitoring.completion.table.teams', { count: teamCount })}</span>
                            </span>
                          ))}
                        {report.incidentAddress && (
                          <span className="inline-flex items-center gap-0.5 min-w-0 truncate" title={report.incidentAddress}>
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{report.incidentAddress}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-xs max-w-[190px]">
                  <div className={`truncate font-semibold ${report.stationTeamDeleted ? 'text-slate-500' : 'text-slate-800'}`}>
                    {reportTeamLabel(report)}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500 min-w-0">
                    <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{report.stationName || '—'}</span>
                  </div>
                  {firstPlate && (
                    <div className="mt-1 flex items-center gap-1" title={allPlates}>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 font-mono-data text-[11px] text-slate-700">
                        <Truck className="w-3 h-3 text-slate-500 shrink-0" />
                        {firstPlate}
                      </span>
                      {extraUnits > 0 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 tabular-nums">
                          +{extraUnits}
                        </span>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-xs max-w-[290px]">
                  <p className="text-slate-800 line-clamp-1" title={report.actionsSummary || undefined}>
                    {report.actionsSummary || '—'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        report.victimsAssistedCount > 0
                          ? 'bg-emerald-50 border border-emerald-200/80 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <HeartHandshake className="w-3 h-3 shrink-0" />
                      {t('admin.monitoring.completion.table.victims', { count: report.victimsAssistedCount })}
                    </span>
                    {report.handoverEntity && (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200/80 text-[11px] font-medium text-amber-800 max-w-[180px]"
                        title={t('admin.monitoring.completion.table.handover', { to: report.handoverEntity })}
                      >
                        <ArrowRightLeft className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {t('admin.monitoring.completion.table.handover', { to: report.handoverEntity })}
                        </span>
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-700 max-w-[160px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {report.signatureUrl && (
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-medium text-slate-800 truncate">{report.signerName || '—'}</span>
                  </div>
                  {report.submittedByName && report.submittedByName !== report.signerName && (
                    <div className="text-[11px] text-slate-500 truncate mt-0.5 pl-5">{report.submittedByName}</div>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
                  <div className="font-mono-data text-slate-700" title={formatDateTime(report.submittedAt)}>
                    {formatShortSubmittedAt(report.submittedAt)}
                  </div>
                  {(timing.travelMinutes !== null || timing.onSceneMinutes !== null) && (
                    <div className="mt-1 inline-flex items-center justify-end gap-2 text-[11px] tabular-nums text-slate-500">
                      {timing.travelMinutes !== null && (
                        <span
                          className="inline-flex items-center gap-0.5 text-sky-700"
                          title={t('admin.monitoring.completion.table.travel', { time: formatMinutes(timing.travelMinutes) })}
                        >
                          <Navigation className="w-3 h-3" />
                          {formatMinutes(timing.travelMinutes)}
                        </span>
                      )}
                      {timing.onSceneMinutes !== null && (
                        <span
                          className="inline-flex items-center gap-0.5"
                          title={t('admin.monitoring.completion.table.onScene', { time: formatMinutes(timing.onSceneMinutes) })}
                        >
                          <Clock className="w-3 h-3 text-slate-400" />
                          {formatMinutes(timing.onSceneMinutes)}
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
  );
};
