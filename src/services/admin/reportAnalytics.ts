import { apiClient, unwrapApi } from '../apiClient';
import type { ApiResponse } from '../../types/auth';
import type { AuditTrailEntryDto } from '../../types/auditTrail';
import type {
  BackendEventType,
  BackendIncidentStatus,
  IncidentResponseDto,
  PaginatedResultDto,
} from '../../types/incident';
import type {
  ClosedIncidentFilter,
  CompletionReportHistoryItemDto,
  IncidentHistoryItemDto,
  IncidentReportFilter,
  IncidentReportSummaryDto,
  StationReportStatDto,
  UnitReportStatDto,
} from '../../types/report';
import type { RescueUnitResponseDto } from '../../types/rescueUnit';
import i18n from '../../i18n';
import { auditTrailService } from './auditTrailService';
import { completionReportAdminService } from './completionReportAdminService';
import { normalizeText } from './listUtils';
import { reportAdminService } from './reportAdminService';
import { vehicleAdminService } from './vehicleAdminService';
import { getFirstIncidentPhotoUrl } from '../../utils/incidentFormat';

const CLOSED_AND_LINKED: ReadonlySet<BackendIncidentStatus> = new Set(['Completed', 'Cancelled', 'Linked']);
const ACTIVE_STATUSES: ReadonlySet<BackendIncidentStatus> = new Set([
  'Pending',
  'AiProcessing',
  'AiProcessed',
  'Verified',
  'Dispatched',
  'InProgress',
  'Escalated',
]);

export interface UnitDispatchRecord {
  rescueUnitId: string;
  plateNumber: string;
  unitType: string;
  stationId: string | null;
  stationName: string;
  dispatchedAt: string | null;
  arrivedAt: string | null;
  completedAt: string | null;
  isCompleted: boolean;
  isReinforcement: boolean;
  responseMinutes: number | null;
}

export interface RichIncidentRecord extends IncidentHistoryItemDto {
  responsibleStationId?: string | null;
  stationIds: string[];
  unitIds: string[];
  wasAiOverridden?: boolean;
  unitDispatches: UnitDispatchRecord[];
  rejectedPlates: string[];
}

export interface RichReportDataset {
  items: RichIncidentRecord[];
  truncated: boolean;
}

const startOfDay = (ymd: string) => new Date(`${ymd}T00:00:00`).toISOString();
const endOfDay = (ymd: string) => new Date(`${ymd}T23:59:59.999`).toISOString();

const minutesBetween = (a?: string | null, b?: string | null): number | null => {
  if (!a || !b) return null;
  const diff = (new Date(b).getTime() - new Date(a).getTime()) / 60_000;
  return Number.isFinite(diff) && diff >= 0 ? Math.round(diff * 10) / 10 : null;
};

const avg = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;

async function fetchAllPages<T>(
  fetchPage: (pageIndex: number) => Promise<PaginatedResultDto<T>>,
  maxPages: number,
): Promise<{ items: T[]; truncated: boolean }> {
  const first = await fetchPage(1);
  const items = [...(first?.items ?? [])];
  const totalPages = first?.totalPages ?? 1;
  const limit = Math.min(totalPages, maxPages);
  if (limit > 1) {
    const rest = await Promise.allSettled(
      Array.from({ length: limit - 1 }, (_, idx) => fetchPage(idx + 2)),
    );
    for (const r of rest) {
      if (r.status === 'fulfilled' && r.value?.items) items.push(...r.value.items);
    }
  }
  return { items, truncated: totalPages > maxPages };
}

function parseJsonField(raw: string | null | undefined, key: string): string | null {
  if (!raw) return null;
  try {
    const val = (JSON.parse(raw) as Record<string, unknown>)[key];
    return typeof val === 'string' ? val : null;
  } catch {
    return null;
  }
}

function parsePlateFromAudit(entry: AuditTrailEntryDto): string | null {
  for (const raw of [entry.newStateJson, entry.oldStateJson]) {
    if (!raw) continue;
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      const plate = obj.plateNumber ?? obj.unitPlate ?? obj.PlateNumber;
      if (typeof plate === 'string' && plate.trim()) return plate.trim();
    } catch {
      // ignore malformed JSON
    }
  }
  return null;
}

function isDuplicateIncident(item: Pick<IncidentHistoryItemDto, 'status' | 'cancellationReason'>): boolean {
  return item.status === 'Linked' || (item.status === 'Cancelled' && item.cancellationReason === 'Duplicate');
}

function extractAiScore(inc: IncidentResponseDto): number | null {
  const ai = inc.aiClassification;
  if (!ai?.isSuccess) return null;
  if (typeof ai.confidenceScore === 'number') {
    return ai.confidenceScore <= 1 ? Math.round(ai.confidenceScore * 100) : Math.round(ai.confidenceScore);
  }
  return null;
}

