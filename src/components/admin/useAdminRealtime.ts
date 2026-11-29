import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { HubEvents, incidentHubService } from '../../services/realtime/incidentHubService';
import i18n, { useTranslation } from '../../i18n';

/**
 * §67: AdminLayout giữ một kết nối /hubs/incidents suốt phiên Admin (Admin không bọc DispatchProvider).
 * Các màn Admin chỉ đăng ký sự kiện, KHÔNG tự start/stop — hub không đếm số nơi dùng, màn nào stop khi rời trang
 * sẽ cắt luôn kết nối của layout (cảnh báo leo thang, chuông thông báo).
 */
export function useAdminRealtime() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  // Listener đăng ký một lần → giữ bản mới nhất qua ref.
  const forceLogoutRef = useRef<(reason: string) => void>(() => undefined);
  useEffect(() => {
    forceLogoutRef.current = (reason: string) => {
      logout('/login').finally(() => navigate('/login', { replace: true, state: { message: reason } }));
    };
  });

  // Ngôn ngữ lỗi của hub (?culture=); effect này chạy trước effect mở kết nối bên dưới, đổi ngôn ngữ → nối lại.
  const { i18n: i18nInstance } = useTranslation();
  const language = i18nInstance.language === 'en' ? 'en' : 'vi';
  useEffect(() => {
    incidentHubService.setCulture(language);
  }, [language]);

  useEffect(() => {
    // Tài khoản bị khóa / đổi quyền → đăng xuất kèm lý do (như Operator).
    const unsubscribe = incidentHubService.on<{ reason?: string }>(HubEvents.ForceLogout, (evt) => {
      incidentHubService.stop();
      forceLogoutRef.current(evt.reason || i18n.t('context.sessionEnded'));
    });
    incidentHubService.start();
    return () => {
      unsubscribe();
      incidentHubService.stop();
    };
  }, []);
}
