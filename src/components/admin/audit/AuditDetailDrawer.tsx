import React, { useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, Link2, Loader2, Lock, X } from 'lucide-react';
import { labelClass } from '../common/styles';
import { GuidText } from '../common/ui';
import {
  RELATED_INCIDENT_FIELD_SET,
  TECHNICAL_ID_FIELD_SET,
  actorNameLabel,
  actorRoleLabel,
  auditActionMeta,
  extractRelatedIncidentRef,
  fieldLabel,
  formatAuditFieldValue,
  formatAuditTime,
  stateChanges,
} from './auditMeta';
import { severityMeta } from '../reports/reportMeta';
import { apiClient, unwrapApi } from '../../../services/apiClient';
import { auditTrailService } from '../../../services/admin/auditTrailService';
import type { ApiResponse } from '../../../types/auth';
import type { AuditTrailEntryDto } from '../../../types/auditTrail';
import type { IncidentResponseDto } from '../../../types/incident';
import { useTranslation } from '../../../i18n';

interface AuditDetailDrawerProps {
  entry: AuditTrailEntryDto;
  onClose: () => void;
  /** Lọc nhật ký theo sự cố của bản ghi này. */
  onFilterIncident: (incidentCodeOrId: string) => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[120px_1fr] gap-3 py-2 border-b border-slate-100 last:border-0">
    <dt className="text-xs text-slate-500">{label}</dt>
    <dd className="text-sm text-slate-900 min-w-0 break-words">{children}</dd>
  </div>
);

const statusBadgeClass = (status: string) => {
  if (status === 'Completed') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'Cancelled') return 'border-slate-300 bg-slate-100 text-slate-600';
  if (status === 'Escalated') return 'border-red-200 bg-red-50 text-red-700';
  if (status === 'Linked') return 'border-violet-200 bg-violet-50 text-violet-700';
  return 'border-sky-200 bg-sky-50 text-sky-700';
};

interface RelatedIncidentState {
  loading: boolean;
  incident: IncidentResponseDto | null;
  timeline: AuditTrailEntryDto[];
}

