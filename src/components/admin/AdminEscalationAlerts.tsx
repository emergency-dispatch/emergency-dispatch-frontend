import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Siren, X } from 'lucide-react';
import { HubEvents, incidentHubService } from '../../services/realtime/incidentHubService';
import { staffAudioService } from '../../services/staffAudioService';
import { useTranslation } from '../../i18n';

/** Mirror EscalationAlertDto (backend) — chỉ các trường Admin hiển thị. */
interface EscalationAlertMessage {
  incidentId: string;
  incidentCode?: string;
  incidentTitle?: string;
  locationAddress?: string;
  timeoutMinutes?: number;
  elapsedMinutes?: number;
  /** 1 = quá ngưỡng (trạm phụ trách + Admin) · 2 = quá gấp đôi ngưỡng (mọi Operator + Admin). */
  tier?: number;
}

interface AdminAlert extends EscalationAlertMessage {
  key: string;
  tier: number;
}

/** Còi cấp 2 kêu 4 s như Operator (DispatchContext TIER2_SIREN_MS). */
const TIER2_SIREN_MS = 4000;
/** Giữ tối đa vài thẻ mới nhất; thẻ không tự tắt (cảnh báo ưu tiên cao, BR-16 / BR-17). */
const MAX_ALERTS = 3;

/**
 * §67: Admin nhận cảnh báo leo thang realtime (BR-16 cấp 1, BR-17 cấp 2) — thẻ đỏ góc phải + bíp / còi.
 * Admin không điều phối: bấm thẻ chỉ mở nhật ký của sự cố hoặc nhật ký leo thang để giám sát.
 * Kết nối hub do AdminLayout mở (useAdminRealtime).
 */
export const AdminEscalationAlerts: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [alerts, setAlerts] = useState<AdminAlert[]>([]);

  useEffect(() => {
    let sirenTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = incidentHubService.on<EscalationAlertMessage>(HubEvents.ReceiveEscalationAlert, (alert) => {
      const tier = alert.tier ?? 1;
      // Cùng sự cố lên cấp mới → thay thẻ cũ; đứng đầu là cảnh báo mới nhất.
      setAlerts((prev) =>
        [{ ...alert, tier, key: `${alert.incidentId}:${tier}` }, ...prev.filter((a) => a.incidentId !== alert.incidentId)].slice(
          0,
          MAX_ALERTS
        )
      );
      if (tier >= 2) {
        staffAudioService.playEmergencySiren();
        if (sirenTimer) clearTimeout(sirenTimer);
        sirenTimer = setTimeout(() => staffAudioService.stopEmergencySiren(), TIER2_SIREN_MS);
      } else {
        staffAudioService.playPriorityBeep();
      }
    });
    return () => {
      unsubscribe();
      if (sirenTimer) {
        clearTimeout(sirenTimer);
        staffAudioService.stopEmergencySiren();
      }
    };
  }, []);

  if (alerts.length === 0) return null;

  const dismiss = (key: string) => setAlerts((prev) => prev.filter((a) => a.key !== key));
  const open = (alert: AdminAlert, path: string) => {
    dismiss(alert.key);
    navigate(path);
  };

  return (
    <div className="fixed top-20 right-4 z-[1400] w-[min(380px,calc(100vw-2rem))] flex flex-col gap-2" role="alert">
      {alerts.map((alert) => {
        const critical = alert.tier >= 2;
        return (
          <div
            key={alert.key}
            className={`rounded-xl border bg-white shadow-lg shadow-red-900/10 overflow-hidden ${
              critical ? 'border-red-400 animate-flash-critical' : 'border-red-200'
            }`}
          >
            <div className={`flex items-center gap-2 px-3 py-2 ${critical ? 'bg-red-600 text-white' : 'bg-red-50 text-red-700'}`}>
              <Siren className="w-4 h-4 shrink-0" />
              <span className="flex-1 text-xs font-bold uppercase tracking-wide truncate">
                {t(critical ? 'admin.layout.escalationAlert.tier2' : 'admin.layout.escalationAlert.tier1')}
              </span>
              <button
                onClick={() => dismiss(alert.key)}
                aria-label={t('admin.layout.escalationAlert.dismiss')}
                className={`p-0.5 rounded ${critical ? 'hover:bg-white/20' : 'hover:bg-red-100'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-3 py-2.5 space-y-1">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {alert.incidentCode && <span className="font-mono-data text-slate-600 mr-1.5">{alert.incidentCode}</span>}
                {alert.incidentTitle}
              </p>
              {alert.locationAddress && (
                <p className="flex items-start gap-1 text-[11px] text-slate-500">
                  <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                  <span className="line-clamp-2">{alert.locationAddress}</span>
                </p>
              )}
              {alert.elapsedMinutes != null && alert.timeoutMinutes != null && (
                <p className="text-[11px] font-semibold text-red-700">
                  {t('admin.layout.escalationAlert.elapsed', {
                    elapsed: Math.floor(alert.elapsedMinutes),
                    timeout: alert.timeoutMinutes,
                  })}
                </p>
              )}
              <div className="flex items-center gap-3 pt-1">
                <button
                  onClick={() => open(alert, `/admin/audit-trail?incident=${encodeURIComponent(alert.incidentId)}`)}
                  className="text-[11px] font-bold text-red-600 hover:text-red-700"
                >
                  {t('admin.layout.escalationAlert.openAudit')}
                </button>
                <button
                  onClick={() => open(alert, '/admin/settings/escalation')}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                >
                  {t('admin.layout.escalationAlert.openLogs')}
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
