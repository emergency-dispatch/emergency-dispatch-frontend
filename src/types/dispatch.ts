import i18n from '../i18n';

export type BackendDispatchStatus =
  | 'Dispatched'
  | 'Accepted'
  | 'EnRoute'
  | 'OnScene'
  | 'Completed'
  | 'Cancelled'
  | 'Rejected';

export type RejectionReason =
  | 'VehicleBreakdown'
  | 'AlreadyOnMission'
  | 'TooFar'
  | 'MedicalLeave'
  | 'NoResponse'
  | 'Other';

export interface AssignmentRoutePointDto {
  latitude: number;
  longitude: number;
}

export interface AssignmentRouteStepDto {
  type: string;
  modifier?: string | null;
  roadName: string;
  distanceMeters: number;
  durationSeconds: number;
  latitude: number;
  longitude: number;
}

export interface AssignmentRouteDto {
  assignmentId: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  points: AssignmentRoutePointDto[];
  steps: AssignmentRouteStepDto[];
  distanceKm: number;
  durationMinutes: number;
  isApproximate: boolean;
  reroutedAroundTrafficJam: boolean;
  trafficJamsOnRoute: number;
}

export interface TrafficAvoidPointDto {
  incidentId: string;
  latitude: number;
  longitude: number;
  locationAddress: string;
  confirmedAt: string;
}

export interface RescueUnitInAssignment {
  id: string;
  plateNumber: string;
  unitType: string;
  unitTypeName?: string;
  status: string;
  statusName?: string;
  currentLat: number;
  currentLng: number;
  stationId: string;
  stationName: string;
}

export interface DispatchAssignmentResponseDto {
  id: string;
  incidentId: string;
  /** §38: mã sự cố hiển thị SC-yyMMdd-NNNN. */
  incidentCode?: string;
  incidentTitle: string;
  incidentAddress: string;
  incidentLat: number;
  incidentLng: number;
  incidentSeverity: string;
  rescueUnitId: string;
  rescueUnit?: RescueUnitInAssignment;
  /** §41: xe đã bị xóa (mềm) sau nhiệm vụ này — `rescueUnit` vẫn có biển số để xem lại lịch sử. */
  rescueUnitDeleted?: boolean;
  /** §34: tổ được giao (chốt lúc phát lệnh); null = lượt cũ của xe chưa gán tổ. */
  stationTeamId?: string | null;
  stationTeamName?: string | null;
  /** §40–41: tổ đã giải thể (xóa mềm) sau nhiệm vụ này — tên có thể đã được tổ mới dùng lại. */
  stationTeamDeleted?: boolean;
  dispatchedAt: string;
  acceptedAt?: string | null;
  arrivedAt?: string | null;
  completedAt?: string | null;
  enRouteAt?: string | null;
  status: BackendDispatchStatus;
  notes?: string | null;
  distanceKm?: number | null;
  estimatedArrivalMinutes?: number | null;
  assignedByUserId?: string | null;
  dispatchAlgorithm?: string | null;
  responsibleStationId?: string | null;
  /** §64: lượt phân công do tổ tự nhận tại hiện trường (POST /api/dispatch/field-report). */
  isSelfDispatched?: boolean;
  rejectionReason?: RejectionReason | null;
  rejectionNotes?: string | null;
  rejectedAt?: string | null;
  responseDurationMinutes?: number | null;
  onSceneDurationMinutes?: number | null;
  completionReport?: CompletionReportDto | null;
}

export interface CompletionReportDto {
  /** §26.2: các xe cùng tổ trả cùng một báo cáo (cùng `id`). */
  id: string;
  stationTeamId?: string | null;
  stationTeamName?: string | null;
  /** §41: tổ nộp báo cáo đã giải thể. */
  stationTeamDeleted?: boolean;
  actionsSummary: string;
  victimsAssistedCount: number;
  equipmentUsed: string[];
  evidenceMediaUrls: string[];
  handoverEntity?: string | null;
  handoverContactName?: string | null;
  handoverContactPhone?: string | null;
  handoverNotes?: string | null;
  signatureUrl?: string | null;
  signerName?: string | null;
  signedAt?: string | null;
  submittedByUserId?: string | null;
  submittedAt: string;
}

export interface UpdateAssignmentStatusDto {
  status: 'Accepted' | 'EnRoute' | 'OnScene' | 'Cancelled';
  notes?: string;
}

export interface RejectAssignmentDto {
  reason: RejectionReason;
  notes?: string;
}

export interface ResolveDispatchDto {
  resolutionSummary: string; // Min 10 characters (Required)
  evidenceMediaUrls: string[]; // Min 1 item (Required by backend MSG42)
  victimsAssistedCount: number; // Required >= 0
  equipmentUsed?: string[];
  handoverEntity?: string;
  handoverContactName?: string;
  handoverContactPhone?: string;
  handoverNotes?: string;
  signatureUrl: string; // Required by backend (FR-RS-03, BR-25)
}

export type BackendDispatchAlgorithm = 'NearestAvailable' | 'LoadAware';

