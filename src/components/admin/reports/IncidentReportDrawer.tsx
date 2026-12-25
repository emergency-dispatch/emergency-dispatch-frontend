import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleDot, Lock, X } from 'lucide-react';
import { labelClass } from '../common/styles';
import {
  cancellationLabel,
  eventTypeLabel,
  formatDateTime,
  formatMinutes,
  severityMeta,
} from './reportMeta';
import type { IncidentHistoryItemDto } from '../../../types/report';
import { useTranslation } from '../../../i18n';

interface IncidentReportDrawerProps {
  item: IncidentHistoryItemDto;
  onClose: () => void;
  /** Mở nhật ký thao tác của sự cố (tab Sự cố của Audit Trail). */
  onOpenAudit: (incidentId: string) => void;
  /** §36: mở các báo cáo nghiệm thu của sự cố (chỉ sự cố Hoàn thành). */
  onOpenCompletion: (item: IncidentHistoryItemDto) => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[136px_1fr] gap-3 py-2 border-b border-slate-100 last:border-0">
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="text-sm text-slate-900 min-w-0 break-words">{children}</dd>
  </div>
);

/** Chi tiết một sự cố trong báo cáo: phân loại, trùng lặp, chi viện, các mốc thời gian — chỉ đọc. */
export const IncidentReportDrawer: React.FC<IncidentReportDrawerProps> = ({ item, onClose, onOpenAudit, onOpenCompletion }) => {
  const { t } = useTranslation();
  const [photoError, setPhotoError] = useState(false);
  useEffect(() => setPhotoError(false), [item.id, item.thumbnailUrl]);
  const severity = severityMeta(item.severity);
  const completed = item.status === 'Completed';
  const cancelled = item.status === 'Cancelled';
  const linked = item.status === 'Linked';
  const finalLabel = completed
    ? t('admin.monitoring.reports.drawer.completed')
    : cancelled
      ? t('admin.monitoring.reports.drawer.cancelled')
      : linked
        ? t('admin.monitoring.reports.badges.linked')
        : t('admin.monitoring.reports.drawer.completed');

  const milestones: { label: string; at: string | null; by?: string | null }[] = [
    { label: t('admin.monitoring.reports.drawer.reported'), at: item.reportedAt },
    { label: t('admin.monitoring.reports.drawer.verified'), at: item.verifiedAt, by: item.verifiedByName },
    { label: t('admin.monitoring.reports.drawer.firstDispatched'), at: item.firstDispatchedAt },
    { label: t('admin.monitoring.reports.drawer.firstArrived'), at: item.firstArrivedAt },
    { label: finalLabel, at: item.closedAt, by: item.closedByName },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const hasDispatchStats = (item.assignmentsCount ?? 0) > 0 || (item.rejectedAssignmentsCount ?? 0) > 0;

  return (
    <div className="contents">
      <div className="fixed inset-0 bg-black/60 z-[1400]" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('admin.monitoring.reports.drawer.title')}
        className="fixed top-0 right-0 h-full w-full max-w-lg bg-white border-l border-slate-200 z-[1401] flex flex-col shadow-2xl shadow-slate-900/20 animate-drawer-in"
      >
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <p className="text-base font-bold text-slate-900">{item.title}</p>
            {item.code && <p className="font-mono-data text-xs font-semibold text-slate-600 mt-0.5">{item.code}</p>}
            <p className="text-xs text-slate-500 mt-0.5">{item.locationAddress}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 shrink-0" aria-label={t('common.close')}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {item.thumbnailUrl && !photoError && (
            <a
              href={item.thumbnailUrl}
              target="_blank"
              rel="noreferrer"
              className="block rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
            >
              <img
                src={item.thumbnailUrl}
                alt={item.title}
                onError={() => setPhotoError(true)}
                className="w-full h-44 object-cover hover:scale-[1.01] transition-transform"
              />
            </a>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${severity.badgeClass}`}>{severity.label}</span>
            {completed ? (
              <span className="px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                {t('admin.monitoring.reports.completed')}
              </span>
            ) : linked ? (
              <span className="px-2 py-0.5 rounded-md border border-violet-200 bg-violet-50 text-violet-700 text-[11px] font-bold">
                {t('admin.monitoring.reports.badges.linked')}
              </span>
            ) : cancelled ? (
              <span className="px-2 py-0.5 rounded-md border border-slate-300 bg-slate-100 text-slate-600 text-[11px] font-bold">
                {t('admin.monitoring.reports.cancelled')}
                {item.cancellationReason ? ` · ${cancellationLabel(item.cancellationReason)}` : ''}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md border border-sky-200 bg-sky-50 text-sky-700 text-[11px] font-bold">
                {t(`admin.monitoring.incident.status.${item.status}`, { defaultValue: item.status })}
              </span>
            )}
            {item.isDuplicate && item.duplicateOfCode && (
              <span className="px-2 py-0.5 rounded-md border border-violet-200 bg-violet-50 text-violet-700 text-[11px] font-semibold font-mono-data">
                {t('admin.monitoring.reports.badges.duplicateOf', { code: item.duplicateOfCode })}
              </span>
            )}
            {(item.linkedReportCount ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-md border border-violet-200 bg-violet-50 text-violet-700 text-[11px] font-semibold">
                {t('admin.monitoring.reports.badges.linkedCount', { count: item.linkedReportCount ?? 0 })}
              </span>
            )}
            {(item.hasReinforcement || (item.backupRequestCount ?? 0) > 0) && (
              <span className="px-2 py-0.5 rounded-md border border-sky-200 bg-sky-50 text-sky-700 text-[11px] font-semibold">
                {t('admin.monitoring.reports.badges.reinforcement')}
              </span>
            )}
            {(item.escalationCount ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-md border border-red-200 bg-red-50 text-red-700 text-[11px] font-semibold">
                {t('admin.monitoring.reports.badges.escalation', { count: item.escalationCount ?? 0 })}
              </span>
            )}
            {item.autoDispatchState === 'Dispatched' && (
              <span className="px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                {t('admin.monitoring.reports.badges.autoDispatch')}
              </span>
            )}
            {item.isOutOfServiceArea && (
              <span className="px-2 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-amber-700 text-[11px] font-semibold">
                {t('admin.monitoring.reports.badges.outOfArea')}
              </span>
            )}
          </div>

          <dl>
            {item.eventType && (
              <Row label={t('admin.monitoring.reports.drawer.eventType')}>{eventTypeLabel(item.eventType)}</Row>
            )}
            {item.responsibleStationName && (
              <Row label={t('admin.monitoring.reports.drawer.responsibleStation')}>{item.responsibleStationName}</Row>
            )}
            {(item.duplicateOfCode || (item.linkedReportCount ?? 0) > 0) && (
              <Row label={t('admin.monitoring.reports.drawer.duplicateInfo')}>
                {item.duplicateOfCode
                  ? t('admin.monitoring.reports.badges.duplicateOf', { code: item.duplicateOfCode })
                  : t('admin.monitoring.reports.badges.linkedCount', { count: item.linkedReportCount ?? 0 })}
              </Row>
            )}
            {(item.backupRequestCount ?? 0) > 0 && (
              <Row label={t('admin.monitoring.reports.drawer.backupInfo')}>
                {t('admin.monitoring.reports.drawer.backupSummary', {
                  total: item.backupRequestCount ?? 0,
                  fulfilled: item.backupFulfilledCount ?? 0,
                })}
              </Row>
            )}
            {(item.escalationCount ?? 0) > 0 && (
              <Row label={t('admin.monitoring.reports.drawer.escalationInfo')}>
                {t('admin.monitoring.reports.drawer.escalationCount', { count: item.escalationCount ?? 0 })}
              </Row>
            )}
            {hasDispatchStats && (
              <Row label={t('admin.monitoring.reports.drawer.dispatchesInfo')}>
                <span className="font-mono-data">
                  {t('admin.monitoring.reports.drawer.dispatchesSummary', {
                    valid: item.assignmentsCount ?? 0,
                    rejected: item.rejectedAssignmentsCount ?? 0,
                  })}
                </span>
              </Row>
            )}
            <Row label={t('admin.monitoring.reports.drawer.responseTime')}>{formatMinutes(item.responseMinutes)}</Row>
            <Row label={t('admin.monitoring.reports.drawer.resolutionTime')}>{formatMinutes(item.resolutionMinutes)}</Row>
            <Row label={t('admin.monitoring.reports.drawer.stations')}>{item.stations.length > 0 ? item.stations.join(', ') : '—'}</Row>
            <Row label={t('admin.monitoring.reports.drawer.units')}>
              {item.units.length > 0 ? <span className="font-mono-data">{item.units.join(', ')}</span> : '—'}
            </Row>
            {item.aiSeverityScore !== null && <Row label={t('admin.monitoring.reports.drawer.aiConfidence')}>{item.aiSeverityScore}%</Row>}
            {item.resolutionSummary && <Row label={t('admin.monitoring.reports.drawer.resolutionSummary')}>{item.resolutionSummary}</Row>}
          </dl>

          <section className="space-y-2">
            <h3 className={labelClass}>{t('admin.monitoring.reports.drawer.milestones')}</h3>
            <ol className="space-y-2.5">
              {milestones.map((m) => (
                <li key={m.label} className="flex items-start gap-2.5">
                  {m.at ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <CircleDot className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className={`text-sm ${m.at ? 'text-slate-900' : 'text-slate-400'}`}>{m.label}</p>
                    <p className="text-[11px] text-slate-500 font-mono-data">
                      {m.at ? formatDateTime(m.at) : t('admin.monitoring.reports.drawer.none')}
                      {m.at && m.by ? <span className="font-sans"> · {m.by}</span> : null}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <div className="flex flex-col items-start gap-1">
            {completed && (
              <button
                type="button"
                onClick={() => onOpenCompletion(item)}
                className="text-xs font-semibold text-red-600 hover:underline"
              >
                {t('admin.monitoring.reports.drawer.viewCompletion')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAudit(item.id)}
              className="text-xs font-semibold text-red-600 hover:underline"
            >
              {t('admin.monitoring.reports.drawer.viewAudit')}
            </button>
          </div>
        </div>

        <div className="shrink-0 px-5 py-3 border-t border-slate-200 flex items-center gap-2 text-[11px] text-slate-500">
          <Lock className="w-3.5 h-3.5" />
          {t('admin.monitoring.reports.drawer.readOnly')}
        </div>
      </aside>
    </div>
  );
};
