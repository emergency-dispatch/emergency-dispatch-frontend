import { useCallback, useEffect, useRef, useState } from 'react';
import { notificationService, type NotificationDto } from '../services/notificationService';
import { HubEvents, incidentHubService } from '../services/realtime/incidentHubService';
import i18n, { useTranslation } from '../i18n';

const PAGE_SIZE = 20;

/**
 * Thông báo của tài khoản đang đăng nhập: tải từ /api/notifications, nhận thêm qua
 * SignalR ReceiveNotification (hub do DispatchProvider mở ở Operator, useAdminRealtime mở ở Admin). Đánh dấu đã đọc
 * cập nhật lạc quan.
 */
export function useNotifications() {
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [page, count] = await Promise.all([notificationService.list(PAGE_SIZE), notificationService.unreadCount()]);
      setItems(page.items);
      setUnreadCount(count);
      setError(null);
    } catch {
      setError(i18n.t('context.loadNotificationsFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    const unsubscribers = [
      incidentHubService.on<NotificationDto>(HubEvents.ReceiveNotification, (notification) => {
        setItems((prev) => [notification, ...prev.filter((n) => n.id !== notification.id)].slice(0, PAGE_SIZE));
        if (!notification.isRead) setUnreadCount((c) => c + 1);
      }),
      // Đánh dấu đã đọc ở thiết bị / tab khác → đồng bộ badge và danh sách.
      incidentHubService.on<{ notificationIds: string[]; all: boolean; unreadCount: number }>(
        HubEvents.ReceiveNotificationRead,
        (evt) => {
          setUnreadCount(evt.unreadCount);
          const ids = new Set(evt.notificationIds);
          setItems((prev) => prev.map((n) => (evt.all || ids.has(n.id) ? { ...n, isRead: true } : n)));
        }
      ),
      incidentHubService.onReconnected(reload),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [reload]);

  // §41.6: GET /notifications trả theo ngôn ngữ của request → đổi VI / EN thì tải lại danh sách.
  const { i18n: i18nInstance } = useTranslation();
  const language = i18nInstance.language;
  const loadedLanguage = useRef(language);
  useEffect(() => {
    if (loadedLanguage.current === language) return;
    loadedLanguage.current = language;
    reload();
  }, [language, reload]);

  const markRead = useCallback(
    (id: string) => {
      const target = items.find((n) => n.id === id);
      if (!target || target.isRead) return;
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      notificationService.markRead(id).catch(reload);
    },
    [items, reload]
  );

  const markAllRead = useCallback(() => {
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    notificationService.markAllRead().catch(reload);
  }, [reload]);

  return { items, unreadCount, loading, error, markRead, markAllRead };
}
