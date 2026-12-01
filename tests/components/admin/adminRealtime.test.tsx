import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { AdminEscalationAlerts } from '@/components/admin/AdminEscalationAlerts';
import { AdminNotificationBell } from '@/components/admin/AdminNotificationBell';
import { useAdminRealtime } from '@/components/admin/useAdminRealtime';
import { NotificationMessage } from '@/components/operator/NotificationMessage';
import { formatNotificationTime } from '@/components/operator/notificationFormat';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { useNotifications } from '@/hooks/useNotifications';
import { HubEvents, incidentHubService } from '@/services/realtime/incidentHubService';
import { staffAudioService } from '@/services/staffAudioService';
import { t } from '../../setup/render';

vi.mock('@/services/staffAudioService', () => ({
  staffAudioService: { playPriorityBeep: vi.fn(), playEmergencySiren: vi.fn(), stopEmergencySiren: vi.fn() },
}));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: vi.fn() }));

const hubHandlers = new Map<string, (payload: unknown) => void>();

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname + loc.search + JSON.stringify(loc.state ?? null)}</div>;
}

const inRouter = (ui: ReactNode) => (
  <MemoryRouter initialEntries={['/admin/overview']}>
    {ui}
    <Routes>
      <Route path="*" element={<Probe />} />
    </Routes>
  </MemoryRouter>
);

/** Cùng tên trường với EscalationAlertDto của backend (enum dạng chuỗi). */
const alert = (o: Record<string, unknown> = {}) => ({
  incidentId: 'i1',
  incidentCode: 'SC-261201-0001',
  incidentTitle: 'Cháy xưởng E2',
  severity: 'Level3',
  status: 'Escalated',
  locationAddress: 'Lô E2a, Khu CNC',
  timeoutMinutes: 5,
  elapsedMinutes: 6.7,
  actionTaken: '',
  tier: 1,
  ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  hubHandlers.clear();
  vi.spyOn(incidentHubService, 'on').mockImplementation(((event: string, cb: (p: unknown) => void) => {
    hubHandlers.set(event, cb);
    return () => hubHandlers.delete(event);
  }) as never);
  vi.spyOn(incidentHubService, 'start').mockResolvedValue(true);
  vi.spyOn(incidentHubService, 'stop').mockResolvedValue();
  vi.spyOn(incidentHubService, 'setCulture').mockImplementation(() => {});
});

describe('useAdminRealtime (§67: AdminLayout giữ kết nối hub)', () => {
  const logout = vi.fn().mockResolvedValue(undefined);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthContext.Provider value={{ logout } as unknown as AuthContextType}>{inRouter(children)}</AuthContext.Provider>
  );

  it('mở hub theo ngôn ngữ giao diện; rời layout → dừng hub', async () => {
    await i18n.changeLanguage('en');
    const { unmount } = renderHook(() => useAdminRealtime(), { wrapper });
    expect(incidentHubService.setCulture).toHaveBeenCalledWith('en');
    expect(incidentHubService.start).toHaveBeenCalledTimes(1);
    unmount();
    expect(incidentHubService.stop).toHaveBeenCalled();
    expect(hubHandlers.has(HubEvents.ForceLogout)).toBe(false);
  });

  it('ForceLogout → dừng hub, đăng xuất, sang /login kèm lý do', async () => {
    renderHook(() => useAdminRealtime(), { wrapper });
    await act(async () => {
      hubHandlers.get(HubEvents.ForceLogout)!({ reason: 'Tài khoản đã bị khóa' });
    });
    expect(incidentHubService.stop).toHaveBeenCalled();
    expect(logout).toHaveBeenCalledWith('/login');
    expect(screen.getByTestId('loc')).toHaveTextContent('/login{"message":"Tài khoản đã bị khóa"}');
  });
});