const REPORT_CACHE_TTL_MS = 60_000;

interface CoreFetchResult {
  historyItems: IncidentHistoryItemDto[];
  allIncidents: IncidentResponseDto[];
  completionReports: CompletionReportHistoryItemDto[];
  vehicles: RescueUnitResponseDto[];
  truncated: boolean;
}

interface AuditFetchResult {
  reqCreated: AuditTrailEntryDto[];
  reqFulfilled: AuditTrailEntryDto[];
  escalated: AuditTrailEntryDto[];
  rejected: AuditTrailEntryDto[];
}

const reportDatasetCache = new Map<string, { data: RichReportDataset; enriched: boolean; ts: number }>();
const reportDatasetInFlight = new Map<string, Promise<RichReportDataset>>();
const reportDatasetListeners = new Set<(key: string, data: RichReportDataset) => void>();

/** Đăng ký nhận bản cập nhật bổ sung (chi viện / leo thang / từ chối lệnh từ audit-trail) sau khi pha tải chính đã hiển thị. */
export function subscribeReportDatasetEnriched(
  listener: (key: string, data: RichReportDataset) => void,
): () => void {
  reportDatasetListeners.add(listener);
  return () => {
    reportDatasetListeners.delete(listener);
  };
}

/** Xóa cache báo cáo (khi Admin bấm Làm mới hoặc trong test). */
export function invalidateReportDatasetCache(key?: string): void {
  if (key !== undefined) {
    reportDatasetCache.delete(key);
    reportDatasetInFlight.delete(key);
  } else {
    reportDatasetCache.clear();
    reportDatasetInFlight.clear();
  }
}

