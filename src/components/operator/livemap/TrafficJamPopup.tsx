import React, { useState } from 'react';
import { Building2, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { TRAFFIC_JAM_STATUS_COLOR } from '../../../data/liveMapMeta';
import { useNow } from '../../../hooks/useNow';
import type { ActionResult } from '../../../context/DispatchContext';
import type { TrafficJamReport } from '../../../types/incident';
import { dateLocale, useTranslation } from '../../../i18n';

// Ghi chú giải tỏa: backend giới hạn 500 ký tự.
const RESOLVE_NOTE_MAX = 500;

interface TrafficJamPopupProps {
  jam: TrafficJamReport;
  /** Trạm của Operator — chỉ trạm phụ trách (hoặc điểm chưa có trạm) mới đánh dấu đã giải tỏa được. */
  myStationId: string | null;
  onResolve?: (id: string, note?: string) => Promise<ActionResult>;
  /**
   * Nhúng trong panel Chi tiết ca (điểm ùn tắc nằm tại chính sự cố): bỏ nhãn tiêu đề, địa chỉ, trạm phụ trách và câu mô tả tự
   * sinh (có mã ca) vì panel đã có — chỉ giữ mức kẹt, thời gian và nút thao tác.
   */
  inCase?: { incidentCode: string };
}

/**
 * Popup điểm ùn tắc: mức kẹt, lúc báo, tự ẩn sau bao lâu, đánh dấu đã giải tỏa. Điểm ùn tắc chỉ dùng để xe đi tuyến tránh và
 * tự ẩn khi hết hạn — không giao đội giải tỏa (bỏ 25/12: app Staff không có luồng xử lý ùn tắc).
 */
export const TrafficJamPopup: React.FC<TrafficJamPopupProps> = ({ jam, myStationId, onResolve, inCase }) => {
  const { t } = useTranslation();
  const now = useNow();
  const [resolving, setResolving] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canManage = !jam.responsibleStationId || jam.responsibleStationId === myStationId;
  const remainingMin = Math.max(0, Math.ceil((new Date(jam.expiresAt).getTime() - now) / 60000));
  const time = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

  const openResolve = (next: boolean) => {
    setResolving(next);
    setText('');
    setError(null);
  };

  const resolve = async () => {
    const pending = onResolve?.(jam.id, text.trim() || undefined);
    if (!pending) return;
    setBusy(true);
    setError(null);
    const result = await pending;
    setBusy(false);
    // Thành công → điểm bị gỡ khỏi bản đồ cùng popup.
    if (result.ok) setResolving(false);
    else setError(result.message ?? t('liveMap.map.resolveFailed'));
  };

  const level = jam.congestionLevel && (
    <p className="text-[11px] text-slate-600">
      {t('liveMap.traffic.level')}: <strong>{t(`liveMap.traffic.levels.${jam.congestionLevel}`)}</strong>
    </p>
  );

  return (
    <div className="min-w-[230px] space-y-1.5">
      {inCase ? (
        level
      ) : (
        <>
          <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: TRAFFIC_JAM_STATUS_COLOR.active }}>
            {t('liveMap.map.trafficJam')}
          </p>
          <p className="text-sm font-bold text-slate-900">{jam.area}</p>
        </>
      )}
      {/* Trong ca: chỉ hiện ghi chú người báo (VD nhân viên hiện trường), bỏ câu tự sinh lúc duyệt (có mã ca). */}
      {(!inCase || (inCase.incidentCode && !jam.note.includes(inCase.incidentCode))) && (
        <p className="text-xs text-slate-600">{jam.note}</p>
      )}
      {!inCase && level}

      <div className="space-y-0.5 pt-1 border-t border-slate-100 text-[11px] text-slate-500">
        <p className="flex items-center gap-1">
          <Clock className="w-3 h-3 shrink-0" />
          {t('liveMap.map.reportedAt', { time: time(jam.reportedAt) })}
          {` · ${t('liveMap.traffic.expiresIn', { count: remainingMin })}`}
        </p>
        {!inCase && jam.responsibleStationName && (
          <p className="flex items-center gap-1">
            <Building2 className="w-3 h-3 shrink-0" />
            {t('liveMap.traffic.station', { name: jam.responsibleStationName })}
          </p>
        )}
      </div>

      {!canManage ? (
        <p className="text-[11px] text-slate-400 pt-1">{t('liveMap.traffic.otherStation')}</p>
      ) : resolving ? (
        <div className="space-y-1.5 pt-1">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, RESOLVE_NOTE_MAX))}
            rows={2}
            placeholder={t('liveMap.traffic.resolvePlaceholder')}
            className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-300"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => openResolve(false)}
              disabled={busy}
              className="py-1.5 rounded-md border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              {t('liveMap.traffic.back')}
            </button>
            <button
              onClick={resolve}
              disabled={busy}
              className="flex items-center justify-center gap-1 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-60"
            >
              {busy && <Loader2 className="w-3 h-3 animate-spin" />}
              {t('liveMap.traffic.confirmResolve')}
            </button>
          </div>
        </div>
      ) : (
        onResolve && (
          <div className="pt-1">
            <button
              onClick={() => openResolve(true)}
              className="w-full flex items-center justify-center gap-1 py-1.5 rounded-md border border-emerald-300 bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100"
            >
              <CheckCircle2 className="w-3 h-3" />
              {t('liveMap.traffic.resolve')}
            </button>
          </div>
        )
      )}

      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
};
