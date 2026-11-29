import i18n from '../../../i18n';
import type { CompletionReportHistoryItemDto } from '../../../types/report';

/** Tên tổ nộp báo cáo; tổ đã giải thể ghi rõ vì tên có thể đã được tổ mới dùng lại (§40–41). */
export function reportTeamLabel(report: Pick<CompletionReportHistoryItemDto, 'stationTeamName' | 'stationTeamDeleted'>) {
  if (!report.stationTeamName) return i18n.t('admin.monitoring.completion.noTeam');
  return report.stationTeamDeleted
    ? i18n.t('admin.monitoring.completion.teamDisbanded', { name: report.stationTeamName })
    : report.stationTeamName;
}

const toMs = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);
const minutesBetween = (from: number, to: number) => (Number.isFinite(from) && Number.isFinite(to) && to >= from ? (to - from) / 60000 : null);

/**
 * Thời gian xử lý của tổ, tính từ các lượt điều xe trong biên bản: tới nơi = xe tới sớm nhất − lúc điều sớm nhất;
 * ở hiện trường = xe hoàn tất muộn nhất (không có thì lúc nộp) − xe tới sớm nhất. Thiếu mốc → null.
 */
export function reportTiming(report: Pick<CompletionReportHistoryItemDto, 'units' | 'submittedAt'>): {
  travelMinutes: number | null;
  onSceneMinutes: number | null;
} {
  const earliest = (values: number[]) => (values.length ? Math.min(...values) : NaN);
  const dispatched = earliest(report.units.map((u) => toMs(u.dispatchedAt)).filter(Number.isFinite));
  const arrived = earliest(report.units.map((u) => toMs(u.arrivedAt)).filter(Number.isFinite));
  const completedList = report.units.map((u) => toMs(u.completedAt)).filter(Number.isFinite);
  const completed = completedList.length ? Math.max(...completedList) : toMs(report.submittedAt);
  return { travelMinutes: minutesBetween(dispatched, arrived), onSceneMinutes: minutesBetween(arrived, completed) };
}

/** Ảnh / video hiện trường: video mở bằng thẻ <video>, còn lại coi là ảnh. */
export const isVideoUrl = (url: string) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url);
