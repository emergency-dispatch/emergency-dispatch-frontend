import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Loader2, Plus, TrafficCone } from 'lucide-react';
import { useDispatchStore } from '../../../context/DispatchContext';
import { useAuth } from '../../../hooks/useAuth';
import { haversineDistanceKm } from '../../../utils/serviceArea';
import type { Incident, TrafficJamDecision, TrafficJamReport } from '../../../types/incident';
import { useTranslation } from '../../../i18n';
import { TrafficJamPopup } from './TrafficJamPopup';

// Điểm ùn tắc coi là của ca khi tiêu đề có mã SC của ca (điểm tạo lúc duyệt) hoặc nằm sát vị trí sự cố mà không ghi mã ca nào.
const SAME_PLACE_M = 60;
const INCIDENT_CODE_PATTERN = /SC-\d+-\d+/;

/** Điểm ùn tắc của ca — backend chưa trả mã sự cố gốc (`sourceIncidentId` không nhận khi báo cáo) nên đối chiếu mã / khoảng cách. */
function findIncidentTrafficJam(incident: Incident, jams: TrafficJamReport[]): TrafficJamReport | null {
  const byCode = incident.code ? jams.find((jam) => jam.note.includes(incident.code) || jam.area.includes(incident.code)) : undefined;
  if (byCode) return byCode;
  return (
    jams
      // Điểm ghi mã ca khác (VD ca trước cùng chỗ, điểm còn tới 60 phút) → không nhận, nếu không ca mới hiện "Đang ùn tắc" dù
      // chưa ai chốt và mất nút báo ùn tắc.
      .filter((jam) => !INCIDENT_CODE_PATTERN.test(`${jam.area} ${jam.note}`))
      .map((jam) => ({ jam, m: haversineDistanceKm(incident.lat, incident.lng, jam.lat, jam.lng) * 1000 }))
      .filter((n) => n.m <= SAME_PLACE_M)
      .sort((a, b) => a.m - b.m)[0]?.jam ?? null
  );
}

interface CaseTrafficSectionProps {
  incident: Incident;
}

/**
 * Panel Chi tiết ca: ùn tắc tại hiện trường, ngay dưới "Tổ đã giao". Điểm ùn tắc chỉ để xe đi tuyến tránh, tự ẩn khi hết hạn
 * (không giao đội giải tỏa); có điểm → mức kẹt, thời gian, "Đã giải tỏa" (dùng chung khối của popup trên bản đồ). Ca đã xác
 * nhận ùn tắc mà chưa có điểm ùn tắc → nút tạo điểm.
 * Ca chưa ai chốt ùn tắc (AI tự điều phối bỏ qua bước duyệt, hoặc lúc duyệt chưa thấy ùn tắc) → cho Operator chốt tại đây
 * (`PUT /traffic-jam-status` cho chốt bất cứ lúc nào): AI nghi ùn tắc → "Có ùn tắc" / "Đường thông"; AI không nghi (không thấy
 * dấu hiệu, chưa đánh giá được, không có ảnh) → "Báo có ùn tắc".
 * Đã chốt đường thông, hoặc ca đã hoàn tất mà không có điểm → ẩn.
 */
