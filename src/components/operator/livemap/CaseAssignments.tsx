import React from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, ClipboardCheck, FileCheck2, HandHelping, Loader2, X } from 'lucide-react';
import { DispatchTeamLabel } from '../teams/DispatchTeamLabel';
import { VEHICLE_STATUS_META } from '../../../data/liveMapMeta';
import type { CrewResponseNotice, Incident } from '../../../types/incident';
import type { DispatchAssignmentResponseDto } from '../../../types/dispatch';
import type { Vehicle } from '../../../types/vehicle';
import { findVehicleAssignment, type CompletionProgress } from '../completion/completionGroups';
import { useAssignmentTeam } from '../../../hooks/useStationTeams';
import { useNow } from '../../../hooks/useNow';
import { useDispatchStore } from '../../../context/DispatchContext';
import { useTranslation } from '../../../i18n';

/*
 * Các khối của "Lực lượng theo kế hoạch" trong Chi tiết ca (Live Map). Từ 30/11 tổ đã giao không còn là một thẻ riêng:
 * mỗi dòng kế hoạch (`PlanTeamGroups` chế độ bảng) hiện thông báo đội + tổ đã giao của chức năng đó ngay trên tổ gợi ý.
 */

interface CaseResponseNoticesProps {
  notices: CrewResponseNotice[];
  onDismissNotice: (noticeId: string) => void;
}

/** Đội từ chối / không nhận lệnh: nhiều xe → một khung, mỗi xe một dòng, một nút đóng cho cả khung. */
export const CaseResponseNotices: React.FC<CaseResponseNoticesProps> = ({ notices, onDismissNotice }) => {
  const { t } = useTranslation();
  if (notices.length === 0) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <ul className="flex-1 space-y-0.5 leading-snug">
        {notices.map((notice) => (
          <li key={notice.id}>
            <strong className="font-mono-data">{notice.plate}</strong>{' '}
            {notices.length === 1
              ? (notice.kind === 'rejected' ? t('liveMap.incidentList.noticeRejected') : t('liveMap.incidentList.noticeTimeout')) +
                t('liveMap.incidentList.noticeSuffix')
              : notice.kind === 'rejected'
                ? t('liveMap.incidentList.noticeRejected')
                : t('liveMap.incidentList.noticeTimeoutShort')}
          </li>
        ))}
        {notices.length > 1 && <li className="font-semibold">{t('liveMap.incidentList.noticeAssignOther')}</li>}
      </ul>
      <button
        onClick={() => notices.forEach((notice) => onDismissNotice(notice.id))}
        aria-label={t('common.close')}
        className="shrink-0 text-red-400 hover:text-red-600"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

/** Nhãn "Tổ hỗ trợ · <trạm>" — cùng kiểu với dòng tổ gợi ý trạm khác. */
const SupportBadge: React.FC<{ station: string }> = ({ station }) => {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-0.5 px-1.5 py-px rounded bg-blue-50 border border-blue-200 text-[10px] font-bold text-blue-700">
      <HandHelping className="w-3 h-3" />
      {t('liveMap.recommend.supportUnit', { station })}
    </span>
  );
};

/**
 * §52: thời gian còn lại trước khi backend tự rút lệnh tổ chưa nhận (`acceptTimeoutMinutes` tính từ `dispatchedAt`).
 * Chữ thường nối sau "Chờ đội xác nhận", cùng màu — không thêm nhãn. Worker backend quét 30 s/lần nên hết giờ thì ghi
 * "sắp tự rút lệnh" tới khi lượt đổi trạng thái. Đồng hồ máy Operator lệch server vài giây thì số lệch theo (chỉ để ước lượng).
 */
const AckCountdown: React.FC<{ dispatchedAt: string; timeoutMinutes: number }> = ({ dispatchedAt, timeoutMinutes }) => {
  const { t } = useTranslation();
  const now = useNow(1000);
  const start = new Date(dispatchedAt).getTime();
  if (!(timeoutMinutes > 0) || !Number.isFinite(start)) return null;
  const leftSec = Math.ceil((start + timeoutMinutes * 60_000 - now) / 1000);
  const text =
    leftSec > 0
      ? t('liveMap.incidentList.ackLeft', {
          time: `${Math.floor(leftSec / 60)}:${String(leftSec % 60).padStart(2, '0')}`,
        })
      : t('liveMap.incidentList.ackExpiring');
  return (
    <span className="tabular-nums" title={t('liveMap.incidentList.ackTitle', { count: timeoutMinutes })}>
      {' · '}
      {text}
    </span>
  );
};

interface AssignedVehicleRowProps {
  incident: Incident;
  vehicle: Vehicle;
  /** Lượt điều phối của sự cố — lấy tổ được giao (§34: tổ chốt lúc phát lệnh). */
  assignments: DispatchAssignmentResponseDto[];
  cancellingVehicleId: string | null;
  onCancelVehicle: (vehicleId: string) => void;
  /** Nằm trong dòng chức năng của kế hoạch → không lặp nhãn chức năng. */
  hideFunction?: boolean;
}