export interface AssignDispatchDto {
  incidentId: string;
  rescueUnitId?: string;
  rescueUnitIds?: string[];
  algorithm?: BackendDispatchAlgorithm;
  allowExtraUnits?: boolean;
  notes?: string;
  /**
   * §21.2: giao xe đáp ứng yêu cầu chi viện (Backup) của đội hiện trường — được vượt giới hạn Cấp 1–2
   * và yêu cầu tự chuyển Fulfilled. Cấp 3 vẫn tối đa 5 xe.
   */
  fieldRequestId?: string;
  /**
   * §34: giao theo tổ — mỗi phần tử là một tổ + chức năng (mã loại xe) tổ đảm nhận; backend tự chọn xe sẵn sàng
   * gần nhất đúng loại của tổ. Mỗi tổ chỉ một chức năng trong một sự cố (chọn trùng tổ → 400, tổ bận → 409).
   */
  teams?: TeamAssignmentDto[];
}

export interface TeamAssignmentDto {
  teamId: string;
  /** Bỏ trống → backend lấy loại xe đầu tiên của tổ khớp kế hoạch điều xe. */
  unitType?: string;
}

export interface RecommendedUnitResponseDto {
  /** §34: mỗi dòng = một tổ với xe gần nhất của tổ cho một chức năng; tổ nhiều chức năng có nhiều dòng. */
  stationTeamId: string;
  stationTeamName: string;
  /** Số nhân viên cứu hộ đang hoạt động của tổ (≥ 1). */
  teamStaffCount: number;
  rescueUnitId: string;
  plateNumber: string;
  unitType: string;
  status: string;
  stationId: string;
  stationName: string;
  currentLat: number;
  currentLng: number;
  distanceKm: number;
  estimatedEtaMinutes: number;
  activeTasksCount: number;
  stationLoad: number;
  stationActiveMissions: number;
  cost: number;
  score: number;
  searchRadiusKm: number;
  radiusExpanded: boolean;
  algorithmUsed: BackendDispatchAlgorithm;
  recommendationReason: string;
  /** Quãng đường / thời gian theo đường bộ (OSRM); null nếu máy chủ chỉ đường lỗi. */
  roadDistanceKm?: number | null;
  roadDurationMinutes?: number | null;
  /** Máy chủ chỉ đường lỗi → quãng đường / ETA là ước lượng. */
  isApproximate?: boolean;
  /** Xe của trạm khác (điều hỗ trợ). */
  isSupportUnit?: boolean;
}

export interface TeamMemberSummaryDto {
  id: string;
  fullName: string;
  email: string;
  phoneNumber?: string;
  avatarUrl?: string;
  role: string;
  status: string;
  teamName?: string;
}

export interface StationVehicleSummaryDto {
  id: string;
  plateNumber: string;
  unitType: string;
  status: string;
  currentLat: number;
  currentLng: number;
}

export interface StationOperatorDto {
  id: string;
  fullName: string;
  phoneNumber?: string;
  email?: string;
  avatarUrl?: string;
}

export interface StaffTeamResponseDto {
  stationId?: string | null;
  stationName?: string | null;
  stationAddress?: string | null;
  stationPhoneNumber?: string | null;
  stationOperator?: StationOperatorDto | null;
  myTeamName?: string | null;
  myTeamId?: string | null;
  myCrewRole?: string | null;
  myTeamRescueUnitIds?: string[];
  myTeamRescueUnitPlates?: string[];
  myTeamRescueUnitId?: string | null;
  myTeamRescueUnitPlate?: string | null;
  myTeamMembers?: TeamMemberSummaryDto[];
  teamMembers: TeamMemberSummaryDto[];
  stationVehicles: StationVehicleSummaryDto[];
}

/**
 * §40–41: tên tổ / biển số của lượt điều xe kèm ghi chú khi tổ đã giải thể / xe đã xóa (tên tổ có thể đã được tổ mới
 * dùng lại nên phải ghi rõ). Dùng cho mọi nơi hiện lượt điều xe cũ (Chi tiết ca, Hồ sơ ca, Nghiệm thu).
 */
export const teamNameLabel = (name: string, deleted: boolean | undefined) =>
  deleted ? i18n.t('incidents.assignmentLabel.teamDisbanded', { name }) : name;

export const assignmentPlateLabel = (a: Pick<DispatchAssignmentResponseDto, 'rescueUnit' | 'rescueUnitDeleted'>) => {
  const plate = a.rescueUnit?.plateNumber ?? '—';
  return a.rescueUnitDeleted ? i18n.t('incidents.assignmentLabel.unitDeleted', { plate }) : plate;
};

/**
 * §64: DTO gửi lên khi tổ cứu hộ phát hiện sự cố ngoài hiện trường (POST /api/dispatch/field-report).
 */
export interface FieldIncidentReportDto {
  title?: string;
  description?: string;
  latitude: number;
  longitude: number;
  locationAddress: string;
  eventType?: 'FireExplosion' | 'TrafficAccident' | 'Other';
  incidentTypeCode?: string | null;
  severity: 'Level1' | 'Level2' | 'Level3';
  rescueUnitId?: string | null;
  mediaUrls?: string[];
}

/**
 * Kết quả trả về từ POST /api/dispatch/field-report
 */
export interface FieldIncidentReportResultDto {
  incidentId: string;
  incidentCode: string;
  assignment: DispatchAssignmentResponseDto;
}

