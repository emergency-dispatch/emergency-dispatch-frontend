import { SEVERITY_LEVEL_META } from '../../../data/incidentMock';
import type {
  BackendEventType,
  BackendSeverityLevel,
  CancellationReasonCode,
  IncidentSource,
} from '../../../types/incident';
import i18n from '../../../i18n';

/** Mức độ có thể lọc (backend vẫn có Unclassified cho ca AI không phân loại được rồi bị hủy). */
export const REPORT_SEVERITIES: BackendSeverityLevel[] = ['Level3', 'Level2', 'Level1', 'Unclassified'];

export const REPORT_EVENT_TYPES: BackendEventType[] = ['FireExplosion', 'TrafficAccident', 'Other', 'None'];

export const REPORT_CANCEL_REASONS: CancellationReasonCode[] = [
  'Duplicate',
  'FalseReport',
  'CitizenCancelled',
  'TestReport',
  'AutoExpired',
  'Other',
];

export const REPORT_SOURCES: IncidentSource[] = [
  'CitizenApp',
  'PhoneCall',
  'Radio',
  'Cctv',
  'FieldObservation',
  'RescueTeam',
  'Other',
];

const UNCLASSIFIED_BADGE = 'bg-slate-100 text-slate-600 border-slate-300';

export function severityMeta(severity: BackendSeverityLevel): { label: string; badgeClass: string } {
  const level = Number(severity.replace('Level', ''));
  return level === 1 || level === 2 || level === 3
    ? { label: i18n.t(`enums.severity.level${level}`), badgeClass: SEVERITY_LEVEL_META[level].badgeClass }
    : { label: i18n.t('admin.monitoring.incident.unclassified'), badgeClass: UNCLASSIFIED_BADGE };
}

export function eventTypeLabel(eventType: BackendEventType | string | undefined): string {
  switch (eventType) {
    case 'FireExplosion':
      return i18n.t('enums.category.fire');
    case 'TrafficAccident':
      return i18n.t('enums.category.accident');
    case 'Other':
      return i18n.t('enums.category.other');
    default:
      return i18n.t('enums.category.unknown');
  }
}

export const sourceLabel = (source: IncidentSource | string | undefined) =>
  source ? i18n.t(`enums.incidentSource.${source}`, { defaultValue: source }) : '—';

export const unitTypeLabel = (unitType: string | undefined) =>
  unitType ? i18n.t(`enums.unitType.${unitType}`, { defaultValue: unitType }) : '—';

export const cancellationLabel = (reason: CancellationReasonCode | null) =>
  reason ? i18n.t(`enums.cancellationReason.${reason}`, { defaultValue: reason }) : null;

/** 75.4 → "1 giờ 15 phút"; null → "—". */
export function formatMinutes(minutes: number | null): string {
  if (minutes === null || minutes === undefined) return '—';
  const total = Math.round(minutes);
  if (total < 60) return i18n.t('common.duration.minutes', { m: total });
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? i18n.t('common.duration.hoursMinutes', { h, m }) : i18n.t('common.duration.hours', { h });
}

const pad = (n: number) => String(n).padStart(2, '0');

/** dd/MM/yyyy HH:mm theo giờ địa phương. */
export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
