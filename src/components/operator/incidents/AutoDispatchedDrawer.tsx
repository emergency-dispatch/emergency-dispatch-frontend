import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, ChevronDown, FileCheck2, History, Map as MapIcon, MapPin, X } from 'lucide-react';
import { AutoDispatchNotice } from './AutoDispatchInfo';
import { AiProbabilitiesPanel } from './AiProbabilitiesPanel';
import { AiVotesPanel } from './AiVotesPanel';
import { IncidentAuditTimeline } from './IncidentAuditTimeline';
import { IncidentMediaGallery } from './IncidentMediaGallery';
import { SeverityBadge } from './SeverityBadge';
import { DispatchPlanHint } from '../livemap/DispatchPlanHint';
import { ASSIGNMENT_VEHICLE_STATUS } from '../completion/completionGroups';
import { INCIDENT_CATEGORY_META } from '../../../data/incidentMock';
import { VEHICLE_STATUS_META } from '../../../data/liveMapMeta';
import { useDispatchStore } from '../../../context/DispatchContext';
import { useAssignmentTeam } from '../../../hooks/useStationTeams';
import { usePlanProgress } from '../../../hooks/usePlanProgress';
import { assignmentPlateLabel, type DispatchAssignmentResponseDto } from '../../../types/dispatch';
import type { Incident } from '../../../types/incident';
import { useTranslation } from '../../../i18n';
import { IncidentCode } from './IncidentCode';
import { QUEUE_DRAWER_WIDTH } from './queueDrawerWidth';


interface AutoDispatchedDrawerProps {
  incident: Incident;
  onClose: () => void;
  /** Đổi mức độ / thu hồi / giao thêm tổ / hủy ca làm trên Live Map (Chi tiết ca). */
  onOpenLiveMap: (incidentId: string) => void;
}

/**
 * §31.E: xem nhanh ca AI đã tự điều phối (tab "AI đã điều phối" của Hàng đợi) — CHỈ XEM, không giữ ca (khóa mềm).
 * Thấy AI sai hoặc cần thêm tổ → "Mở trên Live Map" để thao tác ở một chỗ duy nhất.
 * Màn rộng (xl): hai cột không cần cuộn — trái là cái người dân gửi (ảnh + tóm tắt AI), phải là việc hệ thống đã làm
 * (quyết định + phiếu AI, tổ đã giao, lịch sử). Màn hẹp: một cột, quyết định AI + tổ lên trước.
 */
