import React, { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { AdminSidebar } from './AdminSidebar';
import { AdminTopbar } from './AdminTopbar';
import { ToastHost } from './common/ToastHost';
import { AdminEscalationAlerts } from './AdminEscalationAlerts';
import { useAdminRealtime } from './useAdminRealtime';
import { useSyncUiLanguage } from '../../services/operatorAdminLanguage';
import { restoreStoredLanguage } from '../../i18n';

const PageLoading: React.FC = () => (
  <div className="h-full flex items-center justify-center">
    <div className="w-8 h-8 border-4 border-red-500/20 border-t-red-600 rounded-full animate-spin" />
  </div>
);

/**
 * Layout riêng của Admin (/admin/*). Không bọc DispatchProvider — Admin không dùng Command Center, nhưng tự giữ kết nối
 * realtime (useAdminRealtime) để nhận cảnh báo leo thang + thông báo (§67).
 * ≥ 1024px: sidebar cố định, thu gọn được. < 1024px: sidebar thành menu trượt, mở bằng nút trên Topbar.
 */
export const AdminLayout: React.FC = () => {
  // Hiển thị ngôn ngữ đã chọn (nút VI / EN trên Topbar, dùng chung lựa chọn với Command Center).
  useLayoutEffect(restoreStoredLanguage, []);
  useSyncUiLanguage();
  useAdminRealtime();
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [menuOpen]);

  return (
    <div
      className="h-screen w-screen flex bg-white text-slate-900 overflow-hidden"
      // Độ rộng sidebar (khớp AdminSidebar: w-64 / w-[76px]) — panel phụ của DrawerShell canh theo biến này.
      style={{ '--admin-sidebar-w': collapsed ? '76px' : '16rem' } as React.CSSProperties}
    >
      <div className="hidden lg:flex h-full">
        <AdminSidebar collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
      </div>

      {menuOpen && (
        <div className="lg:hidden">
          <div className="fixed inset-0 bg-black/50 z-[1350]" onClick={() => setMenuOpen(false)} />
          <div className="fixed inset-y-0 left-0 z-[1351] max-w-[85vw] shadow-2xl shadow-slate-900/20">
            <AdminSidebar collapsed={false} onClose={() => setMenuOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <AdminTopbar onOpenMenu={() => setMenuOpen(true)} />
        <main className="flex-1 overflow-y-auto bg-slate-50/60">
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <ToastHost />
      <AdminEscalationAlerts />
    </div>
  );
};
