import { apiClient, unwrapApi } from '../apiClient';
import type { ApiResponse } from '../../types/auth';
import type { PaginatedResultDto } from '../../types/incident';
import type {
  AuditAction,
  AuditTrailEntryDto,
  SystemAuditAction,
  SystemAuditEntityType,
  SystemAuditLogDto,
} from '../../types/auditTrail';
import type { PageParams } from './listUtils';
import i18n from '../../i18n';

export interface AuditTrailFilter {
  /** Id sự cố (GUID) — backend lọc khớp chính xác. */
  incidentId?: string;
  /** §38: mã sự cố SC-… đầy đủ hoặc một phần (VD "0042") — backend so khớp "chứa", không phân biệt hoa thường. */
  incidentCode?: string;
  action?: AuditAction;
  /** Id tài khoản người thao tác. AI / Hệ thống không có tài khoản nên không lọc được theo cách này. */
  actorId?: string;
  /** "yyyy-MM-dd" theo giờ địa phương, tính trọn ngày. */
  fromDate?: string;
  toDate?: string;
}

export interface SystemAuditFilter {
  entityType?: SystemAuditEntityType;
  /** Mọi bản ghi của một đối tượng (mở từ drawer chi tiết). */
  entityId?: string;
  action?: SystemAuditAction;
  actorId?: string;
  /** "yyyy-MM-dd" theo giờ địa phương, tính trọn ngày. */
  fromDate?: string;
  toDate?: string;
}

export const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const startOfDay = (ymd: string) => new Date(`${ymd}T00:00:00`).toISOString();
const endOfDay = (ymd: string) => new Date(`${ymd}T23:59:59.999`).toISOString();

// Chỉ đọc: backend tự ghi nhật ký trong từng nghiệp vụ, không có API sửa hay xóa.
export const auditTrailService = {
  async list(filter: AuditTrailFilter = {}, page: PageParams = {}): Promise<PaginatedResultDto<AuditTrailEntryDto>> {
    if (filter.fromDate && filter.toDate && filter.fromDate > filter.toDate) {
      throw new Error(i18n.t('admin.common.invalidDateRange'));
    }
    // Backend ràng buộc incidentId kiểu Guid — chuỗi sai định dạng sẽ bị từ chối, nên chặn trước.
    if (filter.incidentId && !GUID_PATTERN.test(filter.incidentId)) {
      throw new Error(i18n.t('admin.monitoring.audit.incidentIdError'));
    }
    return unwrapApi(
      apiClient.get<ApiResponse<PaginatedResultDto<AuditTrailEntryDto>>>('/audit-trail', {
        params: {
          incidentId: filter.incidentId || undefined,
          incidentCode: filter.incidentCode || undefined,
          action: filter.action,
          actorId: filter.actorId,
          from: filter.fromDate ? startOfDay(filter.fromDate) : undefined,
          to: filter.toDate ? endOfDay(filter.toDate) : undefined,
          pageIndex: page.pageIndex ?? 1,
          pageSize: page.pageSize ?? 20,
        },
      })
    );
  },

  /** Nhật ký thao tác quản trị (backend tự ghi khi thao tác thành công). Backend giới hạn 100 dòng / trang. */
  async listSystem(filter: SystemAuditFilter = {}, page: PageParams = {}): Promise<PaginatedResultDto<SystemAuditLogDto>> {
    if (filter.fromDate && filter.toDate && filter.fromDate > filter.toDate) {
      throw new Error(i18n.t('admin.common.invalidDateRange'));
    }
    return unwrapApi(
      apiClient.get<ApiResponse<PaginatedResultDto<SystemAuditLogDto>>>('/audit-trail/system', {
        params: {
          entityType: filter.entityType,
          entityId: filter.entityId,
          action: filter.action,
          actorId: filter.actorId,
          from: filter.fromDate ? startOfDay(filter.fromDate) : undefined,
          to: filter.toDate ? endOfDay(filter.toDate) : undefined,
          pageIndex: page.pageIndex ?? 1,
          pageSize: page.pageSize ?? 20,
        },
      })
    );
  },
};
