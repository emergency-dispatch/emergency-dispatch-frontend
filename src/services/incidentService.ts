import { apiClient, unwrapApi } from './apiClient';
import type { ApiResponse } from '../types/auth';
import type {
  AudioAttachmentInputDto,
  BackendIncidentStatus,
  BlockDuration,
  ChangeSeverityRequestDto,
  CreateIncidentDto,
  CreateOperatorIncidentDto,
  OperatorIncidentResultDto,
  IncidentAuditEntryDto,
  IncidentResponseDto,
  IncidentSupplementDto,
  LinkedReportDto,
  OperatorCancellationCode,
  PaginatedResultDto,
  UpdateTrafficJamStatusDto,
  VerifyIncidentRequestDto,
  MyReportDto,
} from '../types/incident';
import type { AudioPlaybackUrlDto } from './mediaService';

const BLOCK_DURATION_TO_BACKEND: Record<BlockDuration, string> = {
  '7d': 'SevenDays',
  '30d': 'ThirtyDays',
  '1y': 'OneYear',
  permanent: 'Permanent',
};

// Sự cố đã duyệt còn cần điều phối / theo dõi trên Live Map.
const DISPATCH_BOARD_STATUSES: BackendIncidentStatus[] = ['Verified', 'Dispatched', 'InProgress', 'Escalated'];
// Lọc nhiều trạng thái (`statuses=`) cho phép pageSize tối đa 200.
const DISPATCH_BOARD_PAGE_SIZE = 200;

export interface LockResultDto {
  incidentId: string;
  lockedByOperatorId: string;
  lockedByOperatorName: string;
  lockExpiresAt: string;
}

export interface RoutePoint {
  latitude: number;
  longitude: number;
}

export interface CitizenTrackingDto {
  incidentId: string;
  incidentCode?: string;
  incidentTitle: string;
  incidentAddress: string;
  incidentLat: number;
  incidentLng: number;
  incidentStatus: string;
  incidentSeverity: string;
  rescueUnitId?: string;
  plateNumber?: string;
  unitTypeName?: string;
  stationName?: string;
  stationPhoneNumber?: string;
  vehicleLat?: number;
  vehicleLng?: number;
  lastLocationUpdateAt?: string;
  routeTrajectory: RoutePoint[];
  distanceKm: number;
  estimatedArrivalMinutes: number;
  dispatchStatus: 'PendingDispatch' | 'Dispatched' | 'Accepted' | 'EnRoute' | 'OnScene' | 'Completed' | 'Cancelled';
  dispatchedAt?: string;
  acceptedAt?: string;
  arrivedAt?: string;
  completedAt?: string;
  /** Mọi xe đang được giao cho sự cố (Cấp 3 có thể nhiều xe); các trường đơn ở trên là xe đầu tiên. */
  units?: TrackedUnitDto[];
  /** Đánh dấu lộ trình là đường thẳng ước lượng (khi OSRM định tuyến đường bộ không khả dụng). */
  isApproximateRoute?: boolean;
}

export interface TrackedUnitDto {
  assignmentId: string;
  rescueUnitId: string;
  plateNumber?: string;
  unitTypeName?: string;
  stationName?: string;
  stationPhoneNumber?: string;
  vehicleLat: number;
  vehicleLng: number;
  routeTrajectory: RoutePoint[];
  distanceKm: number;
  estimatedArrivalMinutes: number;
  dispatchStatus: string;
  /** Máy chủ chỉ đường lỗi → tuyến chỉ là đoạn thẳng 2 điểm (vẽ nét đứt). */
  isApproximateRoute?: boolean;
}

export interface RevealPhoneDto {
  incidentId: string;
  phoneNumber: string | null;
}

export interface CitizenMapIncidentDto {
  id: string;
  latitude: number;
  longitude: number;
  area: string;
  message: string;
  eventType: string;
  severity: string;
  status: string;
  reportedAt: string;
  updatedAt?: string | null;
}