describe('AdminEscalationAlerts', () => {
  it('không có cảnh báo → không hiện; trang chỉ đăng ký sự kiện, không start / stop hub', () => {
    const { container, unmount } = render(inRouter(<AdminEscalationAlerts />));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    unmount();
    expect(incidentHubService.start).not.toHaveBeenCalled();
    expect(incidentHubService.stop).not.toHaveBeenCalled();
  });

  it('cấp 1 → thẻ + bíp; nội dung mã SC, địa chỉ, số phút đã chờ / ngưỡng', () => {
    render(inRouter(<AdminEscalationAlerts />));
    act(() => hubHandlers.get(HubEvents.ReceiveEscalationAlert)!(alert()));
    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(t('admin.layout.escalationAlert.tier1'));
    expect(box).toHaveTextContent('SC-261201-0001');
    expect(box).toHaveTextContent('Cháy xưởng E2');
    expect(box).toHaveTextContent('Lô E2a, Khu CNC');
    expect(box).toHaveTextContent(t('admin.layout.escalationAlert.elapsed', { elapsed: 6, timeout: 5 }));
    expect(staffAudioService.playPriorityBeep).toHaveBeenCalledTimes(1);
    expect(staffAudioService.playEmergencySiren).not.toHaveBeenCalled();
  });

  it('cùng sự cố lên cấp 2 → thay thẻ cũ, còi 4 s', () => {
    vi.useFakeTimers();
    try {
      render(inRouter(<AdminEscalationAlerts />));
      act(() => hubHandlers.get(HubEvents.ReceiveEscalationAlert)!(alert()));
      act(() => hubHandlers.get(HubEvents.ReceiveEscalationAlert)!(alert({ tier: 2 })));
      expect(screen.getAllByText('Cháy xưởng E2')).toHaveLength(1);
      expect(screen.getByRole('alert')).toHaveTextContent(t('admin.layout.escalationAlert.tier2'));
      expect(staffAudioService.playEmergencySiren).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(4000));
      expect(staffAudioService.stopEmergencySiren).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('giữ tối đa 3 thẻ, mới nhất trước; đóng được', async () => {
    render(inRouter(<AdminEscalationAlerts />));
    for (const n of [1, 2, 3, 4]) act(() => hubHandlers.get(HubEvents.ReceiveEscalationAlert)!(alert({ incidentId: `i${n}`, incidentTitle: `Ca ${n}` })));
    // Tiêu đề thẻ = mã SC + tiêu đề sự cố.
    expect(screen.getAllByText(/Ca \d$/).map((e) => e.textContent)).toEqual(['SC-261201-0001Ca 4', 'SC-261201-0001Ca 3', 'SC-261201-0001Ca 2']);
    await userEvent.click(screen.getAllByRole('button', { name: t('admin.layout.escalationAlert.dismiss') })[0]);
    expect(screen.queryByText('Ca 4')).not.toBeInTheDocument();
  });

  it('Admin không điều phối: bấm → nhật ký của sự cố / nhật ký leo thang', async () => {
    render(inRouter(<AdminEscalationAlerts />));
    act(() => hubHandlers.get(HubEvents.ReceiveEscalationAlert)!(alert()));
    await userEvent.click(screen.getByRole('button', { name: t('admin.layout.escalationAlert.openAudit') }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/admin/audit-trail?incident=i1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => hubHandlers.get(HubEvents.ReceiveEscalationAlert)!(alert({ incidentId: 'i2' })));
    await userEvent.click(screen.getByRole('button', { name: t('admin.layout.escalationAlert.openLogs') }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/admin/settings/escalation');
  });
});

describe('AdminNotificationBell', () => {
  const markRead = vi.fn();
  const markAllRead = vi.fn();
  const notifications = (o: Partial<ReturnType<typeof useNotifications>> = {}) =>
    vi.mocked(useNotifications).mockReturnValue({
      items: [
        { id: 'n1', title: 'Leo thang', message: '[SC-261201-0001] Quá 5 phút chưa có đội nhận', type: 'Escalation', isRead: false, incidentId: 'i1', createdAt: new Date().toISOString() },
        { id: 'n2', title: 'Thông báo hệ thống', message: 'Đã cập nhật cấu hình', type: 'System', isRead: true, incidentId: null, createdAt: '2026-01-02T03:04:00Z' },
      ],
      unreadCount: 1,
      loading: false,
      error: null,
      markRead,
      markAllRead,
      ...o,
    } as never);

  it('badge chưa đọc; mở danh sách, mã SC tô đậm; đánh dấu tất cả đã đọc', async () => {
    notifications();
    render(inRouter(<AdminNotificationBell />));
    const bell = screen.getByRole('button', { name: t('layout.topbar.notifications') });
    expect(bell).toHaveTextContent('1');
    await userEvent.click(bell);
    expect(screen.getByText('SC-261201-0001')).toHaveClass('font-mono-data');
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('layout.topbar.markAllRead')) }));
    expect(markAllRead).toHaveBeenCalled();
  });

  it('bấm thông báo có sự cố → đánh dấu đã đọc + mở nhật ký sự cố; không có sự cố → chỉ đánh dấu', async () => {
    notifications();
    render(inRouter(<AdminNotificationBell />));
    await userEvent.click(screen.getByRole('button', { name: t('layout.topbar.notifications') }));
    await userEvent.click(screen.getByText('Thông báo hệ thống'));
    expect(markRead).toHaveBeenCalledWith('n2');
    expect(screen.getByTestId('loc')).toHaveTextContent('/admin/overview');
    await userEvent.click(screen.getByText('Leo thang'));
    expect(markRead).toHaveBeenCalledWith('n1');
    expect(screen.getByTestId('loc')).toHaveTextContent('/admin/audit-trail?incident=i1');
  });

  it('đang tải / lỗi / trống', async () => {
    notifications({ loading: true, items: [], unreadCount: 0 });
    const { rerender } = render(inRouter(<AdminNotificationBell />));
    await userEvent.click(screen.getByRole('button', { name: t('layout.topbar.notifications') }));
    expect(screen.getByText(t('layout.topbar.loadingNotifications'))).toBeInTheDocument();
    notifications({ error: 'Mất kết nối', items: [], unreadCount: 0 });
    rerender(inRouter(<AdminNotificationBell />));
    expect(screen.getByText('Mất kết nối')).toBeInTheDocument();
    notifications({ items: [], unreadCount: 0 });
    rerender(inRouter(<AdminNotificationBell />));
    expect(screen.getByText(t('layout.topbar.noNotifications'))).toBeInTheDocument();
  });
});

describe('NotificationMessage / formatNotificationTime', () => {
  it('§39.6 tô đậm tiền tố [SC-…]; không có mã → giữ nguyên', () => {
    const { container, rerender } = render(<NotificationMessage message="[SC-261118-0003] Đội đã nhận lệnh" />);
    expect(within(container).getByText('SC-261118-0003')).toHaveClass('font-mono-data');
    expect(container).toHaveTextContent('SC-261118-0003 Đội đã nhận lệnh');
    rerender(<NotificationMessage message="Không có mã [SC-1] ở đầu" />);
    expect(container.querySelector('.font-mono-data')).toBeNull();
    expect(container).toHaveTextContent('Không có mã [SC-1] ở đầu');
  });

  it('trong ngày chỉ giờ:phút; ngày khác kèm ngày/tháng', () => {
    const today = new Date();
    today.setHours(9, 5, 0, 0);
    expect(formatNotificationTime(today.toISOString())).toBe(today.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }));
    const old = new Date('2026-01-02T03:04:00');
    expect(formatNotificationTime(old.toISOString())).toBe(
      old.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }),
    );
  });
});
