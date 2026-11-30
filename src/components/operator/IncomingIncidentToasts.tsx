import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Phone,
  User,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { INCIDENT_CATEGORY_META } from '../../data/incidentMock';
import { SeverityBadge } from './incidents/SeverityBadge';
import type { AutoDispatchVerdict } from './incidents/autoDispatchVerdict';
import { formatWaitTime, useIncomingTriage, type IncomingTriageItem } from './incidents/incomingTriage';
import { AiProgressStrip, HandoverReasonBox } from './incidents/AutoDispatchInfo';
import { useNow } from '../../hooks/useNow';
import { useDispatchStore, type IncomingTransferNote } from '../../context/DispatchContext';
import type { Incident } from '../../types/incident';
import { useTranslation } from '../../i18n';
import { INCIDENT_QUEUE_PATH } from '../../data/dashboardMock';
import { IncidentCode } from './incidents/IncidentCode';
import { staffAudioService } from '../../services/staffAudioService';


interface ModalProps {
  incident: Incident;
  /** manual = luồng cũ (AI tự điều phối tắt / ca chuyển trạm); handover = AI chuyển ca cho người. */
  verdict: Extract<AutoDispatchVerdict, { phase: 'manual' | 'handover' }>;
  /** Ngưỡng tự điều phối (%), null = chưa có cài đặt. */
  threshold: number | null;
  /** Có khi sự cố được trạm khác chuyển tới. */
  transfer?: IncomingTransferNote;
  onDismiss: () => void;
  onReview: () => void;
}

