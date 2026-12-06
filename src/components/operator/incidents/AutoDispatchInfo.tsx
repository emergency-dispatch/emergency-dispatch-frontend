import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Bot, BotOff, ExternalLink, Loader2 } from 'lucide-react';
import { useDispatchStore } from '../../../context/DispatchContext';
import type { Incident } from '../../../types/incident';
import { aiVoteTally } from '../../../types/aiVote';
import { useNow } from '../../../hooks/useNow';
import { autoDispatchVerdictAt, thresholdChangedSinceAi, type HandoverReason } from './autoDispatchVerdict';
import { useHandoverReasonText } from './useHandoverReasonText';
import { useTranslation } from '../../../i18n';
import { useAiHandedBack, type AiHandedBackIncident } from './aiHandedBack';

type AutoDispatchIncident = AiHandedBackIncident & Pick<Incident, 'confidenceScore'>;

/**
 * §31.E: nhãn ngắn trên danh sách ca. Dispatched: "AI tự điều phối · 93%"; Skipped: "AI bỏ qua".
 * Không áp dụng → không hiện gì.
 */
export const AutoDispatchBadge: React.FC<{ incident: AutoDispatchIncident }> = ({ incident }) => {
  const { t } = useTranslation();
  const isHandedBack = useAiHandedBack();
  const auto = incident.autoDispatch;
  if (!auto) return null;
  // Tổ AI điều không nhận lệnh, ca đã về 0 tổ → "tổ không nhận" thay cho "chưa đủ tổ" (đã không còn tổ nào).
  const handedBack = isHandedBack(incident);
  const dispatched = auto.state === 'Dispatched';
  const Icon = dispatched ? Bot : BotOff;
  return (
    <span
      title={auto.note ?? undefined}
      className={`inline-flex items-center gap-1 px-1.5 py-px rounded border text-[10px] font-bold shrink-0 ${
        dispatched ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-amber-50 border-amber-200 text-amber-800'
      }`}
    >
      <Icon className="w-3 h-3" />
      {dispatched
        ? t('incidents.autoDispatch.badgeDispatched', { confidence: incident.confidenceScore })
        : t('incidents.autoDispatch.badgeSkipped')}
      {auto.suspectedDuplicateOfId && <span aria-hidden>·</span>}
      {auto.suspectedDuplicateOfId && t('incidents.autoDispatch.badgeDuplicate')}
      {/* §35: AI điều chưa đủ số tổ theo kế hoạch */}
      {(handedBack || auto.partial) && <span aria-hidden>·</span>}
      {handedBack ? (
        <span title={t('incidents.autoDispatch.handedBack')}>{t('incidents.autoDispatch.badgeHandedBack')}</span>
      ) : (
        auto.partial && <span title={t('incidents.autoDispatch.badgePartialTitle')}>{t('incidents.autoDispatch.badgePartial')}</span>
      )}
    </span>
  );
};

/**
 * Thanh độ tin cậy kèm vạch ngưỡng tự điều phối: Operator thấy ngay còn thiếu (hoặc vượt) bao nhiêu.
 * `measured = false` (chỉ ước lượng) → thanh nét đứt, không tô — con số không dùng để tự điều phối.
 */
export const ConfidenceThresholdBar: React.FC<{
  confidence: number;
  threshold: number;
  measured: boolean | null;
  tone: 'amber' | 'indigo';
}> = ({ confidence, threshold, measured, tone }) => {
  const { t } = useTranslation();
  const label =
    measured === false
      ? t('incidents.autoDispatch.notMeasured')
      : t('incidents.autoDispatch.confidenceVsThreshold', { confidence, threshold });
  const fill = tone === 'amber' ? 'bg-amber-600' : 'bg-indigo-600';
  const track = tone === 'amber' ? 'bg-amber-200' : 'bg-indigo-100';
  return (
    <div className="space-y-1">
      <div
        role="img"
        aria-label={label}
        className={`relative h-1.5 rounded-full ${
          measured === false ? 'border border-dashed border-slate-400 bg-transparent' : track
        }`}
      >
        {measured !== false && (
          <div
            className={`absolute inset-y-0 left-0 rounded-full ${fill}`}
            style={{ width: `${Math.min(100, Math.max(0, confidence))}%` }}
          />
        )}
        <div className="absolute -top-1 -bottom-1 w-0.5 bg-slate-800" style={{ left: `${threshold}%` }} />
      </div>
      <p className="text-[10px] opacity-80">{label}</p>
    </div>
  );
};