function assembleRichDataset(core: CoreFetchResult, audit?: AuditFetchResult): RichReportDataset {
  const { historyItems, allIncidents, completionReports, vehicles, truncated } = core;

  const vehicleByPlate = new Map<string, RescueUnitResponseDto>();
  const vehicleById = new Map<string, RescueUnitResponseDto>();
  for (const v of vehicles) {
    vehicleById.set(v.id, v);
    if (v.plateNumber) vehicleByPlate.set(v.plateNumber.trim().toLowerCase(), v);
  }

  const incidentById = new Map<string, IncidentResponseDto>();
  for (const inc of allIncidents) incidentById.set(inc.id, inc);

  const historyById = new Map<string, IncidentHistoryItemDto>();
  for (const h of historyItems) historyById.set(h.id, h);

  const completionsByIncident = new Map<string, CompletionReportHistoryItemDto[]>();
  for (const cr of completionReports) {
    const arr = completionsByIncident.get(cr.incidentId) ?? [];
    arr.push(cr);
    completionsByIncident.set(cr.incidentId, arr);
  }

  // Gom sự kiện audit theo incidentId (pha 2; pha 1 rỗng để UI dựng ngay không phải chờ 4 query audit nặng)
  const backupCountByInc = new Map<string, number>();
  const firstBackupAtByInc = new Map<string, number>();
  for (const e of audit?.reqCreated ?? []) {
    // Chỉ tính yêu cầu loại Backup (chi viện); loại Other là báo vấn đề khác.
    if (parseJsonField(e.newStateJson, 'type') === 'Other') continue;
    backupCountByInc.set(e.incidentId, (backupCountByInc.get(e.incidentId) ?? 0) + 1);
    const ts = new Date(e.timestamp).getTime();
    const prev = firstBackupAtByInc.get(e.incidentId);
    if (prev === undefined || ts < prev) firstBackupAtByInc.set(e.incidentId, ts);
  }

  const backupFulfilledByInc = new Map<string, number>();
  for (const e of audit?.reqFulfilled ?? []) {
    backupFulfilledByInc.set(e.incidentId, (backupFulfilledByInc.get(e.incidentId) ?? 0) + 1);
  }

  const escalationByInc = new Map<string, number>();
  for (const e of audit?.escalated ?? []) {
    escalationByInc.set(e.incidentId, (escalationByInc.get(e.incidentId) ?? 0) + 1);
  }

  const rejectedCountByInc = new Map<string, number>();
  const rejectedPlatesByInc = new Map<string, string[]>();
  for (const e of audit?.rejected ?? []) {
    rejectedCountByInc.set(e.incidentId, (rejectedCountByInc.get(e.incidentId) ?? 0) + 1);
    const plate = parsePlateFromAudit(e);
    if (plate) {
      const arr = rejectedPlatesByInc.get(e.incidentId) ?? [];
      arr.push(plate);
      rejectedPlatesByInc.set(e.incidentId, arr);
    }
  }

  // Hợp nhất tập ID từ cả /reports/incidents và /Incidents
  const allIds = new Set<string>([...historyById.keys(), ...incidentById.keys()]);
  const merged: RichIncidentRecord[] = [];

  for (const id of allIds) {
    const h = historyById.get(id);
    const inc = incidentById.get(id);
    const status = (inc?.status ?? h?.status ?? 'Completed') as BackendIncidentStatus;
    const cancellationReason = inc?.cancellationReason ?? h?.cancellationReason ?? null;
    const reportedAt = h?.reportedAt ?? inc?.createdAt ?? '';
    const responsibleStationId = inc?.responsibleStationId ?? null;
    const responsibleStationName = inc?.responsibleStationName ?? null;
    const duplicateParent = inc?.linkedToIncidentId ? incidentById.get(inc.linkedToIncidentId) : undefined;
    const duplicateOfCode = duplicateParent?.code ?? inc?.linkedTo?.code ?? null;

    const backupRequestCount = backupCountByInc.get(id) ?? 0;
    // Nhật ký "đã đáp ứng" không ghi loại yêu cầu → không vượt quá số yêu cầu chi viện.
    const backupFulfilledCount = Math.min(backupFulfilledByInc.get(id) ?? 0, backupRequestCount);
    const escalationCount = escalationByInc.get(id) ?? (status === 'Escalated' ? 1 : 0);
    const rejectedAssignmentsCount = rejectedCountByInc.get(id) ?? 0;
    const rejectedPlates = rejectedPlatesByInc.get(id) ?? [];

    // Xây dựng danh sách lượt xuất xe từ completion reports + history.units
    const rawUnits = new Map<string, Omit<UnitDispatchRecord, 'isReinforcement'>>();
    for (const cr of completionsByIncident.get(id) ?? []) {
      for (const u of cr.units ?? []) {
        const master = vehicleById.get(u.rescueUnitId) ?? vehicleByPlate.get(u.plateNumber.trim().toLowerCase());
        const key = u.rescueUnitId || u.plateNumber.trim().toLowerCase();
        if (rawUnits.has(key)) continue;
        rawUnits.set(key, {
          rescueUnitId: u.rescueUnitId || master?.id || u.plateNumber,
          plateNumber: u.plateNumber,
          unitType: u.unitType || master?.unitType || 'Other',
          stationId: master?.stationId ?? cr.stationId ?? null,
          stationName: master?.stationName ?? cr.stationName ?? responsibleStationName ?? '—',
          dispatchedAt: u.dispatchedAt ?? null,
          arrivedAt: u.arrivedAt ?? null,
          completedAt: u.completedAt ?? null,
          isCompleted: !!u.completedAt || status === 'Completed',
          responseMinutes: minutesBetween(u.dispatchedAt, u.arrivedAt),
        });
      }
    }

    for (const plate of h?.units ?? []) {
      const master = vehicleByPlate.get(plate.trim().toLowerCase());
      const key = master?.id ?? plate.trim().toLowerCase();
      if (rawUnits.has(key)) continue;
      rawUnits.set(key, {
        rescueUnitId: master?.id ?? plate,
        plateNumber: plate,
        unitType: master?.unitType ?? 'Other',
        stationId: master?.stationId ?? null,
        stationName: master?.stationName ?? h?.stations[0] ?? responsibleStationName ?? '—',
        dispatchedAt: h?.firstDispatchedAt ?? null,
        arrivedAt: h?.firstArrivedAt ?? null,
        completedAt: status === 'Completed' ? (h?.closedAt ?? null) : null,
        isCompleted: status === 'Completed',
        responseMinutes: minutesBetween(h?.firstDispatchedAt, h?.firstArrivedAt),
      });
    }

    const dispatchTimestamps = [...rawUnits.values()]
      .map((u) => (u.dispatchedAt ? new Date(u.dispatchedAt).getTime() : NaN))
      .filter((n) => Number.isFinite(n));
    const earliestDispatchTs = dispatchTimestamps.length > 0 ? Math.min(...dispatchTimestamps) : null;
    const firstBackupTs = firstBackupAtByInc.get(id) ?? null;

    // Chi viện = xe khác trạm phụ trách, hoặc xe được điều sau khi đội hiện trường xin chi viện.
    // ponytail: trạm của xe lấy theo trạm HIỆN TẠI; xe đã chuyển trạm sẽ bị xếp sai — cần BE trả trạm lúc điều.
    const unitDispatches: UnitDispatchRecord[] = [...rawUnits.values()].map((u) => {
      const dTs = u.dispatchedAt ? new Date(u.dispatchedAt).getTime() : null;
      const crossStation = !!(responsibleStationId && u.stationId && u.stationId !== responsibleStationId);
      const afterBackup = !!(firstBackupTs && dTs && dTs >= firstBackupTs);
      return { ...u, isReinforcement: crossStation || afterBackup };
    });

    const hasReinforcement = backupRequestCount > 0 || unitDispatches.some((u) => u.isReinforcement);

    const stationNames = new Set<string>(h?.stations ?? []);
    const stationIds = new Set<string>();
    if (responsibleStationId) stationIds.add(responsibleStationId);
    if (responsibleStationName) stationNames.add(responsibleStationName);
    for (const u of unitDispatches) {
      if (u.stationId) stationIds.add(u.stationId);
      if (u.stationName && u.stationName !== '—') stationNames.add(u.stationName);
    }

    const unitPlates = new Set<string>(h?.units ?? []);
    const unitIds = new Set<string>();
    for (const u of unitDispatches) {
      unitPlates.add(u.plateNumber);
      unitIds.add(u.rescueUnitId);
    }

    const ai = inc?.aiClassification;
    const confirmedLevel = inc?.severity ? Number(inc.severity.replace('Level', '')) || 0 : 0;
    const wasAiOverridden = !!(
      ai?.isSuccess &&
      inc?.verifiedAt &&
      (ai.severityScore !== confirmedLevel ||
        (inc.eventType && inc.eventType !== 'None' && ai.eventType && ai.eventType !== inc.eventType))
    );

    const firstDispatchedAt =
      h?.firstDispatchedAt ??
      (earliestDispatchTs !== null ? new Date(earliestDispatchTs).toISOString() : null);
    const arrivedTimes = unitDispatches
      .map((u) => (u.arrivedAt ? new Date(u.arrivedAt).getTime() : NaN))
      .filter((n) => Number.isFinite(n));
    const firstArrivedAt =
      h?.firstArrivedAt ?? (arrivedTimes.length > 0 ? new Date(Math.min(...arrivedTimes)).toISOString() : null);
    const closedAt = h?.closedAt ?? inc?.cancelledAt ?? null;
    const responseMinutes = h?.responseMinutes ?? minutesBetween(reportedAt, firstArrivedAt);
    const resolutionMinutes = h?.resolutionMinutes ?? minutesBetween(reportedAt, closedAt);

    merged.push({
      id,
      code: h?.code ?? inc?.code,
      title: h?.title ?? inc?.title ?? '',
      locationAddress: h?.locationAddress ?? inc?.locationAddress ?? '',
      eventType: (inc?.eventType ?? h?.eventType) as BackendEventType | undefined,
      incidentTypeCode: inc?.incidentTypeCode ?? h?.incidentTypeCode ?? null,
      source: inc?.source ?? h?.source,
      severity: inc?.severity ?? h?.severity ?? 'Unclassified',
      aiSeverityScore: h?.aiSeverityScore ?? (inc ? extractAiScore(inc) : null),
      status,
      cancellationReason,
      autoDispatchState: inc?.autoDispatchState ?? h?.autoDispatchState,
      resolutionSummary: h?.resolutionSummary ?? inc?.cancellationNote ?? null,
      responsibleStationId,
      responsibleStationName,
      isDuplicate: isDuplicateIncident({ status, cancellationReason }),
      duplicateOfCode,
      linkedReportCount: inc?.linkedReportCount ?? h?.linkedReportCount ?? 0,
      isOutOfServiceArea: inc?.isOutOfServiceArea ?? h?.isOutOfServiceArea ?? false,
      backupRequestCount,
      backupFulfilledCount,
      escalationCount,
      hasReinforcement,
      assignmentsCount: unitDispatches.length,
      rejectedAssignmentsCount,
      reportedAt,
      verifiedAt: h?.verifiedAt ?? inc?.verifiedAt ?? null,
      firstDispatchedAt,
      firstArrivedAt,
      closedAt,
      responseMinutes,
      resolutionMinutes,
      verifiedByName: h?.verifiedByName ?? inc?.verifiedByUserName ?? null,
      closedByName: h?.closedByName ?? inc?.cancelledByName ?? null,
      stations: [...stationNames],
      units: [...unitPlates],
      thumbnailUrl: getFirstIncidentPhotoUrl(inc?.mediaItems),
      stationIds: [...stationIds],
      unitIds: [...unitIds],
      wasAiOverridden,
      unitDispatches,
      rejectedPlates,
    });
  }

  merged.sort((a, b) => new Date(b.reportedAt).getTime() - new Date(a.reportedAt).getTime());
  return { items: merged, truncated };
}