/** Một tổ đã giao: tên tổ + xe + tiến độ (chờ nhận / đang tới / tại hiện trường / đã nộp), thu hồi khi chưa tới nơi. */
export const AssignedVehicleRow: React.FC<AssignedVehicleRowProps> = ({
  incident,
  vehicle,
  assignments,
  cancellingVehicleId,
  onCancelVehicle,
  hideFunction = false,
}) => {
  const { t } = useTranslation();
  const assignmentTeam = useAssignmentTeam();
  const { escalationSettings } = useDispatchStore();
  // Tổ trạm khác đi hỗ trợ: giữ nhãn trạm như lúc còn là gợi ý — Operator biết phải liên hệ trạm nào.
  const isSupport = !!incident.responsibleStationId && vehicle.stationId !== incident.responsibleStationId;
  const statusMeta = VEHICLE_STATUS_META[vehicle.status];
  const hasReported = incident.reportedVehicleIds.includes(vehicle.id);
  const canRecall = !hasReported && !!vehicle.assignmentId && vehicle.status !== 'on_scene';
  const currAssignment = findVehicleAssignment(assignments, vehicle.id, vehicle.assignmentId);
  const isSelf = currAssignment?.isSelfDispatched;
  const team = assignmentTeam(vehicle.id, currAssignment);
  const progressEl = (
    <>
      {' · '}
      {hasReported ? (
        <span className="inline-flex items-center gap-0.5 text-emerald-600 font-semibold">
          <FileCheck2 className="w-2.5 h-2.5" />
          {t('liveMap.incidentList.reported')}
        </span>
      ) : (
        <span style={{ color: statusMeta.color }} className="font-semibold">
          {isSelf ? t('incidents.selfDispatch.vehicleStatus') : t(`enums.vehicleStatus.${vehicle.status}`)}
          {currAssignment?.status === 'Dispatched' && !isSelf && (
            <AckCountdown
              dispatchedAt={currAssignment.dispatchedAt}
              timeoutMinutes={escalationSettings.acceptTimeoutMinutes}
            />
          )}
        </span>
      )}
      {!hasReported &&
        vehicle.etaMinutes !== null &&
        vehicle.status !== 'awaiting_ack' &&
        t('liveMap.incidentList.eta', { count: vehicle.etaMinutes })}
    </>
  );
  return (
    <div className="flex items-center justify-between gap-1.5 bg-slate-50 border border-slate-100 rounded-lg px-2.5 py-1.5">
      {team?.team ? (
        <div className="min-w-0 space-y-0.5">
          {isSupport && <SupportBadge station={vehicle.stationName} />}
          <DispatchTeamLabel
            team={team.team}
            name={team.name}
            vehicle={vehicle}
            detail={progressEl}
            showMembers
            hideFunction={hideFunction}
          />
        </div>
      ) : team ? (
        // Tổ trạm khác đi hỗ trợ (không xem được thành viên) → nhãn trạm + tên tổ + biển số.
        <div className="min-w-0 space-y-0.5">
          {isSupport && <SupportBadge station={vehicle.stationName} />}
          <p className="text-[13px] font-bold text-slate-900 truncate">{team.name}</p>
          <p className="text-[11px] text-slate-500 truncate">
            <span className="font-mono-data">{vehicle.plate}</span>
            {progressEl}
          </p>
        </div>
      ) : (
        <div className="min-w-0">
          <p className="text-xs font-bold text-amber-700 truncate">{t('liveMap.incidentList.vehicleNoTeam')}</p>
          <p className="text-[11px] text-slate-500 truncate">
            <span className="font-mono-data">{vehicle.plate}</span>
            {progressEl}
          </p>
        </div>
      )}
      {canRecall && (
        <button
          onClick={() => onCancelVehicle(vehicle.id)}
          disabled={!!cancellingVehicleId}
          title={t('liveMap.incidentList.recallTitle')}
          aria-label={t('liveMap.incidentList.recallTitle')}
          className="p-1 rounded text-slate-300 hover:text-red-500 hover:bg-red-50 shrink-0 disabled:opacity-40"
        >
          {cancellingVehicleId === vehicle.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
        </button>
      )}
    </div>
  );
};

interface CaseCompletionRowProps {
  incident: Incident;
  /** §26.2: số tổ đã ký nghiệm thu / tổng số tổ đang giao (null = chưa giao xe). */
  completion: CompletionProgress | null;
  onOpenCompletion: () => void;
}

/** Dòng gọn dưới bảng lực lượng: ca đã đóng, hoặc tiến độ nghiệm thu (bấm → màn Nghiệm thu). */
export const CaseCompletionRow: React.FC<CaseCompletionRowProps> = ({ incident, completion, onOpenCompletion }) => {
  const { t } = useTranslation();
  if (incident.status === 'completed') {
    return (
      <div className="case-card flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="w-4 h-4" />
        {t('liveMap.incidentList.closed', { count: incident.reportedVehicleIds.length })}
      </div>
    );
  }
  if (!completion || completion.total === 0) return null;
  const done = completion.done === completion.total;
  return (
    <button
      onClick={onOpenCompletion}
      className={`case-card w-full flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-semibold transition-colors ${
        done
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      <ClipboardCheck className="w-4 h-4 shrink-0" />
      <span className="flex-1 text-left">{t('incidents.completion.progress', { ...completion })}</span>
      <ChevronRight className="w-4 h-4 shrink-0 opacity-60" />
    </button>
  );
};
