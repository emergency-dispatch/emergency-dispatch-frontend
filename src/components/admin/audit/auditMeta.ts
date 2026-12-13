import {
  Ban,
  Bot,
  Building2,
  CircleCheck,
  ClipboardList,
  Combine,
  FileDown,
  EyeOff,
  ListTree,
  Lock,
  LockOpen,
  Megaphone,
  Package,
  Pencil,
  Plus,
  Settings,
  ShieldAlert,
  Siren,
  Tags,
  TrafficCone,
  Trash2,
  TriangleAlert,
  Truck,
  Undo2,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { aiVoteModelName, aiVotePercent } from '../../../types/aiVote';
import type { AuditAction, SystemAuditAction, SystemAuditEntityType } from '../../../types/auditTrail';
import i18n from '../../../i18n';
import { trafficJamAuditDecision } from '../../../utils/trafficJamAudit';
import { adminMonitoringVi } from '../../../i18n/locales/vi/admin/monitoring';
import { cancellationLabel, eventTypeLabel, severityMeta, sourceLabel, unitTypeLabel } from '../reports/reportMeta';
import { GUID_PATTERN } from '../../../services/admin/auditTrailService';

// Nhóm chỉ để tô màu / gắn icon — backend lọc theo từng hành động, không theo nhóm.
type AuditGroup = 'incident' | 'dispatch' | 'escalation' | 'privacy' | 'field' | 'duplicate' | 'autoDispatch';

const GROUP_META: Record<AuditGroup, { icon: LucideIcon; badgeClass: string }> = {
  incident: { icon: Siren, badgeClass: 'bg-red-50 text-red-700 border-red-200' },
  dispatch: { icon: ClipboardList, badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  escalation: { icon: TriangleAlert, badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  privacy: { icon: EyeOff, badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' },
  // §21.2 yêu cầu chi viện / báo vấn đề từ đội hiện trường.
  field: { icon: Megaphone, badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  // BR-07 gom / tách báo cáo trùng.
  duplicate: { icon: Combine, badgeClass: 'bg-teal-50 text-teal-700 border-teal-200' },
  // §31.E hệ thống tự xác minh + điều xe (hoặc bỏ qua, chuyển Operator).
  autoDispatch: { icon: Bot, badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
};

// Nhãn dịch theo admin.monitoring.audit.* (incidentAction, systemAction, entityType, settingsKey, actorRole, field).
const ACTION_GROUP: Record<AuditAction, AuditGroup> = {
  Created: 'incident',
  AiAnalyzed: 'incident',
  Verified: 'incident',
  SeverityOverridden: 'incident',
  StatusChanged: 'incident',
  Cancelled: 'incident',
  Completed: 'incident',
  Closed: 'incident',
  Dispatched: 'dispatch',
  ReDispatched: 'dispatch',
  AssignmentAccepted: 'dispatch',
  AssignmentRejected: 'dispatch',
  Escalated: 'escalation',
  DeEscalated: 'escalation',
  PhoneRevealed: 'privacy',
  ReporterBlocked: 'privacy',
  TransferredStation: 'dispatch',
  OutOfServiceArea: 'escalation',
  CreatedByOperator: 'incident',
  SeverityChanged: 'incident',
  SupplementAdded: 'incident',
  FieldRequestCreated: 'field',
  FieldRequestAcknowledged: 'field',
  FieldRequestFulfilled: 'field',
  FieldRequestDeclined: 'field',
  FieldRequestCancelled: 'field',
  FieldRequestEscalated: 'escalation',
  ReportLinked: 'duplicate',
  ReportUnlinked: 'duplicate',
  DuplicateConfirmed: 'duplicate',
  LinkedReportsRestored: 'duplicate',
  AutoDispatched: 'autoDispatch',
  AutoDispatchSkipped: 'autoDispatch',
  StaleFlagged: 'escalation',
  FieldReportedByTeam: 'incident',
};

const has = <T extends object>(obj: T, key: string): key is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * Nhãn + icon + màu của một hành động; hành động lạ (backend thêm sau) hiện nguyên tên.
 * Truyền `newStateJson` để nhận ra thẩm định ùn tắc (backend ghi là StatusChanged).
 */
export function auditActionMeta(
  action: string,
  newStateJson?: string | null
): { label: string; icon: LucideIcon; badgeClass: string } {
  const jamDecision = trafficJamAuditDecision(action, newStateJson);
  if (jamDecision) {
    return {
      label: i18n.t(`admin.monitoring.audit.trafficJamAction.${jamDecision}`),
      icon: TrafficCone,
      badgeClass:
        jamDecision === 'Confirmed'
          ? 'bg-red-50 text-red-700 border-red-200'
          : 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  const known = has(ACTION_GROUP, action);
  const group = GROUP_META[known ? ACTION_GROUP[action] : 'incident'];
  return { label: known ? i18n.t(`admin.monitoring.audit.incidentAction.${action}`) : action, ...group };
}

// ---------------------------------------------------------------------------
// Nhật ký quản trị (GET /api/audit-trail/system)
// ---------------------------------------------------------------------------

const SYSTEM_ACTION_META: Record<SystemAuditAction, { icon: LucideIcon; badgeClass: string }> = {
  Created: { icon: Plus, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  Updated: { icon: Pencil, badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  Deleted: { icon: Trash2, badgeClass: 'bg-red-50 text-red-700 border-red-200' },
  StatusChanged: { icon: ClipboardList, badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' },
  Locked: { icon: Lock, badgeClass: 'bg-red-50 text-red-700 border-red-200' },
  Unlocked: { icon: LockOpen, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  StationAssigned: { icon: Building2, badgeClass: 'bg-violet-50 text-violet-700 border-violet-200' },
  SettingsUpdated: { icon: Settings, badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  Unblocked: { icon: LockOpen, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  BlockExtended: { icon: Ban, badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  Exported: { icon: FileDown, badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' },
  TrafficTaskAssigned: { icon: Truck, badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  TrafficTaskUnassigned: { icon: Undo2, badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' },
  TrafficResolved: { icon: CircleCheck, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  TrafficEscalated: { icon: TriangleAlert, badgeClass: 'bg-red-50 text-red-700 border-red-200' },
};

/** Nhãn + icon + màu của một hành động quản trị; hành động lạ (backend thêm sau) hiện nguyên tên. */
export function systemActionMeta(action: string): { label: string; icon: LucideIcon; badgeClass: string } {
  if (has(SYSTEM_ACTION_META, action)) {
    return { label: i18n.t(`admin.monitoring.audit.systemAction.${action}`), ...SYSTEM_ACTION_META[action] };
  }
  return { label: action, icon: ClipboardList, badgeClass: 'bg-slate-50 text-slate-700 border-slate-200' };
}

const ENTITY_TYPE_ICON: Record<SystemAuditEntityType, LucideIcon> = {
  Station: Building2,
  RescueUnit: Truck,
  User: UserCog,
  StationTeam: Users,
  Settings: Settings,
  EscalationRule: ShieldAlert,
  BlockedNumber: Ban,
  Report: FileDown,
  TrafficHotspot: TrafficCone,
  Equipment: Package,
  RescueUnitType: Tags,
  IncidentType: ListTree,
};

export function entityTypeMeta(type: string): { label: string; icon: LucideIcon } {
  return has(ENTITY_TYPE_ICON, type)
    ? { label: i18n.t(`admin.monitoring.audit.entityType.${type}`), icon: ENTITY_TYPE_ICON[type] }
    : { label: type, icon: ClipboardList };
}

/** Tên đối tượng dễ đọc (cấu hình thì đổi khóa "dispatch" → "Tham số điều phối"). */
export const entityDisplayName = (type: string, name: string | null) =>
  type === 'Settings' && name && has(adminMonitoringVi.audit.settingsKey, name)
    ? i18n.t(`admin.monitoring.audit.settingsKey.${name}`)
    : (name ?? '—');

export const actorRoleLabel = (role: string | null) =>
  !role ? '—' : has(adminMonitoringVi.audit.actorRole, role) ? i18n.t(`admin.monitoring.audit.actorRole.${role}`) : role;

/**
 * Tên người thao tác. Tác vụ nền không có tài khoản → backend ghi tên = mã vai trò (VD "AI_AutoDispatch") → đổi sang nhãn dễ đọc.
 */
export const actorNameLabel = (name: string | null, role: string | null) =>
  !name
    ? '—'
    : name === role && has(adminMonitoringVi.audit.actorName, name)
      ? i18n.t(`admin.monitoring.audit.actorName.${name}`)
      : name;

const pad = (n: number) => String(n).padStart(2, '0');

/** dd/MM/yyyy HH:mm:ss theo giờ địa phương. */
export function formatAuditTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export interface StateChange {
  field: string;
  from: string | null;
  to: string | null;
}

/**
 * §42: phiếu 3 AI trong nhật ký "AI tự điều phối" → "ResNet-50: Cháy nổ · Cấp 3 · 97%, được tính". Backend ghi nhật ký
 * bằng JSON mặc định nên khóa viết hoa đầu (Model, IsAvailable…), khác API (model, isAvailable…). null = không phải phiếu.
 */
function formatVote(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const vote: Record<string, unknown> = Object.fromEntries(Object.entries(value).map(([k, v]) => [k.charAt(0).toLowerCase() + k.slice(1), v]));
  if (typeof vote.model !== 'string' || typeof vote.isAvailable !== 'boolean') return null;
  const parts: string[] = [];
  if (!vote.isAvailable) parts.push(i18n.t('admin.monitoring.audit.vote.unavailable'));
  else {
    if (vote.incidentType === 'fire' || vote.incidentType === 'accident') parts.push(i18n.t(`enums.category.${vote.incidentType}`));
    else parts.push(i18n.t('admin.monitoring.audit.vote.none'));
    const level = vote.severity;
    if (level === 1 || level === 2 || level === 3) parts.push(i18n.t(`enums.severityShort.level${level}`));
    if (typeof vote.confidence === 'number') parts.push(`${aiVotePercent(vote.confidence)}%`);
  }
  const counted = vote.inMajority ? `, ${i18n.t('admin.monitoring.audit.vote.counted')}` : '';
  return `${aiVoteModelName(vote.model)}: ${parts.join(' · ')}${counted}`;
}

/** Chuyển đối tượng lượt điều xe trong mảng JSON (VD rút lệnh quá hạn) → "51C-885.44 · điều lúc 12/12/2026 07:30:39". */
function formatAssignmentItem(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const obj: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k.charAt(0).toLowerCase() + k.slice(1), v]),
  );
  const plate = typeof obj.plate === 'string' ? obj.plate : typeof obj.plateNumber === 'string' ? obj.plateNumber : null;
  if (!plate) return null;
  const parts = [plate];
  if (typeof obj.dispatchedAt === 'string' && ISO_DATE_PATTERN.test(obj.dispatchedAt)) {
    parts.push(i18n.t('admin.monitoring.audit.assignmentDispatchedAt', { time: formatAuditTime(obj.dispatchedAt) }));
  }
  if (typeof obj.status === 'string' && has(adminMonitoringVi.incident.status, obj.status)) {
    parts.push(i18n.t(`admin.monitoring.incident.status.${obj.status}`));
  }
  return parts.join(' · ');
}

/** Chuyển đối tượng thành viên tổ trong nhật ký quản trị → "Tổ trưởng" / "Nguyễn Văn A · Thành viên". */
function formatCrewMemberItem(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const obj: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k.charAt(0).toLowerCase() + k.slice(1), v]),
  );
  if (typeof obj.crewRole !== 'string') return null;
  const roleLabel = has(adminMonitoringVi.audit.crewRoleValue, obj.crewRole)
    ? i18n.t(`admin.monitoring.audit.crewRoleValue.${obj.crewRole}`)
    : obj.crewRole;
  const name = typeof obj.fullName === 'string' && obj.fullName.trim() ? obj.fullName.trim() : null;
  return name ? `${name} · ${roleLabel}` : roleLabel;
}

function formatArray(items: unknown[]): string {
  const votes = items.map(formatVote);
  if (votes.length > 0 && votes.every((v) => v !== null)) return votes.join('\n');
  const assignments = items.map(formatAssignmentItem);
  if (assignments.length > 0 && assignments.every((v) => v !== null)) return assignments.join('\n');
  const members = items.map(formatCrewMemberItem);
  if (members.length > 0 && members.every((v) => v !== null)) return members.join('\n');
  return items.map((v) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v))).join(', ') || '—';
}

const formatValue = (value: unknown): string =>
  value === null || value === undefined
    ? '—'
    : typeof value === 'boolean'
      ? value
        ? i18n.t('admin.monitoring.audit.yes')
        : i18n.t('admin.monitoring.audit.no')
      : Array.isArray(value)
        ? formatArray(value)
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);

/** Object lồng → khóa dạng "weights.distance" để so sánh từng trường (mảng giữ nguyên). */
function flatten(obj: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  return Object.entries(obj).reduce<Record<string, unknown>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(acc, flatten(value as Record<string, unknown>, path));
    else acc[path] = value;
    return acc;
  }, {});
}

function parseState(json: string | null): Record<string, unknown> {
  if (!json) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? flatten(parsed as Record<string, unknown>)
      : { value: parsed };
  } catch {
    return { value: json };
  }
}

/**
 * Ghép oldStateJson / newStateJson thành danh sách "trường: cũ → mới". Trường chỉ có ở một phía thì phía kia là null
 * (VD "Hiện số" chỉ ghi trạng thái mới).
 */
export function stateChanges(oldJson: string | null, newJson: string | null): StateChange[] {
  const before = parseState(oldJson);
  const after = parseState(newJson);
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return fields
    .map((field) => ({
      field,
      from: field in before ? formatValue(before[field]) : null,
      to: field in after ? formatValue(after[field]) : null,
    }))
    .filter((c) => c.from !== c.to);
}

// Nhãn cho các trường hay gặp trong ảnh chụp trước/sau; chuẩn hóa chữ thường đầu (VD DispatchTimeMs → dispatchTimeMs).
export const fieldLabel = (field: string) => {
  const normalized = field.replace('.', '_');
  const camel = normalized.charAt(0).toLowerCase() + normalized.slice(1);
  if (has(adminMonitoringVi.audit.field, normalized)) return i18n.t(`admin.monitoring.audit.field.${normalized}`);
  if (has(adminMonitoringVi.audit.field, camel)) return i18n.t(`admin.monitoring.audit.field.${camel}`);
  return field;
};

/** Các trường chỉ chứa mã GUID kỹ thuật nội bộ — ẩn gọn mặc định để drawer dễ đọc. */
export const TECHNICAL_ID_FIELD_SET = new Set([
  'teamIds',
  'unitIds',
  'assignmentId',
  'requestId',
  'completionReportId',
  'completedAssignmentIds',
  'completedIds',
  'supplementId',
  'blockId',
  'stationTeamId',
  'teamId',
  'unitId',
  'stationId',
  'rescueUnitId',
  'rescueUnitIds',
  'headOperatorId',
]);

export type RelatedIncidentKind = 'parent' | 'child' | 'suspected';

export interface RelatedIncidentRef {
  incidentId: string;
  field: string;
  kind: RelatedIncidentKind;
  distanceMeters: number | null;
}

const RELATED_INCIDENT_FIELDS: readonly { field: string; kind: RelatedIncidentKind }[] = [
  { field: 'linkedToIncidentId', kind: 'parent' },
  { field: 'parentIncidentId', kind: 'parent' },
  { field: 'suspectedDuplicateOfIncidentId', kind: 'suspected' },
  { field: 'linkedReportId', kind: 'child' },
  { field: 'unlinkedReportId', kind: 'child' },
  { field: 'sourceIncidentId', kind: 'child' },
];

export const RELATED_INCIDENT_FIELD_SET = new Set(RELATED_INCIDENT_FIELDS.map((f) => f.field));

/** Trích ID sự cố liên kết (gốc / trùng / tách) và khoảng cách gom (m) từ ảnh chụp nhật ký. */
export function extractRelatedIncidentRef(oldJson: string | null, newJson: string | null): RelatedIncidentRef | null {
  const merged = { ...parseState(oldJson), ...parseState(newJson) };
  for (const { field, kind } of RELATED_INCIDENT_FIELDS) {
    const raw = merged[field];
    if (typeof raw === 'string' && GUID_PATTERN.test(raw.trim())) {
      const distRaw = merged.linkDistanceMeters ?? merged.distanceMeters;
      const distanceMeters = typeof distRaw === 'number' && Number.isFinite(distRaw) ? distRaw : null;
      return { incidentId: raw.trim(), field, kind, distanceMeters };
    }
  }
  return null;
}

const KNOWN_EVENT_TYPES = new Set(['FireExplosion', 'TrafficAccident', 'Other', 'None']);
const KNOWN_SEVERITIES = new Set(['Level1', 'Level2', 'Level3', 'Unclassified']);
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

const formatDurationMs = (ms: number): string => {
  if (!Number.isFinite(ms) || ms < 0) return String(ms);
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1).replace(/\.0$/, '')} s`;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  return secs > 0
    ? `${i18n.t('common.duration.minutes', { m: mins })} ${secs} s`
    : i18n.t('common.duration.minutes', { m: mins });
};

/** Đổi giá trị enum / đơn vị kỹ thuật trong nhật ký sự cố sang ngôn ngữ dễ đọc cho quản trị viên. */
export function formatAuditFieldValue(field: string, value: string | null): string | null {
  if (value === null || value === '—') return value;
  const f = field.charAt(0).toLowerCase() + field.slice(1);

  if (f === 'status' && has(adminMonitoringVi.incident.status, value)) {
    return i18n.t(`admin.monitoring.incident.status.${value}`);
  }
  if (
    (f === 'eventType' || f === 'reportedEventType' || f === 'aiEventType' || f === 'incidentTypeCode' || f === 'reportedIncidentTypeCode') &&
    KNOWN_EVENT_TYPES.has(value)
  ) {
    return eventTypeLabel(value);
  }
  if ((f === 'severity' || f === 'aiSeverity') && KNOWN_SEVERITIES.has(value)) {
    return severityMeta(value as 'Level1' | 'Level2' | 'Level3' | 'Unclassified').label;
  }
  if (f === 'cancellationReason') {
    return cancellationLabel(value as never) ?? value;
  }
  if (f === 'source') {
    return sourceLabel(value);
  }
  if (f === 'algorithm' && has(adminMonitoringVi.audit.algorithm, value)) {
    return i18n.t(`admin.monitoring.audit.algorithm.${value}`);
  }
  if (f === 'mode' && has(adminMonitoringVi.audit.autoDispatchMode, value)) {
    return i18n.t(`admin.monitoring.audit.autoDispatchMode.${value}`);
  }
  if (f === 'type' && has(adminMonitoringVi.audit.fieldRequestType, value)) {
    return i18n.t(`admin.monitoring.audit.fieldRequestType.${value}`);
  }
  if (f === 'reason' && has(adminMonitoringVi.audit.rejectionReason, value)) {
    return i18n.t(`admin.monitoring.audit.rejectionReason.${value}`);
  }
  if (f === 'duration' && has(adminMonitoringVi.audit.blockDuration, value)) {
    return i18n.t(`admin.monitoring.audit.blockDuration.${value}`);
  }
  if (f === 'requestedUnitType' || f === 'unitType') {
    return unitTypeLabel(value);
  }
  if (f === 'autoDispatchMode' && has(adminMonitoringVi.audit.autoDispatchMode, value)) {
    return i18n.t(`admin.monitoring.audit.autoDispatchMode.${value}`);
  }
  if (f === 'status' && i18n.exists(`enums.unitStatus.${value}`)) {
    return i18n.t(`enums.unitStatus.${value}`, { defaultValue: value });
  }
  if (f === 'role' && has(adminMonitoringVi.audit.actorRole, value)) {
    return i18n.t(`admin.monitoring.audit.actorRole.${value}`);
  }
  if (f === 'trafficJamStatus' && (value === 'Confirmed' || value === 'Dismissed')) {
    return i18n.t(`admin.monitoring.audit.trafficJamAction.${value}`);
  }
  if ((f === 'linkDistanceMeters' || f === 'distanceMeters') && !Number.isNaN(Number(value))) {
    return `${Number(value).toFixed(1).replace(/\.0$/, '')} m`;
  }
  if (f === 'distanceOutsideAreaKm' && !Number.isNaN(Number(value))) {
    return `${Number(value).toFixed(1).replace(/\.0$/, '')} km`;
  }
  if ((f === 'confidence' || f === 'threshold') && !Number.isNaN(Number(value))) {
    const num = Number(value);
    return `${num <= 1 ? Math.round(num * 100) : Math.round(num)}%`;
  }
  if (f.endsWith('Ms') && !Number.isNaN(Number(value))) {
    return formatDurationMs(Number(value));
  }
  if ((f.endsWith('At') || f === 'expiresAt') && ISO_DATE_PATTERN.test(value)) {
    return formatAuditTime(value);
  }
  return value;
}

export interface StateComparisonRow {
  field: string;
  before: string | null;
  after: string | null;
  changed: boolean;
}

/**
 * So sánh oldValueJson / newValueJson theo từng trường (object lồng đã làm phẳng). Phía không có ảnh chụp
 * (VD Tạo mới không có "trước", Xóa không có "sau") trả null.
 */
export function compareStates(oldJson: string | null, newJson: string | null): StateComparisonRow[] {
  const before = oldJson ? parseState(oldJson) : null;
  const after = newJson ? parseState(newJson) : null;
  const fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return fields.map((field) => {
    const b = before ? formatValue(before[field]) : null;
    const a = after ? formatValue(after[field]) : null;
    return { field, before: b, after: a, changed: !!before && !!after && b !== a };
  });
}
