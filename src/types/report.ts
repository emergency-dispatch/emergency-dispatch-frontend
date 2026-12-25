import type { CompletionReportDto } from './dispatch';
import type {
  AutoDispatchState,
  BackendEventType,
  BackendIncidentStatus,
  BackendSeverityLevel,
  CancellationReasonCode,
  IncidentSource,
} from './incident';

// Mirror EmergencyDispatch.Application.DTOs.Report (enum trả về dạng chuỗi). Chỉ Admin dùng (Operator gọi bị 403).

/** Nhóm trạng thái lọc báo cáo sự cố. */
export type ClosedIncidentFilter = 'All' | 'Completed' | 'Cancelled' | 'Duplicate' | 'Active' | 'AllIncidents';

export type ReportFormat = 'Csv' | 'Pdf';

/** Bộ lọc chung của /reports/incidents, /summary và /export. */
export interface IncidentReportFilter {
  /** "yyyy-MM-dd" theo giờ địa phương, lọc theo thời điểm báo cáo, tính trọn ngày. */
  fromDate?: string;
  toDate?: string;
  /** Trạm phụ trách hoặc có xe tham gia xử lý. */
  stationId?: string;
  /** Lọc theo 1 xe cứu hộ cụ thể đã xử lý / chi viện. */
  rescueUnitId?: string;
  status?: ClosedIncidentFilter;
  severity?: BackendSeverityLevel;
  eventType?: BackendEventType;
  cancellationReason?: CancellationReasonCode;
  source?: IncidentSource;
  hasBackup?: boolean;
  hasEscalation?: boolean;
  autoDispatched?: boolean;
  /** Tìm theo mã sự cố, tiêu đề, địa chỉ hoặc biển số xe. */
  search?: string;
}

export interface IncidentHistoryItemDto {
  id: string;
  /** §38: mã sự cố hiển thị SC-yyMMdd-NNNN. */
  code?: string;
  title: string;
  locationAddress: string;
  eventType?: BackendEventType;
  incidentTypeCode?: string | null;
  source?: IncidentSource;
  severity: BackendSeverityLevel;
  aiSeverityScore: number | null;
  status: BackendIncidentStatus;
  cancellationReason: CancellationReasonCode | null;
  autoDispatchState?: AutoDispatchState;
  resolutionSummary: string | null;
  responsibleStationName?: string | null;
  isDuplicate?: boolean;
  duplicateOfCode?: string | null;
  linkedReportCount?: number;
  isOutOfServiceArea?: boolean;
  backupRequestCount?: number;
  backupFulfilledCount?: number;
  escalationCount?: number;
  hasReinforcement?: boolean;
  assignmentsCount?: number;
  rejectedAssignmentsCount?: number;
  reportedAt: string;
  verifiedAt: string | null;
  firstDispatchedAt: string | null;
  firstArrivedAt: string | null;
  closedAt: string | null;
  /** Từ lúc báo đến khi xe đầu tiên tới hiện trường (phút). */
  responseMinutes: number | null;
  /** Từ lúc báo đến khi đóng sự cố (phút). */
  resolutionMinutes: number | null;
  verifiedByName: string | null;
  closedByName: string | null;
  stations: string[];
  /** Biển số các xe tham gia. */
  units: string[];
  /** Ảnh đại diện hiện trường (nếu sự cố có ảnh đính kèm). */
  thumbnailUrl?: string | null;
}

export interface StationReportStatDto {
  stationId: string;
  stationName: string;
  responsibleIncidents: number;
  completedIncidents: number;
  primaryDispatches: number;
  reinforcementDispatches: number;
  rejectedDispatches: number;
  avgResponseMinutes: number | null;
}

export interface UnitReportStatDto {
  rescueUnitId: string;
  plateNumber: string;
  unitType: string;
  stationId: string | null;
  stationName: string;
  totalHandled: number;
  primaryHandled: number;
  reinforcementHandled: number;
  completedCount: number;
  rejectedCount: number;
  avgResponseMinutes: number | null;
  totalDistanceKm: number;
}

export interface IncidentReportSummaryDto {
  total: number;
  completed: number;
  cancelled: number;
  active?: number;
  duplicate?: number;
  linkedPendingConfirm?: number;
  duplicateConfirmed?: number;
  cancelledNonDuplicate?: number;
  completionRatePct?: number | null;
  /** Khóa là tên mức độ backend ("Unclassified", "Level1"…). */
  bySeverity: Record<string, number>;
  byEventType?: Record<string, number>;
  byCancellationReason?: Record<string, number>;
  bySource?: Record<string, number>;
  autoDispatchedCount?: number;
  aiOverriddenCount?: number;
  escalatedIncidentCount?: number;
  totalEscalations?: number;
  backupRequestedIncidents?: number;
  totalBackupRequests?: number;
  backupFulfilledCount?: number;
  outOfServiceAreaCount?: number;
  totalDispatches?: number;
  primaryDispatches?: number;
  reinforcementDispatches?: number;
  totalRejectedDispatches?: number;
  avgVerifyMinutes?: number | null;
  avgDispatchMinutes?: number | null;
  avgResponseMinutes: number | null;
  avgResolutionMinutes: number | null;
  byStation?: StationReportStatDto[];
  byUnit?: UnitReportStatDto[];
}

/** §36: bộ lọc GET /api/dispatch/completion-reports (Admin xem toàn bộ, lọc trạm tùy chọn). */
export interface CompletionReportFilter {
  /** "yyyy-MM-dd" theo giờ địa phương, lọc theo thời điểm nộp báo cáo, tính trọn ngày. */
  fromDate?: string;
  toDate?: string;
  stationId?: string;
  teamId?: string;
  incidentId?: string;
  /** Nội dung xử lý, tiêu đề, địa chỉ hoặc mã sự cố. */
  search?: string;
}

/** §36: một xe / lượt điều phối được báo cáo hoàn tất. */
export interface CompletionReportUnitDto {
  assignmentId: string;
  rescueUnitId: string;
  plateNumber: string;
  unitType: string;
  dispatchedAt: string;
  arrivedAt: string | null;
  completedAt: string | null;
}

/** §36: CompletionReportDto + sự cố + trạm + người nộp + các xe được hoàn tất. */
export interface CompletionReportHistoryItemDto extends CompletionReportDto {
  incidentId: string;
  incidentCode: string;
  incidentTitle: string;
  incidentAddress: string;
  incidentStatus: BackendIncidentStatus | null;
  incidentSeverity: BackendSeverityLevel | null;
  incidentClosedAt: string | null;
  stationId: string | null;
  stationName: string | null;
  submittedByName: string | null;
  units: CompletionReportUnitDto[];
}