export interface CitizenIncidentAlertDto {
  id: string;
  area: string;
  message: string;
  createdAt: string;
}

export const incidentService = {
  /**
   * Phát tín hiệu cứu nạn khẩn cấp SOS / Gửi báo cáo sự cố hiện trường
   * Hỗ trợ cả công dân đã đăng nhập lẫn khách vãng lai
   */
  async createIncident(dto: CreateIncidentDto): Promise<ApiResponse<IncidentResponseDto>> {
    const response = await apiClient.post<ApiResponse<IncidentResponseDto>>('/Incidents', dto);
    return response.data;
  },

  /**
   * Operator tự tạo sự cố khi biết tin từ bên ngoài (điện thoại, bộ đàm, camera…) — POST /api/incidents/operator.
   * Sự cố được xác minh ngay, thuộc trạm của Operator.
   */
  async createByOperator(dto: CreateOperatorIncidentDto): Promise<ApiResponse<OperatorIncidentResultDto>> {
    const response = await apiClient.post<ApiResponse<OperatorIncidentResultDto>>('/Incidents/operator', dto);
    return response.data;
  },

  /**
   * Lấy danh sách sự cố có phân trang và bộ lọc (hỗ trợ Citizen xem lịch sử báo cáo)
   */
  async getIncidents(params?: {
    pageIndex?: number;
    pageSize?: number;
    status?: string;
    severity?: string;
    searchTerm?: string;
  }): Promise<ApiResponse<PaginatedResultDto<IncidentResponseDto>>> {
    const response = await apiClient.get<ApiResponse<PaginatedResultDto<IncidentResponseDto>>>('/Incidents', { params });
    return response.data;
  },

  /**
   * Lịch sử báo cáo sự cố của người dân (GET /api/Incidents/my-reports)
   * Phân quyền dành riêng cho Citizen, không bị 403 Forbidden như /api/Incidents
   */
  async getMyReports(params?: {
    status?: number;
    pageIndex?: number;
    pageSize?: number;
  }): Promise<ApiResponse<PaginatedResultDto<MyReportDto>>> {
    const response = await apiClient.get<ApiResponse<PaginatedResultDto<MyReportDto>>>('/Incidents/my-reports', { params });
    return response.data;
  },

  /**
   * Hàng đợi sự cố chờ Operator xác minh (Pending + AiProcessed), đã sắp xếp
   * ưu tiên sẵn ở backend (Unclassified/Severity giảm dần, cùng mức thì FIFO).
   */
  async getQueue(): Promise<ApiResponse<IncidentResponseDto[]> & { totalCount?: number }> {
    const response = await apiClient.get<ApiResponse<IncidentResponseDto[]>>('/Incidents/queue');
    // §66: backend chỉ trả tối đa 200 mục ưu tiên cao nhất; tổng số ca chờ thật nằm ở header X-Total-Count.
    const raw = response.headers?.['x-total-count'];
    const total = raw === undefined || raw === null || raw === '' ? NaN : Number(raw);
    return { ...response.data, totalCount: Number.isFinite(total) ? total : undefined };
  },

  /**
   * Human-in-the-loop: Operator xác minh sự cố, có thể giữ nguyên hoặc ghi đè severity AI đề xuất.
   */
  async verify(id: string, dto: VerifyIncidentRequestDto): Promise<ApiResponse<IncidentResponseDto>> {
    const response = await apiClient.put<ApiResponse<IncidentResponseDto>>(`/Incidents/${id}/verify`, dto);
    return response.data;
  },

  /**
   * Operator / Admin chốt cảnh báo ùn tắc AI gợi ý: Confirmed (có ùn tắc) hoặc Dismissed (đường thông).
   * Dùng khi đã xác minh xong; lúc duyệt thì gửi kèm confirmedTrafficJamStatus trong verify.
   */
  async updateTrafficJamStatus(id: string, dto: UpdateTrafficJamStatusDto): Promise<ApiResponse<IncidentResponseDto>> {
    const response = await apiClient.put<ApiResponse<IncidentResponseDto>>(`/Incidents/${id}/traffic-jam-status`, dto);
    return response.data;
  },

  /**
   * Hủy sự cố. Body: CancelIncidentDto { reason, reasonCode }. `reasonCode` chỉ Operator / Admin gửi;
   * Citizen tự hủy thì backend tự đặt CitizenCancelled.
   */
  async cancel(id: string, reason: string, reasonCode?: OperatorCancellationCode): Promise<ApiResponse<IncidentResponseDto>> {
    const response = await apiClient.put<ApiResponse<IncidentResponseDto>>(`/Incidents/${id}/cancel`, {
      reason,
      ...(reasonCode ? { reasonCode } : {}),
    });
    return response.data;
  },

  /** Chuyển sự cố sang trạm khác phụ trách (lý do ≥ 5 ký tự). Khóa mềm được nhả. */
  async transfer(id: string, stationId: string, reason: string): Promise<ApiResponse<IncidentResponseDto>> {
    const response = await apiClient.post<ApiResponse<IncidentResponseDto>>(`/Incidents/${id}/transfer`, {
      stationId,
      reason,
    });
    return response.data;
  },

  /**
   * GET /api/dispatch/tracking/incident/{incidentId}
   * Công dân theo dõi trực tiếp vị trí xe cứu hộ, lộ trình và thời gian dự kiến (ETA)
   */
  async getTracking(incidentId: string): Promise<ApiResponse<CitizenTrackingDto>> {
    const response = await apiClient.get<ApiResponse<CitizenTrackingDto>>(`/dispatch/tracking/incident/${incidentId}`);
    return response.data;
  },

  async getById(id: string): Promise<ApiResponse<IncidentResponseDto>> {
    const response = await apiClient.get<ApiResponse<IncidentResponseDto>>(`/Incidents/${id}`);
    return response.data;
  },

  /**
   * Sự cố đã duyệt còn đang điều phối (Verified/Dispatched/InProgress/Escalated) của trạm mình —
   * một request lọc nhiều trạng thái (`statuses=`), tải tiếp trang sau nếu còn.
   */
  async getDispatchBoard(): Promise<IncidentResponseDto[]> {
    const items: IncidentResponseDto[] = [];
    for (let pageIndex = 1; ; pageIndex++) {
      const res = await apiClient.get<ApiResponse<PaginatedResultDto<IncidentResponseDto>>>('/Incidents', {
        params: { statuses: DISPATCH_BOARD_STATUSES.join(','), pageIndex, pageSize: DISPATCH_BOARD_PAGE_SIZE },
      });
      if (!res.data.success) throw new Error(res.data.message || 'Không thể tải sự cố đang điều phối.');
      items.push(...res.data.data.items);
      if (!res.data.data.hasNextPage) return items;
    }
  },

  /**
   * §26.2 màn Nghiệm thu: sự cố đã hoàn tất của trạm mình (backend tự giới hạn theo trạm), mới tiếp nhận trước.
   * `fromDate` lọc theo thời điểm tiếp nhận (CreatedAt).
   */
  async getCompletedIncidents(params: {
    pageIndex: number;
    pageSize: number;
    searchTerm?: string;
    fromDate?: string;
  }): Promise<PaginatedResultDto<IncidentResponseDto>> {
    return unwrapApi(
      apiClient.get<ApiResponse<PaginatedResultDto<IncidentResponseDto>>>('/Incidents', {
        params: {
          statuses: 'Completed',
          pageIndex: params.pageIndex,
          pageSize: params.pageSize,
          searchTerm: params.searchTerm || undefined,
          fromDate: params.fromDate,
        },
      })
    );
  },

  /** Nhật ký thao tác trên sự cố (Operator trạm phụ trách / Admin). */
  async getAuditTrail(id: string, pageIndex = 1, pageSize = 50): Promise<PaginatedResultDto<IncidentAuditEntryDto>> {
    const res = await apiClient.get<ApiResponse<PaginatedResultDto<IncidentAuditEntryDto>>>(`/Incidents/${id}/audit-trail`, {
      params: { pageIndex, pageSize },
    });
    if (!res.data.success) throw new Error(res.data.message || 'Không tải được lịch sử xử lý.');
    return res.data.data;
  },

  /**
   * §21.1: đổi mức độ sự cố đã xác minh (Verified / Dispatched / InProgress / Escalated).
   * Trả kèm `message` của backend — khi hạ mức mà còn nhiều xe hơn chuẩn, câu này nhắc rút bớt xe.
   * Operator khác đang giữ khóa → HTTP 409.
   */
  async changeSeverity(id: string, dto: ChangeSeverityRequestDto): Promise<{ incident: IncidentResponseDto; message: string }> {
    const { data } = await apiClient.put<ApiResponse<IncidentResponseDto>>(`/Incidents/${id}/severity`, dto);
    if (!data.success) throw new Error(data.message || 'Không đổi được mức độ sự cố.');
    return { incident: data.data, message: data.message };
  },

  /** §21.4: thông tin người báo bổ sung (kể cả từ các báo cáo đã gom vào sự cố), cũ nhất trước. */
  async getSupplements(id: string): Promise<IncidentSupplementDto[]> {
    return unwrapApi(apiClient.get<ApiResponse<IncidentSupplementDto[]>>(`/Incidents/${id}/supplements`));
  },

  /** §21.4 + §55: người báo bổ sung ghi chú / ảnh / audio kèm transcript. */
  async addSupplement(
    id: string,
    dto: {
      note: string;
      mediaUrls: string[];
      audioAttachments?: AudioAttachmentInputDto[];
      guestCancellationToken?: string;
    }
  ): Promise<IncidentSupplementDto> {
    return unwrapApi(apiClient.post<ApiResponse<IncidentSupplementDto>>(`/Incidents/${id}/supplements`, dto));
  },

  /** §55: lấy URL phát âm thanh có hạn 5 phút cho bản ghi gắn trực tiếp với sự cố. */
  async getAudioPlaybackUrl(incidentId: string, mediaId: string): Promise<AudioPlaybackUrlDto> {
    return unwrapApi(
      apiClient.get<ApiResponse<AudioPlaybackUrlDto>>(`/incidents/${incidentId}/audio/${mediaId}/playback-url`)
    );
  },

  /** §55: lấy URL phát âm thanh có hạn 5 phút cho bản ghi thuộc supplement. */
  async getSupplementAudioPlaybackUrl(
    incidentId: string,
    supplementId: string,
    mediaId: string
  ): Promise<AudioPlaybackUrlDto> {
    return unwrapApi(
      apiClient.get<ApiResponse<AudioPlaybackUrlDto>>(
        `/incidents/${incidentId}/supplements/${supplementId}/audio/${mediaId}/playback-url`
      )
    );
  },

  /** BR-07: các báo cáo trùng backend đã gom vào sự cố gốc (đang gom + đã xác nhận trùng). */
  async getLinkedReports(parentId: string): Promise<LinkedReportDto[]> {
    return unwrapApi(apiClient.get<ApiResponse<LinkedReportDto[]>>(`/Incidents/${parentId}/linked-reports`));
  },

  /**
   * Tách báo cáo khỏi sự cố gốc (gom nhầm): báo cáo quay lại hàng đợi như SOS mới, giữ thời điểm báo gốc.
   * Lý do tùy chọn — bỏ trống thì backend ghi "Người báo xác nhận đây là sự cố khác" hoặc "Điều phối viên tách báo cáo".
   * Khách vãng lai gửi kèm guestCancellationToken.
   */
  async unlinkReport(reportId: string, reason?: string, guestCancellationToken?: string): Promise<IncidentResponseDto> {
    return unwrapApi(
      apiClient.put<ApiResponse<IncidentResponseDto>>(`/Incidents/${reportId}/unlink`, {
        reason: reason || undefined,
        guestCancellationToken: guestCancellationToken || undefined,
      })
    );
  },

  /** Xác nhận báo cáo đã gom đúng là trùng → đóng báo cáo (Cancelled, lý do Duplicate). Ghi chú tùy chọn. */
  async confirmDuplicate(reportId: string, note?: string): Promise<IncidentResponseDto> {
    return unwrapApi(
      apiClient.put<ApiResponse<IncidentResponseDto>>(`/Incidents/${reportId}/confirm-duplicate`, { note: note || undefined })
    );
  },

  /** Giữ / gia hạn khóa mềm 2 phút. Operator khác đang giữ → HTTP 409. */
  async lock(id: string): Promise<ApiResponse<LockResultDto>> {
    const response = await apiClient.put<ApiResponse<LockResultDto>>(`/Incidents/${id}/lock`);
    return response.data;
  },

  async unlock(id: string): Promise<ApiResponse<boolean>> {
    const response = await apiClient.delete<ApiResponse<boolean>>(`/Incidents/${id}/lock`);
    return response.data;
  },

  /** Lấy số điện thoại đầy đủ của người báo — backend ghi vết vào Audit Trail. */
  async revealPhone(id: string): Promise<ApiResponse<RevealPhoneDto>> {
    const response = await apiClient.post<ApiResponse<RevealPhoneDto>>(`/Incidents/${id}/reveal-phone`);
    return response.data;
  },

  /** Đưa số điện thoại báo khống vào danh sách chặn (lý do tối thiểu 5 ký tự). */
  async blockReporterPhone(id: string, duration: BlockDuration, reason: string): Promise<ApiResponse<unknown>> {
    const response = await apiClient.post<ApiResponse<unknown>>(`/Incidents/${id}/block-reporter`, {
      duration: BLOCK_DURATION_TO_BACKEND[duration],
      reason,
    });
    return response.data;
  },

  /** Danh sách sự cố công khai đang hoạt động trên bản đồ Citizen (yêu cầu Citizen Active JWT). */
  async getCitizenMapIncidents(params?: {
    south?: number;
    west?: number;
    north?: number;
    east?: number;
    pageIndex?: number;
    pageSize?: number;
  }): Promise<PaginatedResultDto<CitizenMapIncidentDto>> {
    return unwrapApi(
      apiClient.get<ApiResponse<PaginatedResultDto<CitizenMapIncidentDto>>>('/citizen-map/incidents', {
        params: { pageIndex: 1, pageSize: 200, ...params },
      })
    );
  },

  /** Lấy marker bản đồ công khai theo publicAlertId trong thông báo Citizen (404 nếu sự cố đã đóng/hủy/gộp). */
  async getCitizenMapIncidentByAlert(publicAlertId: string): Promise<CitizenMapIncidentDto | null> {
    try {
      return await unwrapApi(
        apiClient.get<ApiResponse<CitizenMapIncidentDto>>(`/citizen-map/incidents/by-alert/${publicAlertId}`)
      );
    } catch {
      return null;
    }
  },

  /** Danh sách thông báo sự cố theo khu vực cho Citizen hiện tại. */
  async getCitizenIncidentAlerts(pageIndex = 1, pageSize = 10): Promise<PaginatedResultDto<CitizenIncidentAlertDto>> {
    return unwrapApi(
      apiClient.get<ApiResponse<PaginatedResultDto<CitizenIncidentAlertDto>>>('/citizen-incident-alerts', {
        params: { pageIndex, pageSize },
      })
    );
  },
};