/**
 * Tải và hợp nhất dữ liệu báo cáo toàn hệ thống từ các API hiện có của backend (không sửa BE):
 * - Pha 1 (trả ngay để dựng giao diện tức thì): /reports/incidents, /Incidents, /dispatch/completion-reports, /rescue-units.
 * - Pha 2 (chạy nền ngay sau pha 1 để không nghẽn DB pool): /audit-trail (chi viện, leo thang, từ chối lệnh),
 *   lưu cache 60s để chuyển qua lại giữa các trang Giám sát mở tức thì.
 */
export async function loadRichReportDataset(
  fromDate?: string,
  toDate?: string,
): Promise<RichReportDataset> {
  if (fromDate && toDate && fromDate > toDate) {
    throw new Error(i18n.t('admin.common.invalidDateRange'));
  }

  const cacheKey = `${fromDate ?? ''}#${toDate ?? ''}`;
  const cached = reportDatasetCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < REPORT_CACHE_TTL_MS) {
    return cached.data;
  }

  const inFlight = reportDatasetInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const fromIso = fromDate ? startOfDay(fromDate) : undefined;
  const toIso = toDate ? endOfDay(toDate) : undefined;

  const task = (async () => {
    const [historyRes, incidentsRes, completionsRes, vehiclesRes] = await Promise.allSettled([
      fetchAllPages(
        (pageIndex) => reportAdminService.listIncidents({ fromDate, toDate, status: 'All' }, { pageIndex, pageSize: 100 }),
        5,
      ),
      fetchAllPages(
        (pageIndex) =>
          unwrapApi(
            apiClient.get<ApiResponse<PaginatedResultDto<IncidentResponseDto>>>('/Incidents', {
              params: { fromDate: fromIso, toDate: toIso, pageIndex, pageSize: 200 },
            }),
          ),
        3,
      ),
      fetchAllPages(
        (pageIndex) => completionReportAdminService.list({ fromDate, toDate }, { pageIndex, pageSize: 100 }),
        3,
      ),
      vehicleAdminService.listAll(),
    ]);

    // Nếu cả /reports/incidents và /Incidents đều lỗi thì ném lỗi gốc để UI hiển thị Notice.
    if (historyRes.status === 'rejected' && incidentsRes.status === 'rejected') {
      throw historyRes.reason;
    }

    const core: CoreFetchResult = {
      historyItems: historyRes.status === 'fulfilled' ? historyRes.value.items : [],
      allIncidents: incidentsRes.status === 'fulfilled' ? incidentsRes.value.items : [],
      completionReports: completionsRes.status === 'fulfilled' ? completionsRes.value.items : [],
      vehicles: vehiclesRes.status === 'fulfilled' ? vehiclesRes.value : [],
      truncated:
        (historyRes.status === 'fulfilled' && historyRes.value.truncated) ||
        (incidentsRes.status === 'fulfilled' && incidentsRes.value.truncated),
    };

    const initialDataset = assembleRichDataset(core);
    reportDatasetCache.set(cacheKey, { data: initialDataset, enriched: false, ts: Date.now() });

    // Pha 2: tải nền 4 truy vấn audit-trail (tối đa 3 trang × 100/loại) sau khi pha 1 xong để không tranh chấp kết nối BE.
    // ponytail: tối đa 3 trang × 100 bản ghi mỗi loại; cần API tổng hợp phía BE nếu dữ liệu lớn hơn.
    void Promise.allSettled(
      (['FieldRequestCreated', 'FieldRequestFulfilled', 'Escalated', 'AssignmentRejected'] as const).map((action) =>
        fetchAllPages((pageIndex) => auditTrailService.list({ action, fromDate, toDate }, { pageIndex, pageSize: 100 }), 3),
      ),
    ).then(([reqCreatedRes, reqFulfilledRes, escalatedRes, rejectedRes]) => {
      const audit: AuditFetchResult = {
        reqCreated: reqCreatedRes.status === 'fulfilled' ? reqCreatedRes.value.items : [],
        reqFulfilled: reqFulfilledRes.status === 'fulfilled' ? reqFulfilledRes.value.items : [],
        escalated: escalatedRes.status === 'fulfilled' ? escalatedRes.value.items : [],
        rejected: rejectedRes.status === 'fulfilled' ? rejectedRes.value.items : [],
      };
      const hasAnyAudit =
        audit.reqCreated.length > 0 ||
        audit.reqFulfilled.length > 0 ||
        audit.escalated.length > 0 ||
        audit.rejected.length > 0;
      const enrichedDataset = hasAnyAudit ? assembleRichDataset(core, audit) : initialDataset;
      // Chỉ cập nhật cache nếu key chưa bị invalidate bởi nút Làm mới.
      if (reportDatasetCache.has(cacheKey)) {
        reportDatasetCache.set(cacheKey, { data: enrichedDataset, enriched: true, ts: Date.now() });
        if (hasAnyAudit) {
          for (const listener of reportDatasetListeners) {
            listener(cacheKey, enrichedDataset);
          }
        }
      }
    });

    return initialDataset;
  })().finally(() => {
    reportDatasetInFlight.delete(cacheKey);
  });

  reportDatasetInFlight.set(cacheKey, task);
  return task;
}

