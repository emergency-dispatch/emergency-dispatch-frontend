// Mirror EmergencyDispatch.Application.DTOs.Incident.AuditTrailEntryDto (enum trả về dạng chuỗi).
// Hai loại nhật ký chỉ đọc: thao tác trên sự cố (GET /api/audit-trail) và thao tác quản trị — trạm, xe, tài khoản,
// tổ, cấu hình… (GET /api/audit-trail/system, kiểu SystemAuditLogDto bên dưới).

export type AuditAction =
  | 'Created'
  | 'AiAnalyzed'
  | 'Verified'
  | 'SeverityOverridden'
  | 'Dispatched'
  | 'AssignmentAccepted'
  | 'AssignmentRejected'
  | 'StatusChanged'
  | 'Escalated'
  | 'DeEscalated'
  | 'Cancelled'
  | 'Completed'
  | 'Closed'
  | 'ReDispatched'
  | 'PhoneRevealed'
  | 'ReporterBlocked'
  | 'TransferredStation'
  | 'OutOfServiceArea'
  | 'CreatedByOperator'
  // 19–30: đổi mức sau xác minh, yêu cầu từ hiện trường (§21.2), gom báo cáo trùng (BR-07), bổ sung của người báo.
  | 'SeverityChanged'
  | 'FieldRequestCreated'
  | 'FieldRequestAcknowledged'
  | 'FieldRequestFulfilled'
  | 'FieldRequestDeclined'
  | 'FieldRequestCancelled'
  | 'FieldRequestEscalated'
  | 'ReportLinked'
  | 'ReportUnlinked'
  | 'DuplicateConfirmed'
  | 'SupplementAdded'
  | 'LinkedReportsRestored'
  // 31–32: AI tự điều phối (FE_MOBILE_HANDOFF §31.E).
  | 'AutoDispatched'
  | 'AutoDispatchSkipped'
  // 33: §59 chưa xác minh quá hạn → hệ thống đánh dấu cần rà soát.
  | 'StaleFlagged'
  // 34: §64 tổ cứu hộ tự phát hiện sự cố ngoài hiện trường và tự nhận xử lý.
  | 'FieldReportedByTeam';

// Thứ tự trong ô lọc: gom theo vòng đời sự cố.
export const AUDIT_ACTIONS: AuditAction[] = [
  'Created',
  'CreatedByOperator',
  'FieldReportedByTeam',
  'SupplementAdded',
  'AiAnalyzed',
  'Verified',
  'SeverityOverridden',
  'SeverityChanged',
  'ReportLinked',
  'ReportUnlinked',
  'DuplicateConfirmed',
  'LinkedReportsRestored',
  'AutoDispatched',
  'AutoDispatchSkipped',
  'StaleFlagged',
  'Dispatched',
  'ReDispatched',
  'AssignmentAccepted',
  'AssignmentRejected',
  'StatusChanged',
  'Escalated',
  'DeEscalated',
  'Cancelled',
  'Completed',
  'Closed',
  'FieldRequestCreated',
  'FieldRequestAcknowledged',
  'FieldRequestFulfilled',
  'FieldRequestDeclined',
  'FieldRequestCancelled',
  'FieldRequestEscalated',
  'PhoneRevealed',
  'ReporterBlocked',
  'TransferredStation',
  'OutOfServiceArea',
];

export interface AuditTrailEntryDto {
  id: string;
  incidentId: string;
  /** §38: mã sự cố hiển thị SC-yyMMdd-NNNN. */
  incidentCode?: string | null;
  incidentTitle: string | null;
  actorId: string | null;
  /** Tên người thao tác; tác vụ nền thì là tên vai trò (VD "AI Worker"). */
  actorName: string | null;
  /** Chuỗi tự do: "Operator", "Admin", "RescueStaff", "Citizen", "AI_Worker", "AI_AutoDispatch", "System"… */
  actorRole: string | null;
  action: AuditAction;
  description: string | null;
  /** JSON trạng thái trước / sau thao tác (có thể null). */
  oldStateJson: string | null;
  newStateJson: string | null;
  timestamp: string;
}

/** SystemAuditAction của backend (BR-AD-06). */
export type SystemAuditAction =
  | 'Created'
  | 'Updated'
  | 'Deleted'
  | 'StatusChanged'
  | 'Locked'
  | 'Unlocked'
  | 'StationAssigned'
  | 'SettingsUpdated'
  | 'Unblocked'
  | 'BlockExtended'
  | 'Exported'
  // 11–14: điểm nghẽn giao thông (§20/§24).
  | 'TrafficTaskAssigned'
  | 'TrafficTaskUnassigned'
  | 'TrafficResolved'
  | 'TrafficEscalated';

export const SYSTEM_AUDIT_ACTIONS: SystemAuditAction[] = [
  'Created',
  'Updated',
  'Deleted',
  'StatusChanged',
  'Locked',
  'Unlocked',
  'StationAssigned',
  'SettingsUpdated',
  'Unblocked',
  'BlockExtended',
  'Exported',
  'TrafficTaskAssigned',
  'TrafficTaskUnassigned',
  'TrafficResolved',
  'TrafficEscalated',
];

/** AuditEntityTypes của backend. */
export type SystemAuditEntityType =
  | 'Station'
  | 'RescueUnit'
  | 'User'
  | 'StationTeam'
  | 'Settings'
  | 'EscalationRule'
  | 'BlockedNumber'
  | 'Report'
  | 'TrafficHotspot'
  | 'Equipment'
  // Danh mục loại xe / loại sự cố do Admin quản lý (§31.B).
  | 'RescueUnitType'
  | 'IncidentType';

export const SYSTEM_AUDIT_ENTITY_TYPES: SystemAuditEntityType[] = [
  'Station',
  'RescueUnit',
  'User',
  'StationTeam',
  'Settings',
  'EscalationRule',
  'BlockedNumber',
  'Report',
  'TrafficHotspot',
  'Equipment',
  'RescueUnitType',
  'IncidentType',
];

/** Mirror SystemAuditLogDto (GET /api/audit-trail/system). */
export interface SystemAuditLogDto {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: SystemAuditAction;
  entityType: SystemAuditEntityType;
  entityId: string | null;
  /** Tên đối tượng lúc ghi (VD biển số, tên trạm, email; cấu hình thì là khóa "dispatch" / "escalation"…). */
  entityName: string | null;
  description: string;
  /** JSON camelCase trạng thái trước / sau (có thể lồng object, enum dạng chuỗi); null nếu không có. */
  oldValueJson: string | null;
  newValueJson: string | null;
  ipAddress: string | null;
  timestamp: string;
}
