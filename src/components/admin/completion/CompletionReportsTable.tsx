import React, { useMemo } from 'react';
import { Image as ImageIcon, Users } from 'lucide-react';
import { thClass } from '../common/styles';
import { formatDateTime, formatMinutes, severityMeta } from '../reports/reportMeta';
import { reportTeamLabel, reportTiming } from './completionMeta';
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
      <table className="w-full text-sm min-w-[1100px]">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-left">
            <th className={thClass}>{t('admin.monitoring.completion.table.submittedAt')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.incident')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.team')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.result')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.timing')}</th>
            <th className={thClass}>{t('admin.monitoring.completion.table.signer')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-10 text-center text-slate-400 text-sm">
                {loading ? t('admin.common.loading') : t('admin.monitoring.completion.table.empty')}
              </td>
            </tr>
          )}
          {items.map((report) => {
            const severity = report.incidentSeverity ? severityMeta(report.incidentSeverity) : null;
            const teamCount = teamsByIncident.get(report.incidentId) ?? 1;
            const timing = reportTiming(report);
            const evidenceCount = report.evidenceMediaUrls.length;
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
                className={`align-top cursor-pointer focus:outline-none focus:bg-red-50/50 ${
                  selectedId === report.id ? 'bg-red-50/60' : 'hover:bg-slate-50'
                }`}
              >
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="font-mono-data text-xs text-slate-600">{formatDateTime(report.submittedAt)}</div>
                  <div
                    className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500"
                    title={t('admin.monitoring.completion.table.evidenceCount', { count: evidenceCount })}
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                    {evidenceCount}
                  </div>
                </td>
                <td className="px-4 py-3 max-w-[300px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {severity && (
                      <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] leading-none font-bold whitespace-nowrap ${severity.badgeClass}`}>
                        {severity.label}
                      </span>
                    )}
                    <span className="font-semibold text-slate-900 truncate">{report.incidentTitle}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] leading-4 text-slate-500 min-w-0">
                    {report.incidentCode && <span className="font-mono-data text-slate-600 shrink-0">{report.incidentCode}</span>}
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
                    <span className="truncate">· {report.incidentAddress}</span>
                  </div>
                </td>
                <td className="px-4 py-3 text-xs max-w-[180px]">
                  <div className="text-slate-500 truncate">{report.stationName || '—'}</div>
                  <div className={`truncate font-semibold ${report.stationTeamDeleted ? 'text-slate-500' : 'text-slate-800'}`}>
                    {reportTeamLabel(report)}
                  </div>
                  <div className="truncate font-mono-data text-[11px] text-slate-600">
                    {report.units.map((u) => u.plateNumber).join(', ') || '—'}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs max-w-[340px]">
                  <p className="text-slate-800 line-clamp-2">{report.actionsSummary || '—'}</p>
                  <p className="mt-1 text-[11px] text-slate-500 truncate">
                    {t('admin.monitoring.completion.table.victims', { count: report.victimsAssistedCount })}
                    {report.handoverEntity && (
                      <>
                        {' · '}
                        {t('admin.monitoring.completion.table.handover', { to: report.handoverEntity })}
                      </>
                    )}
                  </p>
                </td>
                <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                  {timing.travelMinutes === null && timing.onSceneMinutes === null ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <>
                      {timing.travelMinutes !== null && (
                        <div>{t('admin.monitoring.completion.table.travel', { time: formatMinutes(timing.travelMinutes) })}</div>
                      )}
                      {timing.onSceneMinutes !== null && (
                        <div className="text-slate-500">
                          {t('admin.monitoring.completion.table.onScene', { time: formatMinutes(timing.onSceneMinutes) })}
                        </div>
                      )}
                    </>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-slate-700 max-w-[160px]">
                  <div className="truncate">{report.signerName || '—'}</div>
                  {report.submittedByName && report.submittedByName !== report.signerName && (
                    <div className="text-[11px] text-slate-500 truncate">{report.submittedByName}</div>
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
