import React, { useMemo, useState } from 'react';
import { ChevronDown, Loader2, Plus, TrafficCone } from 'lucide-react';
import { useDispatchStore } from '../../../context/DispatchContext';
import { useAuth } from '../../../hooks/useAuth';
import { haversineDistanceKm } from '../../../utils/serviceArea';
import type { Incident, TrafficJamReport } from '../../../types/incident';
import { useTranslation } from '../../../i18n';
import { TrafficJamPopup } from './TrafficJamPopup';

// Điểm ùn tắc coi là của ca khi tiêu đề có mã SC của ca (điểm tạo lúc duyệt) hoặc nằm sát vị trí sự cố.
const SAME_PLACE_M = 60;

/** Điểm ùn tắc của ca — backend chưa trả mã sự cố gốc (`sourceIncidentId` không nhận khi báo cáo) nên đối chiếu mã / khoảng cách. */
function findIncidentTrafficJam(incident: Incident, jams: TrafficJamReport[]): TrafficJamReport | null {
  const byCode = incident.code ? jams.find((jam) => jam.note.includes(incident.code) || jam.area.includes(incident.code)) : undefined;
  if (byCode) return byCode;
  return (
    jams
      .map((jam) => ({ jam, m: haversineDistanceKm(incident.lat, incident.lng, jam.lat, jam.lng) * 1000 }))
      .filter((n) => n.m <= SAME_PLACE_M)
      .sort((a, b) => a.m - b.m)[0]?.jam ?? null
  );
}

interface CaseTrafficSectionProps {
  incident: Incident;
}

/**
 * Panel Chi tiết ca: phân luồng ùn tắc ngay dưới "Tổ đã giao" — giao / rút xe, đã giải tỏa (dùng chung khối của popup trên bản
 * đồ). Ca đã xác nhận ùn tắc mà chưa có điểm ùn tắc → nút tạo điểm. Không ùn tắc, không có điểm gần → ẩn.
 */
export const CaseTrafficSection: React.FC<CaseTrafficSectionProps> = ({ incident }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const {
    trafficJams,
    trafficAssignableUnits,
    assignTrafficJam,
    unassignTrafficJam,
    resolveTrafficJam,
    createTrafficHotspotForIncident,
  } = useDispatchStore();
  const jam = useMemo(() => findIncidentTrafficJam(incident, trafficJams), [incident, trafficJams]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const jamConfirmed = incident.trafficJam?.status === 'Confirmed';
  if (!jam && !jamConfirmed) return null;

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await createTrafficHotspotForIncident(incident.id);
    setBusy(false);
    if (!result.ok) setError(result.message ?? t('liveMap.traffic.caseSection.createFailed'));
  };

  // Dòng tóm tắt khi thu gọn: Operator biết ngay đã có xe phân luồng chưa mà không phải mở.
  const summary = !jam
    ? { text: t('liveMap.traffic.caseSection.summaryNoPoint'), className: 'text-orange-700 bg-orange-50' }
    : jam.status === 'assigned'
      ? {
          text: t('liveMap.traffic.caseSection.summaryAssigned', { plate: jam.assignedUnitPlate ?? '—' }),
          className: 'text-blue-700 bg-blue-50',
        }
      : { text: t('liveMap.traffic.statusActive'), className: 'text-orange-700 bg-orange-50' };

  return (
    // Thẻ riêng trên nền panel xám nhạt, mặc định thu gọn còn một dòng (bớt cuộn) — bấm để giao / rút xe, giải tỏa.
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
          {jam ? (
            <TrafficJamPopup
              jam={jam}
              myStationId={user?.stationId ?? null}
              assignableUnits={trafficAssignableUnits}
              onAssign={assignTrafficJam}
              onUnassign={unassignTrafficJam}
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