/** Lọc danh sách sự cố theo mọi tiêu chí Admin chọn (trạng thái, trùng, trạm, xe, loại, lý do hủy, kênh, chi viện, leo thang, AI). */
export function filterReportItems(
  items: readonly RichIncidentRecord[],
  filter: IncidentReportFilter,
  stationNameById?: ReadonlyMap<string, string>,
): RichIncidentRecord[] {
  const status: ClosedIncidentFilter = filter.status ?? 'All';
  const q = normalizeText(filter.search ?? '');
  const selectedStationName = filter.stationId ? stationNameById?.get(filter.stationId) : undefined;

  return items.filter((item) => {
    if (status === 'Completed' && item.status !== 'Completed') return false;
    if (status === 'Cancelled' && item.status !== 'Cancelled') return false;
    if (status === 'Duplicate' && !isDuplicateIncident(item)) return false;
    if (status === 'Active' && !ACTIVE_STATUSES.has(item.status)) return false;
    if (status === 'All' && !CLOSED_AND_LINKED.has(item.status)) return false;

    if (filter.stationId) {
      const matchId = item.stationIds.includes(filter.stationId);
      const matchName = selectedStationName ? item.stations.includes(selectedStationName) : false;
      if (!matchId && !matchName) return false;
    }

    if (filter.rescueUnitId) {
      const matchUnit =
        item.unitIds.includes(filter.rescueUnitId) ||
        item.units.some((p) => p.toLowerCase() === filter.rescueUnitId!.toLowerCase());
      if (!matchUnit) return false;
    }

    if (filter.severity && item.severity !== filter.severity) return false;
    if (filter.eventType && item.eventType !== filter.eventType) return false;
    if (filter.cancellationReason && item.cancellationReason !== filter.cancellationReason) return false;
    if (filter.source && item.source !== filter.source) return false;
    if (filter.hasBackup && !(item.hasReinforcement || (item.backupRequestCount ?? 0) > 0)) return false;
    if (filter.hasEscalation && !((item.escalationCount ?? 0) > 0 || item.status === 'Escalated')) return false;
    if (filter.autoDispatched && item.autoDispatchState !== 'Dispatched') return false;

    if (q) {
      const hay = normalizeText(
        `${item.code ?? ''} ${item.title} ${item.locationAddress} ${item.units.join(' ')} ${item.stations.join(' ')}`,
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Tính toàn bộ KPI, phân bổ đa chiều & bảng hiệu suất Trạm / Đội xe (Xử lý chính vs Chi viện) từ danh sách đã lọc. */
export function buildReportSummary(items: readonly RichIncidentRecord[]): IncidentReportSummaryDto {
  const bySeverity: Record<string, number> = {};
  const byEventType: Record<string, number> = {};
  const byCancellationReason: Record<string, number> = {};
  const bySource: Record<string, number> = {};

  let completed = 0;
  let cancelled = 0;
  let active = 0;
  let linkedPendingConfirm = 0;
  let duplicateConfirmed = 0;
  let excludedFromCompletionRate = 0;
  let autoDispatchedCount = 0;
  let aiOverriddenCount = 0;
  let escalatedIncidentCount = 0;
  let totalEscalations = 0;
  let backupRequestedIncidents = 0;
  let totalBackupRequests = 0;
  let backupFulfilledCount = 0;
  let outOfServiceAreaCount = 0;
  let totalDispatches = 0;
  let primaryDispatches = 0;
  let reinforcementDispatches = 0;
  let totalRejectedDispatches = 0;

  const verifyMins: number[] = [];
  const dispatchMins: number[] = [];
  const responseMins: number[] = [];
  const resolutionMins: number[] = [];

  const stationMap = new Map<
    string,
    {
      stationId: string;
      stationName: string;
      responsibleIncidents: number;
      completedIncidents: number;
      primaryDispatches: number;
      reinforcementDispatches: number;
      rejectedDispatches: number;
      responses: number[];
    }
  >();

  const unitMap = new Map<
    string,
    {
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
      responses: number[];
      totalDistanceKm: number;
    }
  >();

  const getStation = (id: string, name: string) => {
    let s = stationMap.get(id);
    if (!s) {
      s = {
        stationId: id,
        stationName: name,
        responsibleIncidents: 0,
        completedIncidents: 0,
        primaryDispatches: 0,
        reinforcementDispatches: 0,
        rejectedDispatches: 0,
        responses: [],
      };
      stationMap.set(id, s);
    }
    return s;
  };

  for (const item of items) {
    bySeverity[item.severity] = (bySeverity[item.severity] ?? 0) + 1;
    if (item.eventType) byEventType[item.eventType] = (byEventType[item.eventType] ?? 0) + 1;
    if (item.source) bySource[item.source] = (bySource[item.source] ?? 0) + 1;

    if (item.status === 'Completed') completed++;
    else if (item.status === 'Cancelled') {
      cancelled++;
      if (item.cancellationReason === 'Duplicate') duplicateConfirmed++;
      else if (
        item.cancellationReason === 'CitizenCancelled' ||
        item.cancellationReason === 'FalseReport' ||
        item.cancellationReason === 'TestReport'
      ) {
        excludedFromCompletionRate++;
      }
      const reasonKey = item.cancellationReason ?? 'Other';
      byCancellationReason[reasonKey] = (byCancellationReason[reasonKey] ?? 0) + 1;
    } else if (item.status === 'Linked') {
      linkedPendingConfirm++;
    } else if (ACTIVE_STATUSES.has(item.status)) {
      active++;
    }

    if (item.autoDispatchState === 'Dispatched') autoDispatchedCount++;
    if (item.wasAiOverridden) aiOverriddenCount++;
    if (item.isOutOfServiceArea) outOfServiceAreaCount++;

    const esc = item.escalationCount ?? 0;
    if (esc > 0) {
      escalatedIncidentCount++;
      totalEscalations += esc;
    }

    const bk = item.backupRequestCount ?? 0;
    if (bk > 0 || item.hasReinforcement) {
      backupRequestedIncidents++;
      totalBackupRequests += bk;
      backupFulfilledCount += item.backupFulfilledCount ?? 0;
    }

    totalRejectedDispatches += item.rejectedAssignmentsCount ?? 0;

    const vMin = minutesBetween(item.reportedAt, item.verifiedAt);
    if (vMin !== null) verifyMins.push(vMin);
    const dMin = minutesBetween(item.verifiedAt, item.firstDispatchedAt);
    if (dMin !== null) dispatchMins.push(dMin);
    if (item.responseMinutes !== null) responseMins.push(item.responseMinutes);
    if (item.status === 'Completed' && item.resolutionMinutes !== null) resolutionMins.push(item.resolutionMinutes);

    if (item.responsibleStationId && item.responsibleStationName) {
      const st = getStation(item.responsibleStationId, item.responsibleStationName);
      st.responsibleIncidents++;
      if (item.status === 'Completed') st.completedIncidents++;
    }

    for (const u of item.unitDispatches) {
      totalDispatches++;
      if (u.isReinforcement) reinforcementDispatches++;
      else primaryDispatches++;

      const stKey = u.stationId ?? u.stationName;
      if (stKey && stKey !== '—') {
        const st = getStation(stKey, u.stationName);
        if (u.isReinforcement) st.reinforcementDispatches++;
        else st.primaryDispatches++;
        if (u.responseMinutes !== null) st.responses.push(u.responseMinutes);
      }

      let acc = unitMap.get(u.rescueUnitId);
      if (!acc) {
        acc = {
          rescueUnitId: u.rescueUnitId,
          plateNumber: u.plateNumber,
          unitType: u.unitType,
          stationId: u.stationId,
          stationName: u.stationName,
          totalHandled: 0,
          primaryHandled: 0,
          reinforcementHandled: 0,
          completedCount: 0,
          rejectedCount: 0,
          responses: [],
          totalDistanceKm: 0,
        };
        unitMap.set(u.rescueUnitId, acc);
      }
      acc.totalHandled++;
      if (u.isReinforcement) acc.reinforcementHandled++;
      else acc.primaryHandled++;
      if (u.isCompleted) acc.completedCount++;
      if (u.responseMinutes !== null) acc.responses.push(u.responseMinutes);
    }

    for (const plate of item.rejectedPlates) {
      const existing = [...unitMap.values()].find((u) => u.plateNumber.toLowerCase() === plate.toLowerCase());
      if (existing) {
        existing.rejectedCount++;
        if (existing.stationId) {
          const st = stationMap.get(existing.stationId);
          if (st) st.rejectedDispatches++;
        }
      }
    }
  }

  const duplicate = linkedPendingConfirm + duplicateConfirmed;
  const cancelledNonDuplicate = Math.max(0, cancelled - duplicateConfirmed);
  // Loại trừ báo cáo trùng, người báo tự hủy, báo khống và báo thử nghiệm khỏi mẫu số để phản ánh đúng tỷ lệ xử lý sự cố thật.
  const effectiveDenominator = items.length - duplicate - excludedFromCompletionRate;
  const completionRatePct =
    effectiveDenominator > 0 ? Math.round((completed * 1000) / effectiveDenominator) / 10 : null;

  const byStation: StationReportStatDto[] = [...stationMap.values()]
    .map((s) => ({
      stationId: s.stationId,
      stationName: s.stationName,
      responsibleIncidents: s.responsibleIncidents,
      completedIncidents: s.completedIncidents,
      primaryDispatches: s.primaryDispatches,
      reinforcementDispatches: s.reinforcementDispatches,
      rejectedDispatches: s.rejectedDispatches,
      avgResponseMinutes: avg(s.responses),
    }))
    .sort((a, b) => b.primaryDispatches + b.reinforcementDispatches - (a.primaryDispatches + a.reinforcementDispatches));

  const byUnit: UnitReportStatDto[] = [...unitMap.values()]
    .map((u) => ({
      rescueUnitId: u.rescueUnitId,
      plateNumber: u.plateNumber,
      unitType: u.unitType,
      stationId: u.stationId,
      stationName: u.stationName,
      totalHandled: u.totalHandled,
      primaryHandled: u.primaryHandled,
      reinforcementHandled: u.reinforcementHandled,
      completedCount: u.completedCount,
      rejectedCount: u.rejectedCount,
      avgResponseMinutes: avg(u.responses),
      totalDistanceKm: u.totalDistanceKm,
    }))
    .sort((a, b) => b.totalHandled - a.totalHandled || b.reinforcementHandled - a.reinforcementHandled);

  return {
    total: items.length,
    completed,
    cancelled,
    active,
    duplicate,
    linkedPendingConfirm,
    duplicateConfirmed,
    cancelledNonDuplicate,
    completionRatePct,
    bySeverity,
    byEventType,
    byCancellationReason,
    bySource,
    autoDispatchedCount,
    aiOverriddenCount,
    escalatedIncidentCount,
    totalEscalations,
    backupRequestedIncidents,
    totalBackupRequests,
    backupFulfilledCount,
    outOfServiceAreaCount,
    totalDispatches,
    primaryDispatches,
    reinforcementDispatches,
    totalRejectedDispatches,
    avgVerifyMinutes: avg(verifyMins),
    avgDispatchMinutes: avg(dispatchMins),
    avgResponseMinutes: avg(responseMins),
    avgResolutionMinutes: avg(resolutionMins),
    byStation,
    byUnit,
  };
}

export function hasClientOnlyReportFilter(filter: IncidentReportFilter): boolean {
  return !!(
    (filter.status && filter.status !== 'All' && filter.status !== 'Completed' && filter.status !== 'Cancelled') ||
    filter.rescueUnitId ||
    filter.eventType ||
    filter.cancellationReason ||
    filter.source ||
    filter.hasBackup ||
    filter.hasEscalation ||
    filter.autoDispatched
  );
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Xuất CSV trực tiếp theo đúng tập đã lọc (gồm bảng hiệu suất đội xe) khi dùng các bộ lọc nâng cao phía FE. */
export function exportFilteredReportCsv(
  items: readonly RichIncidentRecord[],
  summary: IncidentReportSummaryDto,
): string {
  const lines: string[] = [];
  lines.push(['Tổng sự cố', summary.total, 'Hoàn thành', summary.completed, 'Báo cáo trùng', summary.duplicate ?? 0, 'Đã hủy (khác)', summary.cancelledNonDuplicate ?? 0].map(csvCell).join(','));
  lines.push(['Tổng lượt điều xe', summary.totalDispatches ?? 0, 'Xử lý chính', summary.primaryDispatches ?? 0, 'Chi viện', summary.reinforcementDispatches ?? 0, 'Phản ứng TB (phút)', summary.avgResponseMinutes ?? ''].map(csvCell).join(','));
  lines.push('');
  lines.push(['Mã sự cố', 'Thời điểm báo', 'Tiêu đề', 'Địa chỉ', 'Loại sự cố', 'Mức độ', 'Trạng thái', 'Lý do hủy', 'Trùng mã', 'Chi viện', 'Leo thang', 'Trạm', 'Xe tham gia', 'Phản ứng (phút)', 'Xử lý (phút)'].map(csvCell).join(','));
  for (const r of items) {
    lines.push([
      r.code ?? '',
      r.reportedAt,
      r.title,
      r.locationAddress,
      r.eventType ?? '',
      r.severity,
      r.status,
      r.cancellationReason ?? '',
      r.duplicateOfCode ?? '',
      r.hasReinforcement ? 'Có' : '',
      r.escalationCount ?? 0,
      r.stations.join('; '),
      r.units.join('; '),
      r.responseMinutes ?? '',
      r.resolutionMinutes ?? '',
    ].map(csvCell).join(','));
  }

  if ((summary.byUnit?.length ?? 0) > 0) {
    lines.push('');
    lines.push(['Đội xe / Biển số', 'Loại xe', 'Trạm', 'Tổng lượt', 'Xử lý chính', 'Chi viện', 'Hoàn thành', 'Từ chối', 'Phản ứng TB (phút)'].map(csvCell).join(','));
    for (const u of summary.byUnit!) {
      lines.push([u.plateNumber, u.unitType, u.stationName, u.totalHandled, u.primaryHandled, u.reinforcementHandled, u.completedCount, u.rejectedCount, u.avgResponseMinutes ?? ''].map(csvCell).join(','));
    }
  }

  const now = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const fileName = `bao-cao-su-co_${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}.csv`;
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return fileName;
}
