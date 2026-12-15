import { adminSettingsService } from '../../../services/admin/adminSettingsService';
import {
  CATEGORY_FROM_EVENT_TYPE,
  type BackendEventType,
  type Incident,
  type IncidentCategory,
  type LinkedReportDto,
} from '../../../types/incident';

export type KnownCategory = Exclude<IncidentCategory, 'unknown'>;

/** Mirror IncidentLinking.OutlierRadiusRatio của backend: xa hơn 70% bán kính gộp thì coi là ở rìa. */
export const OUTLIER_RADIUS_RATIO = 0.7;

/** Lý do một báo cáo có thể không cùng vụ với sự cố gốc. `flagged` = backend đánh dấu mà FE không suy ra được lý do. */
export type LinkedReportReason = 'type' | 'ai' | 'far' | 'flagged';

export interface LinkedReportComparison {
  parentType: KnownCategory | null;
  reportedType: KnownCategory | null;
  quickType: KnownCategory | null;
  /** null = một bên chưa rõ loại → không so được (backend cũng coi là tương thích). */
  typeMatch: boolean | null;
  aiMatch: boolean | null;
  far: boolean;
  /** Báo cáo gửi sau sự cố gốc bao nhiêu phút (âm = trước). */
  minutesAfter: number;
  reasons: LinkedReportReason[];
}

export const categoryOfEventType = (type: BackendEventType | null | undefined): KnownCategory | null =>
  (type && CATEGORY_FROM_EVENT_TYPE[type]) || null;

/**
 * Loại sự cố gốc đang biết, gần với IncidentLinking.KnownType của backend: loại đã có (Operator xác nhận / AI ghi vào
 * sự cố) → kết quả AI. Ca chưa có loại thì `category` chỉ là FE đoán từ tiêu đề SOS → không dùng để so.
 */
export const parentKnownType = (parent: Incident): KnownCategory | null => {
  if (!parent.needsEventType && parent.category !== 'unknown') return parent.category;
  return parent.aiVerdict?.category ?? null;
};

const sameType = (a: KnownCategory | null, b: KnownCategory | null): boolean | null => (a && b ? a === b : null);

/**
 * Đối chiếu một báo cáo đã gộp với sự cố gốc theo đúng các tiêu chí backend dùng để đặt `isOutlier`
 * (loại người báo chọn, loại YOLO nhận ra, khoảng cách so với bán kính gộp) — để Operator thấy lệch ở đâu.
 * `radiusMeters` null (chưa tải được cài đặt) → suy "ở rìa" khi backend đánh dấu lệch mà loại vẫn khớp.
 */
export const compareLinkedReport = (
  parent: Incident,
  report: LinkedReportDto,
  radiusMeters: number | null
): LinkedReportComparison => {
  const parentType = parentKnownType(parent);
  const reportedType = categoryOfEventType(report.reportedEventType);
  const quickType = categoryOfEventType(report.quickCheckEventType);
  const typeMatch = sameType(parentType, reportedType);
  const aiMatch = sameType(parentType, quickType);
  const distance = report.distanceMeters ?? null;
  const far =
    radiusMeters != null && distance != null
      ? distance > radiusMeters * OUTLIER_RADIUS_RATIO
      : report.isOutlier && typeMatch !== false && aiMatch !== false;

  const reasons: LinkedReportReason[] = [];
  if (typeMatch === false) reasons.push('type');
  if (aiMatch === false) reasons.push('ai');
  if (far) reasons.push('far');
  if (report.isOutlier && reasons.length === 0) reasons.push('flagged');

  const minutesAfter = Math.round(
    (new Date(report.reportedAt).getTime() - new Date(parent.createdAt).getTime()) / 60000
  );
  return { parentType, reportedType, quickType, typeMatch, aiMatch, far, minutesAfter, reasons };
};

// Bán kính gộp (BR-07) do Admin chỉnh; Operator đọc được GET /settings/duplicate-detection. Tải một lần cho cả phiên,
// lỗi thì lần sau thử lại.
let radiusRequest: Promise<number | null> | null = null;

export const loadMergeRadius = (): Promise<number | null> => {
  radiusRequest ??= adminSettingsService
    .getDuplicateDetection()
    .then((record) => record.values.radiusMeters ?? null)
    .catch(() => {
      radiusRequest = null;
      return null;
    });
  return radiusRequest;
};

/** Ảnh bản đồ tĩnh Mapbox: ghim đỏ = sự cố gốc, ghim xanh = báo cáo (màu khớp chú thích red-700 / blue-700). */
export const staticCompareMapUrl = (
  token: string,
  parent: { lat: number; lng: number },
  report: { lat: number; lng: number },
  distanceMeters: number | null
): string | null => {
  if (!token) return null;
  const pin = (color: string, p: { lat: number; lng: number }) => `pin-s+${color}(${p.lng.toFixed(6)},${p.lat.toFixed(6)})`;
  const overlay = `${pin('b91c1c', parent)},${pin('1d4ed8', report)}`;
  // Hai điểm sát nhau: "auto" sẽ zoom quá sâu → giữ mức nhìn được cả con đường xung quanh.
  const view =
    distanceMeters != null && distanceMeters < 60
      ? `${((parent.lng + report.lng) / 2).toFixed(6)},${((parent.lat + report.lat) / 2).toFixed(6)},17`
      : 'auto';
  const padding = view === 'auto' ? '&padding=60' : '';
  return `https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/${overlay}/${view}/600x260@2x?access_token=${encodeURIComponent(token)}${padding}`;
};