type StripPhase = 'analyzing' | 'deciding' | 'handover';

/**
 * Dải tiến trình của tin báo: Đã nhận → AI phân tích → Tự điều phối / Chuyển cho bạn. Màu chàm = việc AI đang làm,
 * đỏ = tới lượt người. Dùng chung cho thẻ AI, modal tin báo mới và drawer thẩm định để thấy cùng một ca đi tới đâu.
 */
export const AiProgressStrip: React.FC<{ phase: StripPhase }> = ({ phase }) => {
  const { t } = useTranslation();
  const steps: { label: string; state: 'done' | 'active' | 'todo' | 'handover' }[] = [
    { label: t('layout.incomingIncident.strip.received'), state: 'done' },
    { label: t('layout.incomingIncident.strip.analyzing'), state: phase === 'analyzing' ? 'active' : 'done' },
    {
      label:
        phase === 'handover'
          ? t('layout.incomingIncident.strip.handover')
          : t('layout.incomingIncident.strip.dispatching'),
      state: phase === 'analyzing' ? 'todo' : phase === 'deciding' ? 'active' : 'handover',
    },
  ];
  return (
    <ol aria-label={t('layout.incomingIncident.strip.label')} className="flex items-center gap-1.5 text-[10px] font-semibold">
      {steps.map((step, index) => (
        <li key={step.label} className="flex items-center gap-1.5 min-w-0">
          {index > 0 && (
            <span aria-hidden className={`h-px w-3 sm:w-5 shrink-0 ${step.state === 'todo' ? 'bg-slate-300' : 'bg-indigo-300'}`} />
          )}
          {step.state === 'handover' ? (
            <span aria-hidden className="w-2 h-2 rotate-45 shrink-0 bg-red-600" />
          ) : (
            <span
              aria-hidden
              className={`w-2 h-2 rounded-full shrink-0 ${
                step.state === 'done'
                  ? 'bg-indigo-600'
                  : step.state === 'active'
                    ? 'bg-indigo-500 ring-2 ring-indigo-200 motion-safe:animate-pulse'
                    : 'bg-slate-300'
              }`}
            />
          )}
          <span
            aria-current={step.state === 'active' || step.state === 'handover' ? 'step' : undefined}
            className={`truncate ${
              step.state === 'handover'
                ? 'text-red-700 font-bold'
                : step.state === 'active'
                  ? 'text-indigo-700'
                  : 'text-slate-500'
            }`}
          >
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  );
};

interface HandoverReasonBoxProps {
  incident: Incident;
  reason: HandoverReason;
  /** Ngưỡng tự điều phối (%), null = chưa có cài đặt. */
  threshold: number | null;
  /** Mặc định "Vì sao AI không tự điều phối". */
  title?: string;
  /** Dải tiến trình ở đầu khối (drawer thẩm định). */
  showStrip?: boolean;
  /** Dòng hướng dẫn cuối khối. */
  hint?: string;
  className?: string;
}

/** Khối vàng giải thích vì sao AI chuyển ca cho người (modal tin báo mới, drawer thẩm định). */
export const HandoverReasonBox: React.FC<HandoverReasonBoxProps> = ({
  incident,
  reason,
  threshold,
  title,
  showStrip = false,
  hint,
  className = '',
}) => {
  const { t } = useTranslation();
  const text = useHandoverReasonText()(incident, reason, threshold);
  // Thanh % chỉ có nghĩa khi lý do nằm ở độ tin cậy.
  // Ngưỡng đã đổi sau khi AI chấm → thanh so với ngưỡng hiện tại sẽ mâu thuẫn với câu lý do.
  const showBar =
    threshold !== null &&
    (reason === 'belowThreshold' || reason === 'confidenceNotMeasured') &&
    !thresholdChangedSinceAi(incident, reason, threshold);
  return (
    <div className={`p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2 text-amber-900 ${className}`}>
      <p className="flex items-center gap-1.5 text-xs font-bold">
        <BotOff className="w-4 h-4 shrink-0" />
        {title ?? t('layout.incomingIncident.reasonTitle')}
      </p>
      {showStrip && <AiProgressStrip phase="handover" />}
      <p className="text-xs leading-relaxed">{text}</p>
      {showBar && (
        <ConfidenceThresholdBar
          confidence={incident.confidenceScore}
          threshold={threshold}
          measured={incident.confidenceMeasured}
          tone="amber"
        />
      )}
      {hint && <p className="text-[11px] opacity-80">{hint}</p>}
    </div>
  );
};

/**
 * §31.E: khối kết quả AI tự điều phối (Chi tiết ca, Hồ sơ ca, xem nhanh ở Hàng đợi).
 * - Đã điều: gọn 2 dòng — tiêu đề + % tin cậy góc phải; dòng phụ "N/3 AI đồng ý · ngưỡng X%"; dòng vàng khi điều chưa đủ tổ.
 *   Câu đầy đủ của backend (autoDispatchNote) để trong tooltip.
 * - Bỏ qua: lý do của backend + hướng dẫn; cờ "Nghi trùng với sự cố …" bấm mở sự cố kia trên Live Map.
 */
export const AutoDispatchNotice: React.FC<{
  incident: Incident;
  /** Dòng "3 AI bỏ phiếu: 2/3 đồng ý" — nơi không có chỗ cho bảng phiếu (panel ca Live Map). */
  showTally?: boolean;
  /** Drawer thẩm định: bỏ các câu hướng dẫn (đưa vào tooltip) cho khối gọn. */
  compact?: boolean;
  /** Bỏ dòng "chưa đủ tổ" khi nơi hiển thị đã báo thiếu tổ ở phần danh sách tổ (drawer ca AI đã điều phối). */
  hidePartial?: boolean;
  className?: string;
}> = ({
  incident,
  showTally = false,
  compact = false,
  hidePartial = false,
  className = '',
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { incidents, autoDispatchSettings } = useDispatchStore();
  const isHandedBack = useAiHandedBack();
  const auto = incident.autoDispatch;
  if (!auto) return null;
  const handedBack = isHandedBack(incident);
  const dispatched = auto.state === 'Dispatched';
  const Icon = dispatched ? Bot : BotOff;
  const duplicateId = auto.suspectedDuplicateOfId;
  const duplicate = duplicateId ? incidents.find((i) => i.id === duplicateId) : undefined;
  // Sự cố kia có thể không thuộc trạm mình / đã đóng → hiện mã ngắn.
  const duplicateLabel = duplicate?.title ?? (duplicateId ? `#${duplicateId.slice(0, 8)}` : '');
  const duplicateLink = duplicateId && (
    <div className={compact ? '' : 'pt-1 space-y-1'}>
      <button
        type="button"
        onClick={() => navigate('/dashboard/command-center/live-map', { state: { focusIncidentId: duplicateId } })}
        title={compact ? t('incidents.autoDispatch.duplicateHint') : undefined}
        className="inline-flex items-center gap-1 font-bold underline underline-offset-2 hover:no-underline"
      >
        {t('incidents.autoDispatch.suspectedDuplicate', { title: duplicateLabel })}
        <ExternalLink className="w-3 h-3" />
      </button>
      {!compact && <p className="text-[11px] opacity-80">{t('incidents.autoDispatch.duplicateHint')}</p>}
    </div>
  );

  if (dispatched) {
    const threshold = autoDispatchSettings ? Math.round(autoDispatchSettings.minConfidence * 100) : null;
    const measured = incident.confidenceMeasured !== false;
    // Không ghi "ngưỡng X%": ca đã điều thì luôn đạt ngưỡng (ngưỡng chung, ca nào cũng như nhau) — xem trong tooltip ô %.
    const details = [
      showTally && incident.aiVotes ? t('incidents.autoDispatch.votesShort', aiVoteTally(incident.aiVotes)) : null,
    ].filter(Boolean);
    return (
      <div
        title={auto.note ?? undefined}
        className={`rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-indigo-900 ${className}`}
      >
        <div className="flex items-start gap-2">
          <Icon className="w-4 h-4 shrink-0 mt-px text-indigo-600" />
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-bold leading-snug">{t('incidents.autoDispatch.dispatchedTitle')}</p>
            {details.length > 0 && <p className="text-[11px] text-indigo-700/80">{details.join(' · ')}</p>}
          </div>
          <span
            title={
              measured && threshold !== null
                ? t('incidents.autoDispatch.confidenceVsThreshold', { confidence: incident.confidenceScore, threshold })
                : t('incidents.autoDispatch.notMeasured')
            }
            className="shrink-0 px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-xs font-bold tabular-nums"
          >
            {incident.confidenceScore}%{!measured && ` · ${t('incidents.autoDispatch.estimatedShort')}`}
          </span>
        </div>
        {handedBack ? (
          <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-semibold text-amber-800">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
            {t('incidents.autoDispatch.handedBack')}
          </p>
        ) : (
          auto.partial &&
          !hidePartial && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-semibold text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
              {t('incidents.autoDispatch.partialShort')}
            </p>
          )
        )}
        {duplicateLink && <div className="text-xs">{duplicateLink}</div>}
      </div>
    );
  }

  return (
    <div
      className={`rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1 ${className}`}
    >
      <p className="flex items-center gap-1.5 font-bold" title={compact ? t('incidents.autoDispatch.skippedHint') : undefined}>
        <Icon className="w-3.5 h-3.5 shrink-0" />
        {t('incidents.autoDispatch.skippedTitle')}
      </p>
      {auto.note && <p className="leading-relaxed">{auto.note}</p>}
      {showTally && incident.aiVotes && (
        <p className="font-semibold">{t('incidents.aiVotes.summary', aiVoteTally(incident.aiVotes))}</p>
      )}
      {!compact && <p className="text-[11px] opacity-80">{t('incidents.autoDispatch.skippedHint')}</p>}
      {duplicateLink}
    </div>
  );
};

/**
 * §31.E: dải đầu drawer thẩm định trả lời "vì sao ca này tới tay tôi":
 * - AI đã điều / đã bỏ qua (có kết quả backend) → `AutoDispatchNotice`;
 * - ca chờ duyệt, AI chưa xong mà Operator đã mở → cảnh báo AI sẽ không tự điều phối (đóng ca để AI làm);
 * - ca chờ duyệt, AI chuyển cho người → lý do + thanh độ tin cậy / ngưỡng + hướng dẫn.
 * Tự điều phối đang tắt → không hiện gì (luồng thẩm định cũ).
 */
export const AutoDispatchBanner: React.FC<{
  incident: Incident;
  className?: string;
  /** Cột quyết định của panel thẩm định: bỏ dải tiến trình (ở đây luôn là "chuyển cho bạn") và dòng hướng dẫn, chỉ giữ lý do. */
  compact?: boolean;
}> = ({ incident, className = '', compact = false }) => {
  const { t } = useTranslation();
  const { autoDispatchSettings } = useDispatchStore();
  const now = useNow();
  if (incident.autoDispatch) return <AutoDispatchNotice incident={incident} compact={compact} className={className} />;
  if (incident.status !== 'pending') return null;
  // Mở ca không còn giữ khóa (bỏ 2026-11-26) → AI vẫn có thể đang điều phối; tính theo thời gian từ lúc tiếp nhận.
  const verdict = autoDispatchVerdictAt(incident, autoDispatchSettings, now);
  if (verdict.phase === 'manual') return null;
  const threshold = autoDispatchSettings ? Math.round(autoDispatchSettings.minConfidence * 100) : null;

  if (verdict.phase === 'handover') {
    return (
      <HandoverReasonBox
        incident={incident}
        reason={verdict.reason}
        threshold={threshold}
        title={t('incidents.autoDispatch.handoverTitle')}
        showStrip={!compact}
        hint={compact ? undefined : t('incidents.autoDispatch.handoverHint')}
        className={className}
      />
    );
  }
  return (
    <div className={`p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2 text-indigo-900 ${className}`}>
      <p className="flex items-center gap-1.5 text-xs font-bold">
        <Loader2 className="w-4 h-4 shrink-0 motion-safe:animate-spin" />
        {verdict.phase === 'deciding'
          ? t('incidents.autoDispatch.aiDecidingTitle')
          : t('incidents.autoDispatch.heldWhileAnalyzingTitle')}
      </p>
      {!compact && <AiProgressStrip phase={verdict.phase} />}
      <p className="text-xs leading-relaxed">{t('incidents.autoDispatch.heldWhileAnalyzingBody')}</p>
    </div>
  );
};