const IncidentModal: React.FC<ModalProps> = ({ incident, verdict, threshold, transfer, onDismiss, onReview }) => {
  const { t } = useTranslation();
  const { incidentKindLabel } = useDispatchStore();
  const handover = verdict.phase === 'handover';
  // Thời gian chờ kể từ lúc backend nhận SOS, đếm từng giây.
  const now = useNow(1000);
  const waitSeconds = Math.max(0, Math.floor((now - new Date(incident.createdAt).getTime()) / 1000));
  const category = INCIDENT_CATEGORY_META[incident.category];
  const CategoryIcon = category.icon;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => { if (e.target === e.currentTarget) onDismiss(); }}
    >
      <div className="relative w-full max-w-lg bg-white border-2 border-red-600 rounded-2xl shadow-2xl overflow-hidden text-slate-900 flex flex-col max-h-[90vh]">

        {/* Header đỏ */}
        <div className="relative bg-red-600 px-5 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-xl">
              <BellRing className="w-5 h-5 text-white animate-bounce" />
            </div>
            <div>
              <div className="text-[10px] font-mono-data uppercase tracking-widest text-red-100 font-bold">
                {transfer
                  ? t('layout.incomingIncident.transferredKicker')
                  : handover
                    ? t('layout.incomingIncident.handoverKicker')
                    : t('layout.incomingIncident.kicker')}
              </div>
              <h2 className="text-base font-black text-white leading-tight">
                {handover ? t('layout.incomingIncident.handoverTitle') : t('layout.incomingIncident.title')}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onDismiss}
              className="p-1.5 rounded-lg bg-black/20 hover:bg-black/30 transition-all"
              aria-label={t('common.close')}
            >
              <X className="w-4 h-4 text-white" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {handover && <AiProgressStrip phase="handover" />}

          {/* Mức độ + loại */}
          <div className="flex items-center flex-wrap gap-2">
            {/* AI chưa xong → chưa có cấp độ, chỉ hiện "AI đang phân tích…" bên dưới. */}
            {!incident.aiPending && (
              <SeverityBadge severity={incident.severity} unclassified={incident.aiUnclassified} />
            )}
            <span className="inline-flex items-center gap-1 text-xs font-bold" style={{ color: category.color }}>
              <CategoryIcon className="w-3.5 h-3.5" />
              {incidentKindLabel(incident)}
            </span>
            {incident.aiPending && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                <Loader2 className="w-3 h-3 animate-spin" />
                {t('layout.incomingIncident.aiAnalyzing')}
              </span>
            )}
          </div>

          {verdict.phase === 'handover' && (
            <HandoverReasonBox incident={incident} reason={verdict.reason} threshold={threshold} />
          )}

          {/* Chuyển từ trạm khác: trạm gửi, người chuyển, lý do */}
          {transfer && (
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex items-start gap-2.5 text-xs">
              <ArrowRightLeft className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold text-slate-900">
                  {t('layout.incomingIncident.transferredFrom', {
                    station: transfer.fromStationName ?? t('layout.operatorAlerts.otherStation'),
                    by: transfer.transferredByName
                      ? t('layout.operatorAlerts.transferredBy', { name: transfer.transferredByName })
                      : '',
                  })}
                </p>
                <p className="text-slate-600 break-words">
                  {t('layout.incomingIncident.transferReason', { reason: transfer.reason })}
                </p>
              </div>
            </div>
          )}

          {/* Tiêu đề + mô tả */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <h3 className="text-base font-bold text-slate-900">{incident.title}</h3>
            <IncidentCode code={incident.code} className="block text-[11px] font-semibold text-slate-500" />
            {incident.description && (
              <p className="text-xs text-slate-600 leading-relaxed">{incident.description}</p>
            )}
          </div>

          {/* Thông tin địa điểm + thời gian */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono-data uppercase font-bold text-slate-400">
                <MapPin className="w-3.5 h-3.5 text-red-600" />
                {t('layout.incomingIncident.location')}
              </div>
              <p className="text-xs font-semibold text-slate-900 leading-snug">{incident.area}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono-data uppercase font-bold text-slate-400">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                {t('layout.incomingIncident.waitTime')}
              </div>
              <p className="text-sm font-black text-slate-900 font-mono-data">
                {formatWaitTime(waitSeconds)}
              </p>
            </div>
          </div>

          {/* Người báo */}
          {(incident.reporterName || incident.reporterPhone) && (
            <div className="p-3.5 rounded-xl bg-red-50/60 border border-red-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              {incident.reporterName && (
                <div className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-slate-600">{t('layout.incomingIncident.reporter')} <strong className="text-slate-900">{incident.reporterName}</strong></span>
                </div>
              )}
              {incident.reporterPhone && incident.reporterPhone !== '—' && (
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-red-600" />
                  <a href={`tel:${incident.reporterPhone}`} className="text-red-600 font-mono-data font-bold hover:underline">
                    {incident.reporterPhone}
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="px-5 pb-5 pt-2 flex gap-3">
          <button
            onClick={onDismiss}
            className="flex-1 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold flex items-center justify-center gap-2 transition-all"
          >
            <X className="w-4 h-4 text-slate-400" />
            {t('layout.incomingIncident.skip')}
          </button>
          <button
            onClick={onReview}
            className="flex-[2] py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-md shadow-red-600/20 active:scale-95"
          >
            <CheckCircle2 className="w-5 h-5 animate-pulse" />
            {t('layout.incomingIncident.verifyNow')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

/**
 * Tin báo mới từ người dân (§31.E — AI tự điều phối là luồng chính):
 * - AI đang phân tích / đang điều phối → dải AI trên thanh trên cùng (`AiLane`) + tab "AI đang phân tích" của Hàng đợi;
 *   không chặn màn hình, không giữ ca;
 * - AI chuyển cho người (hoặc tự điều phối đang tắt, ca chuyển trạm) → modal giữa màn hình, kèm lý do;
 * - AI đã điều phối → sự cố rời khỏi danh sách chờ duyệt, thông báo "AI đã điều phối" do OperatorAlerts hiện.
 * Modal hiện từng tin một (FIFO).
 */
export const IncomingIncidentToasts: React.FC = () => {
  const { dismissIncomingIncident, incomingTransferNotes, autoDispatchSettings } = useDispatchStore();
  const navigate = useNavigate();
  const { items } = useIncomingTriage();

  const human = items.find(
    (item): item is IncomingTriageItem & { verdict: Extract<AutoDispatchVerdict, { phase: 'manual' | 'handover' }> } =>
      item.verdict.phase === 'manual' || item.verdict.phase === 'handover'
  );
  const threshold = autoDispatchSettings ? Math.round(autoDispatchSettings.minConfidence * 100) : null;

  // Bíp lúc tin tới chỉ báo "AI đang phân tích"; AI chuyển ca cho người có khi sau đó vài chục giây → bíp lại một lần
  // cho mỗi ca khi modal "Cần bạn xử lý" hiện (ca `manual` đã bíp lúc tới, cùng thời điểm modal hiện).
  const soundedHandoverIds = useRef(new Set<string>());
  const handoverId = human?.verdict.phase === 'handover' ? human.incident.id : null;
  useEffect(() => {
    if (!handoverId || soundedHandoverIds.current.has(handoverId)) return;
    soundedHandoverIds.current.add(handoverId);
    staffAudioService.playPriorityBeep();
  }, [handoverId]);

  if (!human) return null;
  return (
    <IncidentModal
      key={human.incident.id}
      incident={human.incident}
      verdict={human.verdict}
      threshold={threshold}
      transfer={incomingTransferNotes.get(human.incident.id)}
      onDismiss={() => dismissIncomingIncident(human.incident.id)}
      onReview={() => {
        dismissIncomingIncident(human.incident.id);
        navigate(INCIDENT_QUEUE_PATH, { state: { openIncidentId: human.incident.id } });
      }}
    />
  );
};
