import i18n, { dateLocale } from '../i18n';
import type { RescueUnitResponseDto } from '../types/rescueUnit';

/**
 * BR-27: xe hồi sức (CoolDown) sau khi tổ nộp nghiệm thu; số phút do Admin cấu hình (`recoveryMinutes` trong
 * /settings/dispatch, mặc định 5). Backend tự chuyển về Sẵn sàng (job quét 30 s) khi hết `coolDownUntil`.
 */
export interface CoolDownInfo {
  /** Thời điểm hết hồi sức (ms). */
  until: number;
  /**
   * true = ước lượng (`updatedAt` lúc chuyển sang Hồi sức + số phút cấu hình): API danh sách xe chưa trả `coolDownUntil`,
   * chỉ sự kiện realtime `ReceiveRescueUnitStatus` có giờ chính xác.
   */
  estimated: boolean;
}

export function coolDownInfo(
  unit: Pick<RescueUnitResponseDto, 'status' | 'coolDownUntil' | 'updatedAt' | 'lastLocationUpdateAt'>,
  recoveryMinutes?: number | null
): CoolDownInfo | null {
  if (unit.status !== 'CoolDown') return null;
  const exact = unit.coolDownUntil ? Date.parse(unit.coolDownUntil) : NaN;
  if (Number.isFinite(exact)) return { until: exact, estimated: false };
  // Mốc bắt đầu hồi sức: API danh sách xe không trả `updatedAt` (MapToDto bỏ trống) → dùng `lastLocationUpdateAt`:
  // lúc nghiệm thu backend đặt xe về trạm (ReturnToStationAsync) và ghi mốc này đúng thời điểm chuyển sang Hồi sức.
  const sinceIso = unit.updatedAt ?? unit.lastLocationUpdateAt;
  const since = sinceIso ? Date.parse(sinceIso) : NaN;
  if (!Number.isFinite(since) || !recoveryMinutes || recoveryMinutes <= 0) return null;
  return { until: since + recoveryMinutes * 60_000, estimated: true };
}

/** "còn 3 phút" / "sắp xong" (đã quá giờ, chờ backend chuyển về Sẵn sàng). */
export function coolDownRemainingText(info: CoolDownInfo, now: number): string {
  const minutes = Math.ceil((info.until - now) / 60_000);
  return minutes > 0
    ? i18n.t('vehicles.coolDown.remaining', { count: minutes })
    : i18n.t('vehicles.coolDown.almostDone');
}

/** Tooltip: giờ sẵn sàng lại + số phút hồi sức đang cấu hình (nếu biết). */
export function coolDownTitle(info: CoolDownInfo, recoveryMinutes?: number | null): string {
  const time = new Date(info.until).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
  const readyAt = i18n.t(info.estimated ? 'vehicles.coolDown.readyAround' : 'vehicles.coolDown.readyAt', { time });
  return recoveryMinutes && recoveryMinutes > 0
    ? `${readyAt}. ${i18n.t('vehicles.coolDown.configured', { minutes: recoveryMinutes })}`
    : readyAt;
}