export const AutoDispatchedDrawer: React.FC<AutoDispatchedDrawerProps> = ({ incident, onClose, onOpenLiveMap }) => {
  const { t } = useTranslation();
  const { assignmentsByIncident, incidentKindLabel, vehicleLimitFor } = useDispatchStore();
  const planProgress = usePlanProgress();
  // Lịch sử xử lý thu gọn sẵn, bấm tiêu đề để mở / đóng.
  const [historyOpen, setHistoryOpen] = useState(false);
  const category = INCIDENT_CATEGORY_META[incident.category];
  const CategoryIcon = category.icon;
  const assignments = assignmentsByIncident.get(incident.id) ?? [];
  const activeCount = incident.assignedVehicleIds.length - incident.reportedVehicleIds.length;
  // Ca còn mở mà không tổ nào đang xử lý (tổ cuối từ chối / không nhận lệnh / bị thu hồi — backend không tự đóng ca).
  const noActiveTeam = incident.status === 'approved' && activeCount <= 0;
  // Một cảnh báo về tổ, đặt ngay trên danh sách tổ: hết tổ đang xử lý (nặng hơn) hoặc còn thiếu tổ theo kế hoạch.
  const teamWarning = noActiveTeam
    ? t(`incidents.autoDispatched.noActiveTeam.${lastTeamOutcome(assignments)}`)
    : incident.status === 'approved' && planProgress(incident).missing.length > 0
      ? t('incidents.autoDispatch.partialShort')
      : null;
  // Khối AI đã điều xe ghi sẵn số phiếu → bảng phiếu gắn liền bên dưới, bỏ tiêu đề lặp. Khối "bỏ qua" không có số phiếu.
  const votesAttached = incident.autoDispatch?.state === 'Dispatched' && !!incident.aiVotes;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-[1400]" onClick={onClose} />
      <aside
        aria-label={t('incidents.autoDispatched.drawerLabel')}
        className={`fixed top-0 right-0 h-full ${QUEUE_DRAWER_WIDTH} bg-white border-l border-slate-200 z-[1401] flex flex-col shadow-2xl shadow-slate-900/20 animate-drawer-in`}
      >
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-semibold" style={{ color: category.color }}>
                  <CategoryIcon className="w-3.5 h-3.5 shrink-0" />
                  {incidentKindLabel(incident)}
                </span>
                <SeverityBadge severity={incident.severity} unclassified={incident.aiUnclassified} />
                <IncidentCode code={incident.code} className="text-slate-500" />
              </div>
              <h2 className="mt-1.5 text-lg font-bold text-slate-900 leading-snug">{incident.title}</h2>
              <p className="mt-0.5 flex items-start gap-1.5 text-xs text-slate-500">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
                <span className="break-words">{incident.area}</span>
              </p>
            </div>
            <button
              onClick={() => onOpenLiveMap(incident.id)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-red-500"
            >
              <MapIcon className="w-4 h-4" />
              {t('incidents.queue.openOnMap')}
            </button>
            <button
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col xl:grid xl:grid-cols-2 xl:overflow-hidden">
          {/* Trái: cái người dân gửi — ảnh và lời AI tả ảnh đứng cạnh nhau. */}
          <div className="order-2 xl:order-none p-5 space-y-4 xl:min-h-0 xl:overflow-y-auto xl:border-r xl:border-slate-200">
            {incident.media.length > 0 && (
              <IncidentMediaGallery key={incident.id} media={incident.media} title={incident.title} tall />
            )}
            {incident.aiSummary && (
              <section className="space-y-1">
                <h3 className="text-[13px] font-semibold text-slate-700">{t('incidents.autoDispatched.aiSummary')}</h3>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{incident.aiSummary}</p>
              </section>
            )}
          </div>

          {/* Phải: việc hệ thống đã làm. */}
          <div className="order-1 xl:order-none p-5 space-y-5 xl:min-h-0 xl:overflow-y-auto">
            {/* Quyết định của AI: khối điều xe (độ tin cậy, ngưỡng, số phiếu) + phiếu từng AI gắn liền bên dưới. */}
            <div>
              <AutoDispatchNotice
                incident={incident}
                showTally
                hidePartial
                className={votesAttached ? 'rounded-b-none' : ''}
              />
              <AiVotesPanel
                votes={incident.aiVotes}
                distributions={incident.aiModelProbabilities}
                hideHeader={votesAttached}
                className={votesAttached ? 'rounded-t-none border-t-0 border-indigo-200' : 'mt-3'}
              />
              {/* Có phiếu → % đã gộp vào từng dòng phiếu. */}
              {!incident.aiVotes &&
                incident.aiModelProbabilities.length > 0 && (
                  <AiProbabilitiesPanel
                    distributions={incident.aiModelProbabilities}
                    className="mt-3"
                  />
                )}
            </div>

            <section className="space-y-2">
              <h3 className="text-[13px] font-semibold text-slate-700">
                {t('incidents.autoDispatched.teams', { count: Math.max(0, activeCount) })}
              </h3>
              {teamWarning && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-px" />
                  <span>{teamWarning}</span>
                </div>
              )}
              <DispatchPlanHint limit={vehicleLimitFor(incident)} />
              {assignments.length === 0 ? (
                <p className="text-sm text-slate-400">{t('incidents.dispatchStep.noneAssigned')}</p>
              ) : (
                <ul className="divide-y divide-slate-100 border-y border-slate-100">
                  {assignments.map((a) => (
                    <AssignmentRow key={a.id} assignment={a} />
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setHistoryOpen((open) => !open)}
                aria-expanded={historyOpen}
                className="w-full flex items-center gap-1.5 px-3 py-2.5 text-[13px] font-semibold text-slate-700 rounded-lg hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
              >
                <History className="w-4 h-4 text-slate-400" />
                {t('liveMap.recommend.history')}
                <ChevronDown
                  className={`ml-auto w-4 h-4 text-slate-400 transition-transform ${historyOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {historyOpen && (
                <div className="px-3 pb-3">
                  <IncidentAuditTimeline incidentId={incident.id} />
                </div>
              )}
            </section>
          </div>
        </div>
      </aside>
    </>
  );
};

/** Lý do tổ cuối không còn xử lý ca, theo lượt kết thúc gần nhất (lượt thu hồi không có mốc giờ riêng → lấy lúc phát lệnh). */
function lastTeamOutcome(assignments: DispatchAssignmentResponseDto[]): 'noResponse' | 'rejected' | 'recalled' | 'none' {
  const last = assignments
    .filter((a) => a.status === 'Rejected' || a.status === 'Cancelled')
    .sort((a, b) => Date.parse(b.rejectedAt ?? b.dispatchedAt) - Date.parse(a.rejectedAt ?? a.dispatchedAt))[0];
  if (!last) return 'none';
  if (last.status === 'Cancelled') return 'recalled';
  return last.rejectionReason === 'NoResponse' ? 'noResponse' : 'rejected';
}

/** Một lượt điều xe: tổ (chốt lúc phát lệnh) + xe + trạng thái. */
const AssignmentRow: React.FC<{ assignment: DispatchAssignmentResponseDto }> = ({ assignment }) => {
  const { t } = useTranslation();
  const { unitTypeLabel } = useDispatchStore();
  const team = useAssignmentTeam()(assignment.rescueUnitId, assignment);
  const vehicleStatus = ASSIGNMENT_VEHICLE_STATUS[assignment.status];
  const plate = assignmentPlateLabel(assignment);
  const unitType = assignment.rescueUnit?.unitType;

  let statusEl: React.ReactNode;
  if (vehicleStatus) {
    statusEl = (
      <span className="inline-flex items-center gap-1 font-semibold" style={{ color: VEHICLE_STATUS_META[vehicleStatus].color }}>
        <span className="w-2 h-2 rounded-full" style={{ background: VEHICLE_STATUS_META[vehicleStatus].color }} />
        {t(`enums.vehicleStatus.${vehicleStatus}`)}
      </span>
    );
  } else if (assignment.status === 'Completed') {
    statusEl = (
      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
        <FileCheck2 className="w-3.5 h-3.5" />
        {t('liveMap.incidentList.reported')}
      </span>
    );
  } else {
    // Cancelled (thu hồi) / Rejected (đội từ chối).
    statusEl = (
      <span className="inline-flex items-center gap-1 font-semibold text-slate-400">
        <Ban className="w-3.5 h-3.5" />
        {assignment.status === 'Cancelled'
          ? t('incidents.autoDispatched.recalled')
          : assignment.rejectionReason === 'NoResponse'
            ? t('incidents.autoDispatched.noResponse')
            : t('incidents.autoDispatched.rejected')}
      </span>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900 truncate">
          {team?.name ?? t('liveMap.incidentList.vehicleNoTeam')}
          {assignment.isSelfDispatched && (
            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              {t('incidents.selfDispatch.badge')}
            </span>
          )}
        </p>
        <p className="text-xs text-slate-500 truncate">
          <span className="font-mono-data">{plate}</span>
          {unitType && ` · ${unitTypeLabel(unitType)}`}
        </p>
      </div>
      <span className="shrink-0 text-xs">{statusEl}</span>
    </li>
  );
};