export const CaseTrafficSection: React.FC<CaseTrafficSectionProps> = ({ incident }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const {
    trafficJams,
    resolveTrafficJam,
    createTrafficHotspotForIncident,
    reviewTrafficJam,
  } = useDispatchStore();
  const jam = useMemo(() => findIncidentTrafficJam(incident, trafficJams), [incident, trafficJams]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const jamConfirmed = incident.trafficJam?.status === 'Confirmed';
  const jamDismissed = incident.trafficJam?.status === 'Dismissed';
  // Chỉ hai trạng thái cho Operator: AI nghi / AI không nghi. Backend: Suspected = có mô hình thấy dấu hiệu (kể cả chỉ
  // Qwen-VL khi YOLO lỗi), Disputed = một mô hình thấy, một không → nghi. Unverified = không mô hình nào thấy (mô hình còn
  // lại lỗi / thiếu nguồn đối chiếu) → coi như không nghi, giống NoEvidence.
  const aiSuspects =
    !!incident.trafficJam &&
    !incident.trafficJam.reviewed &&
    (incident.trafficJam.status === 'Suspected' || incident.trafficJam.status === 'Disputed');
  const undecided = !jam && !jamConfirmed && !jamDismissed && incident.status !== 'completed';
  // AI nghi ùn tắc → mở sẵn để Operator thấy ngay; còn lại thu gọn một dòng.
  const [open, setOpen] = useState(() => undecided && aiSuspects);
  if (!jam && !jamConfirmed && !undecided) return null;

  /** Chốt ùn tắc: có → tạo luôn điểm ùn tắc tại sự cố (chưa có điểm của ca) để giao xe phân luồng; đường thông → ẩn phần này. */
  const decide = async (decision: TrafficJamDecision) => {
    setBusy(true);
    setError(null);
    const result = await reviewTrafficJam(incident.id, decision);
    if (!result.ok) {
      setBusy(false);
      setError(result.message ?? t('liveMap.traffic.caseSection.reviewFailed'));
      return;
    }
    if (decision === 'Confirmed' && !jam) {
      const created = await createTrafficHotspotForIncident(incident.id);
      if (!created.ok) setError(created.message ?? t('liveMap.traffic.caseSection.createFailed'));
    }
    setBusy(false);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await createTrafficHotspotForIncident(incident.id);
    setBusy(false);
    if (!result.ok) setError(result.message ?? t('liveMap.traffic.caseSection.createFailed'));
  };

  // Dòng tóm tắt khi thu gọn: Operator biết ngay ca đang có điểm ùn tắc (xe đi tuyến tránh) chưa mà không phải mở.
  const summary = undecided
    ? aiSuspects
      ? { text: t('liveMap.traffic.caseSection.summary.suspected'), className: 'text-orange-700 bg-orange-50' }
      : { text: t('liveMap.traffic.caseSection.summary.none'), className: 'text-slate-600 bg-slate-100' }
    : !jam
    ? { text: t('liveMap.traffic.caseSection.summaryNoPoint'), className: 'text-orange-700 bg-orange-50' }
    : { text: t('liveMap.traffic.statusActive'), className: 'text-orange-700 bg-orange-50' };

  return (
    // Thẻ riêng trên nền panel xám nhạt, mặc định thu gọn còn một dòng (bớt cuộn) — bấm để xem / chốt ùn tắc.
    <section className="case-card rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
      >
        <TrafficCone className="w-4 h-4 text-orange-600 shrink-0" />
        <span className="text-[13px] font-bold text-slate-900">{t('liveMap.traffic.caseSection.title')}</span>
        <span className={`ml-auto px-1.5 py-0.5 rounded text-[10px] font-bold truncate ${summary.className}`}>
          {summary.text}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-3 pb-3">
          {undecided ? (
            <div className="space-y-2">
              <p className="text-xs text-slate-700">
                {t(aiSuspects ? 'liveMap.traffic.caseSection.hint.suspected' : 'liveMap.traffic.caseSection.hint.none')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void decide('Confirmed')}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrafficCone className="w-3.5 h-3.5" />}
                  {t(aiSuspects ? 'liveMap.traffic.caseSection.confirm' : 'liveMap.traffic.caseSection.report')}
                </button>
                {aiSuspects && (
                  <button
                    type="button"
                    onClick={() => void decide('Dismissed')}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t('liveMap.traffic.caseSection.dismiss')}
                  </button>
                )}
              </div>
              {error && <p className="text-[11px] text-red-600">{error}</p>}
            </div>
          ) : jam ? (
            <TrafficJamPopup
              jam={jam}
              myStationId={user?.stationId ?? null}
              onResolve={resolveTrafficJam}
              inCase={{ incidentCode: incident.code }}
            />
          ) : incident.status === 'completed' ? (
            <p className="text-xs text-slate-500">{t('liveMap.traffic.caseSection.closed')}</p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-slate-700">{t('liveMap.traffic.caseSection.noPoint')}</p>
              <button
                type="button"
                onClick={create}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                {t('liveMap.traffic.caseSection.create')}
              </button>
              {error && <p className="text-[11px] text-red-600">{error}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
