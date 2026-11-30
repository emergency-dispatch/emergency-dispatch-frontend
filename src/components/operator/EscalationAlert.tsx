import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Siren } from 'lucide-react';
import { INCIDENT_CATEGORY_META } from '../../data/incidentMock';
import { useDispatchStore } from '../../context/DispatchContext';
import { useNow } from '../../hooks/useNow';
import { escalationThresholdMinutes, isNightShift } from '../../utils/escalation';
import { dateLocale, useTranslation } from '../../i18n';
import { IncidentCode } from './incidents/IncidentCode';

// Banner tự mở khi có ca MỚI leo thang rồi tự thu gọn sau ngần này (vẫn còn viền đỏ + nút nhỏ) — mở lâu thì che nút lớp
// bản đồ, thẻ "Tổ sẵn sàng", hàng tab Hàng đợi.
const AUTO_COLLAPSE_MS = 12_000;

/**
 * Báo động leo thang toàn dashboard (FR-SYS-02): viền đỏ + banner khi backend đánh dấu sự cố
 * Escalated (Cấp 3 chưa có đội nhận quá ngưỡng cấu hình). Tự biến mất khi có đơn vị nhận.
 */
export const EscalationAlert: React.FC = () => {
  const { incidents, escalatedIncidentIds, incidentDrawerOpen, incidentDrawerSide, escalationSettings, escalationTiers } =
    useDispatchStore();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const now = useNow(15000);
  // Ca leo thang Operator đã thấy banner (tự thu gọn / bấm thu gọn) → chỉ ca mới leo thang mới làm banner tự mở lại.
  const [seenIds, setSeenIds] = useState<ReadonlySet<string>>(new Set());
  // Operator bấm mở lại từ nút nhỏ → giữ mở tới khi tự bấm thu gọn.
  const [manualOpen, setManualOpen] = useState(false);
  // Khi drawer thẩm định / Hồ sơ ca đang mở, banner mặc định thu gọn; bấm nút nhỏ để xem nhanh ("peek").
  const [peekKey, setPeekKey] = useState<string | null>(null);

  const escalated = incidents.filter((i) => escalatedIncidentIds.has(i.id));
  const key = escalated.map((i) => i.id).sort().join('|');
  const hasNew = escalated.some((i) => !seenIds.has(i.id));

  useEffect(() => {
    if (!hasNew || incidentDrawerOpen || !key) return;
    const timer = setTimeout(() => setSeenIds((prev) => new Set([...prev, ...key.split('|')])), AUTO_COLLAPSE_MS);
    return () => clearTimeout(timer);
  }, [hasNew, incidentDrawerOpen, key]);

  if (escalated.length === 0) return null;

  const collapsed = incidentDrawerOpen ? peekKey !== key : !hasNew && !manualOpen;

  const expand = () => (incidentDrawerOpen ? setPeekKey(key) : setManualOpen(true));
  const collapse = () => {
    if (incidentDrawerOpen) {
      setPeekKey(null);
      return;
    }
    setManualOpen(false);
    setSeenIds((prev) => new Set([...prev, ...escalated.map((i) => i.id)]));
  };

  // Drawer thẩm định của Hàng đợi chiếm tối đa 56rem bên phải → đặt banner giữa vùng còn trống bên trái để không che.
  const besideRightDrawer = incidentDrawerOpen && incidentDrawerSide === 'right';
  const positionStyle = (halfWidth: string): React.CSSProperties =>
    besideRightDrawer ? { left: `max(1rem, calc((100vw - 56rem) / 2 - ${halfWidth}))` } : {};
  // Panel trái Live Map đang rộng (thanh bên 80px + min(760px, 58vw)) → đặt banner giữa phần bản đồ còn lại.
  const centeredClass = besideRightDrawer
    ? ''
    : incidentDrawerOpen
      ? 'left-1/2 lg:left-[calc(50%+40px+min(380px,29vw))] -translate-x-1/2'
      : 'left-1/2 -translate-x-1/2';
  const widthClass =
    incidentDrawerOpen && !besideRightDrawer
      ? 'w-[min(640px,calc(100%-2rem))] lg:w-[min(640px,calc(100vw-112px-min(760px,58vw)))]'
      : 'w-[min(640px,calc(100%-2rem))]';
  const thresholdMinutes = escalationThresholdMinutes(now, escalationSettings);
  const thresholdLabel =
    t('layout.escalation.threshold', { minutes: thresholdMinutes.toLocaleString(dateLocale()) }) +
    (isNightShift(now, escalationSettings) ? t('layout.escalation.nightShift') : '');

  // Ca chờ duyệt → mở thẩm định ở Hàng đợi; ca đã duyệt → Chi tiết ca trên Live Map.
  const openIncident = (id: string, status: string) => {
    if (status === 'pending') navigate('/dashboard/command-center/incidents', { state: { openIncidentId: id } });
    else navigate('/dashboard/command-center/live-map', { state: { focusIncidentId: id } });
  };

  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-[1500] border-4 border-red-600 animate-pulse" />

      {collapsed ? (
        <button
          onClick={expand}
          style={positionStyle('6rem')}
          className={`fixed top-20 ${centeredClass} z-[1501] px-3.5 py-2 rounded-full bg-red-600 text-white text-xs font-bold shadow-xl shadow-red-900/30 hover:bg-red-700`}
        >
          {/* Nhấp nháy bằng vòng lan ra phía sau — nền nút giữ đỏ đặc để chữ trắng luôn đọc được. */}
          <span aria-hidden className="absolute inset-0 rounded-full bg-red-600 animate-ping opacity-40" />
          <span className="relative flex items-center gap-2">
            <Siren className="w-4 h-4" />
            {t('layout.escalation.collapsedButton', { count: escalated.length })}
          </span>
        </button>
      ) : (
        <div
          role="alert"
          style={positionStyle('320px')}
          className={`fixed top-20 ${centeredClass} z-[1501] ${widthClass} rounded-xl bg-red-600 text-white shadow-2xl shadow-red-900/30`}
        >
          <div className="flex items-start gap-3 px-4 pt-3.5 pb-2">
            <Siren className="w-5 h-5 shrink-0 mt-0.5 animate-pulse" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold">
                {t('layout.escalation.title', { count: escalated.length, threshold: thresholdLabel })}
              </p>
              <p className="text-[11px] text-red-100 mt-0.5">
                {t('layout.escalation.description', {
                  multiplier: escalationSettings.radiusMultiplier.toLocaleString(dateLocale()),
                  maxKm: escalationSettings.maxRadiusKm,
                })}
              </p>
            </div>
            <button
              onClick={collapse}
              className="p-1 rounded-md hover:bg-red-500 shrink-0"
              aria-label={t('layout.escalation.collapse')}
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
          <div className="px-3 pb-3 space-y-1.5 max-h-48 overflow-y-auto">
            {escalated.map((incident) => {
              const category = INCIDENT_CATEGORY_META[incident.category];
              const CategoryIcon = category.icon;
              const waitMinutes = Math.max(0, Math.floor((now - new Date(incident.createdAt).getTime()) / 60000));
              return (
                <div key={incident.id} className="flex items-center gap-2.5 rounded-lg bg-red-700/60 px-3 py-2">
                  <CategoryIcon className="w-4 h-4 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold truncate">
                      {(escalationTiers.get(incident.id) ?? 1) >= 2 && (
                        <span className="mr-1.5 px-1 rounded bg-white text-red-700 text-[9px] font-black uppercase">
                          {t('layout.escalation.tier2')}
                        </span>
                      )}
                      {incident.title}
                    </p>
                    <p className="text-[10px] text-red-100 truncate">
                      {incident.code && (
                        <>
                          <IncidentCode code={incident.code} />
                          {' · '}
                        </>
                      )}
                      {incident.area} · {t('layout.escalation.waiting', { minutes: waitMinutes })} ·{' '}
                      {incident.status === 'pending' ? t('layout.escalation.notVerified') : t('layout.escalation.noUnit')}
                    </p>
                  </div>
                  <button
                    onClick={() => openIncident(incident.id, incident.status)}
                    className="px-2.5 py-1 rounded-md bg-white text-red-700 text-[11px] font-bold hover:bg-red-50 shrink-0"
                  >
                    {incident.status === 'pending' ? t('layout.escalation.verify') : t('layout.escalation.dispatch')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};
