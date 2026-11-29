import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useNotifications } from '../../hooks/useNotifications';
import type { NotificationDto } from '../../services/notificationService';
import { NotificationMessage } from '../operator/NotificationMessage';
import { formatNotificationTime } from '../operator/notificationFormat';
import { useTranslation } from '../../i18n';

/**
 * §67: chuông thông báo của Admin (leo thang, AI tự điều phối, sự cố đóng…). Dữ liệu từ useNotifications, nhận realtime
 * qua hub do AdminLayout mở. Admin không điều phối → bấm thông báo có sự cố chỉ mở nhật ký thao tác của sự cố đó.
 */
export const AdminNotificationBell: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { items, unreadCount, loading, error, markRead, markAllRead } = useNotifications();

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openNotification = (notification: NotificationDto) => {
    markRead(notification.id);
    if (!notification.incidentId) return;
    setOpen(false);
    navigate(`/admin/audit-trail?incident=${encodeURIComponent(notification.incidentId)}`);
  };

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={t('layout.topbar.notifications')}
        className="relative p-2 rounded-lg border bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800 hover:border-slate-300 transition-colors"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold border-2 border-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-xl cad-glass overflow-hidden z-[1200]">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-mono-data uppercase tracking-wider text-slate-600 font-bold">
              {t('layout.topbar.notifications')}
              {unreadCount > 0 && t('layout.topbar.unreadSuffix', { count: unreadCount })}
            </span>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:text-red-700 whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {t('layout.topbar.markAllRead')}
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">{t('layout.topbar.loadingNotifications')}</p>
            ) : error ? (
              <p className="px-4 py-6 text-center text-xs text-red-600">{error}</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">{t('layout.topbar.noNotifications')}</p>
            ) : (
              items.map((notification) => (
                <button
                  key={notification.id}
                  onClick={() => openNotification(notification)}
                  className={`w-full text-left px-4 py-3 transition-colors hover:bg-slate-50 ${
                    notification.isRead ? '' : 'bg-red-50/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`text-xs ${notification.isRead ? 'font-medium' : 'font-bold'} ${
                        notification.type === 'Escalation' ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {notification.title}
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono-data text-slate-400">
                        {formatNotificationTime(notification.createdAt)}
                      </span>
                      {!notification.isRead && <span className="w-2 h-2 rounded-full bg-red-500" />}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                    <NotificationMessage message={notification.message} />
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