/** Chi tiết một bản ghi — chỉ đọc. Tự động tra cứu sự cố gốc & diễn biến xử lý nếu là bản ghi gom trùng. */
export const AuditDetailDrawer: React.FC<AuditDetailDrawerProps> = ({ entry, onClose, onFilterIncident }) => {
  const { t } = useTranslation();
  const action = auditActionMeta(entry.action, entry.newStateJson);
  const Icon = action.icon;
  const changes = stateChanges(entry.oldStateJson, entry.newStateJson);
  const relatedRef = extractRelatedIncidentRef(entry.oldStateJson, entry.newStateJson);
  const [related, setRelated] = useState<RelatedIncidentState>({ loading: false, incident: null, timeline: [] });
  const [showTechIds, setShowTechIds] = useState(false);

  const readableChanges = changes.filter((c) => !TECHNICAL_ID_FIELD_SET.has(c.field));
  const technicalChanges = changes.filter((c) => TECHNICAL_ID_FIELD_SET.has(c.field));
  const visibleChanges = showTechIds || readableChanges.length === 0 ? changes : readableChanges;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!relatedRef?.incidentId) {
      setRelated({ loading: false, incident: null, timeline: [] });
      return;
    }
    let cancelled = false;
    setRelated({ loading: true, incident: null, timeline: [] });
    Promise.allSettled([
      unwrapApi(apiClient.get<ApiResponse<IncidentResponseDto>>(`/Incidents/${relatedRef.incidentId}`)),
      auditTrailService.list({ incidentId: relatedRef.incidentId }, { pageIndex: 1, pageSize: 8 }),
    ]).then(([incRes, logRes]) => {
      if (cancelled) return;
      const incident = incRes.status === 'fulfilled' ? incRes.value : null;
      const timeline = logRes.status === 'fulfilled' ? (logRes.value?.items ?? []) : [];
      setRelated({ loading: false, incident, timeline });
    });
    return () => {
      cancelled = true;
    };
  }, [relatedRef?.incidentId]);

  const relatedHeading = relatedRef
    ? relatedRef.kind === 'parent'
      ? t('admin.monitoring.audit.relatedIncident.parentTitle')
      : relatedRef.kind === 'suspected'
        ? t('admin.monitoring.audit.relatedIncident.suspectedTitle')
        : t('admin.monitoring.audit.relatedIncident.childTitle')
    : '';

  const relatedTargetCodeOrId = related.incident?.code || relatedRef?.incidentId || '';

  return (
    <div className="contents">
      <div className="fixed inset-0 bg-black/60 z-[1400]" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('admin.monitoring.audit.detailTitle')}
        className="fixed top-0 right-0 h-full w-full max-w-lg bg-white border-l border-slate-200 z-[1401] flex flex-col shadow-2xl shadow-slate-900/20 animate-drawer-in"
      >
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-bold ${action.badgeClass}`}>
            <Icon className="w-3.5 h-3.5" />
            {action.label}
          </span>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100" aria-label={t('common.close')}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {entry.description && <p className="text-sm text-slate-800">{entry.description}</p>}

          <dl>
            <Row label={t('admin.monitoring.audit.time')}>
              <span className="font-mono-data">{formatAuditTime(entry.timestamp)}</span>
            </Row>
            <Row label={t('admin.monitoring.audit.actor')}>
              {(() => {
                const name = actorNameLabel(entry.actorName, entry.actorRole);
                const role = actorRoleLabel(entry.actorRole);
                return name === role || role === '—' ? (
                  name
                ) : (
                  <>
                    {name} <span className="text-slate-500">· {role}</span>
                  </>
                );
              })()}
            </Row>
            <Row label={t('admin.monitoring.audit.incident')}>
              <div>{entry.incidentTitle || t('admin.monitoring.incident.missing')}</div>
              <div className="flex items-center gap-2">
                {entry.incidentCode && (
                  <span className="font-mono-data text-xs font-semibold text-slate-700">{entry.incidentCode}</span>
                )}
                <GuidText value={entry.incidentId} />
              </div>
              <button
                type="button"
                onClick={() => onFilterIncident(entry.incidentCode || entry.incidentId)}
                className="mt-1 text-xs font-semibold text-red-600 hover:underline"
              >
                {t('admin.monitoring.audit.viewIncidentRecords')}
              </button>
            </Row>
            <Row label={t('admin.monitoring.audit.recordId')}>
              <GuidText value={entry.id} />
            </Row>
          </dl>

          {relatedRef && (
            <section className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  {relatedHeading}
                </h3>
                {relatedRef.distanceMeters !== null && (
                  <span className="text-[11px] font-mono-data font-semibold text-teal-700 bg-white border border-teal-200 px-2 py-0.5 rounded-md">
                    {t('admin.monitoring.audit.relatedIncident.distance')}: {relatedRef.distanceMeters.toFixed(1).replace(/\.0$/, '')} m
                  </span>
                )}
              </div>

              {related.loading ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('admin.monitoring.audit.relatedIncident.loading')}
                </div>
              ) : related.incident ? (
                <div className="space-y-2.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {related.incident.code && (
                        <span className="font-mono-data text-xs font-bold text-slate-900">{related.incident.code}</span>
                      )}
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusBadgeClass(related.incident.status)}`}>
                        {t(`admin.monitoring.incident.status.${related.incident.status}`, { defaultValue: related.incident.status })}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${severityMeta(related.incident.severity).badgeClass}`}>
                        {severityMeta(related.incident.severity).label}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">{related.incident.title}</p>
                    <p className="text-xs text-slate-600">{related.incident.locationAddress}</p>
                    {related.incident.responsibleStationName && (
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t('admin.monitoring.audit.relatedIncident.station')}: <span className="font-medium text-slate-700">{related.incident.responsibleStationName}</span>
                      </p>
                    )}
                  </div>

                  {relatedRef.kind === 'parent' && (
                    <div className="rounded-lg border border-teal-200/70 bg-white p-3 space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {t('admin.monitoring.audit.relatedIncident.timelineTitle')}
                      </p>
                      {related.timeline.length === 0 ? (
                        <p className="text-xs text-slate-400">{t('admin.monitoring.audit.relatedIncident.noTimeline')}</p>
                      ) : (
                        <ol className="space-y-1.5">
                          {related.timeline.slice(0, 6).map((ev) => {
                            const meta = auditActionMeta(ev.action, ev.newStateJson);
                            return (
                              <li key={ev.id} className="flex items-start justify-between gap-2 text-xs border-b border-slate-100 last:border-0 pb-1.5 last:pb-0">
                                <div className="min-w-0">
                                  <span className="font-semibold text-slate-800">{meta.label}</span>
                                  {ev.description && <p className="text-[11px] text-slate-500 truncate">{ev.description}</p>}
                                </div>
                                <span className="font-mono-data text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                                  {formatAuditTime(ev.timestamp)}
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-600 space-y-1">
                  <p>{t('admin.monitoring.audit.relatedIncident.notFound')}</p>
                  <GuidText value={relatedRef.incidentId} />
                </div>
              )}

              <button
                type="button"
                onClick={() => onFilterIncident(relatedTargetCodeOrId)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 hover:text-teal-950 hover:underline cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {relatedRef.kind === 'parent'
                  ? t('admin.monitoring.audit.relatedIncident.viewAllParentRecords')
                  : t('admin.monitoring.audit.relatedIncident.viewAllRelatedRecords')}
              </button>
            </section>
          )}

          {changes.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className={labelClass}>{t('admin.monitoring.audit.recordedData')}</h3>
                {technicalChanges.length > 0 && readableChanges.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowTechIds((v) => !v)}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showTechIds
                      ? t('admin.monitoring.audit.hideTechnicalIds')
                      : t('admin.monitoring.audit.showTechnicalIds', { count: technicalChanges.length })}
                  </button>
                )}
              </div>
              <ul className="rounded-lg border border-slate-200 divide-y divide-slate-100">
                {visibleChanges.map((c) => {
                  const isRelatedField = RELATED_INCIDENT_FIELD_SET.has(c.field) && c.to === relatedRef?.incidentId;
                  const fromLabel = formatAuditFieldValue(c.field, c.from);
                  const toLabel = formatAuditFieldValue(c.field, c.to);
                  return (
                    <li key={c.field} className="px-3 py-2 text-sm">
                      <div className="text-xs text-slate-500">{fieldLabel(c.field)}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 break-words">
                        {fromLabel !== null && (
                          <>
                            <span className="text-slate-500 line-through decoration-slate-300">{fromLabel}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </>
                        )}
                        {isRelatedField && related.incident ? (
                          <button
                            type="button"
                            onClick={() => onFilterIncident(related.incident!.code || related.incident!.id)}
                            className="font-semibold text-teal-700 hover:underline text-left cursor-pointer"
                          >
                            <span className="font-mono-data">{related.incident.code}</span>
                            {related.incident.title ? ` · ${related.incident.title}` : ''}
                          </button>
                        ) : (
                          <span className="font-semibold text-slate-900 whitespace-pre-line">{toLabel ?? '—'}</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <div className="shrink-0 px-5 py-3 border-t border-slate-200 flex items-center gap-2 text-[11px] text-slate-500">
          <Lock className="w-3.5 h-3.5" />
          {t('admin.monitoring.readOnlyRecord')}
        </div>
      </aside>
    </div>
  );
};
