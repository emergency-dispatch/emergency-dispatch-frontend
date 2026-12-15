import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '@/pages/HomePage';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { playCitizenRescueChime } from '@/components/citizen';
import { incidentService } from '@/services/incidentService';
import { liveMapService } from '@/services/liveMapService';
import { mapboxService } from '@/services/mapboxService';
import { notificationService } from '@/services/notificationService';
import { HubEvents, incidentHubService, trackingHubService } from '@/services/realtime/incidentHubService';
import { UserRole } from '@/types/auth';
import { t } from '../setup/render';

// Modal Citizen đã có test riêng → thay bằng bản giả để kiểm tra trang mở đúng modal.
vi.mock('@/components/citizen', () => ({
  SosModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog">sos-modal</div> : null),
  CitizenReportsModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog">reports-modal</div> : null),
  CitizenPhoneModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog">phone-modal</div> : null),
  CitizenRescueAlertModal: ({ alert }: { alert: { kind: string; title: string; incidentId?: string | null } | null }) =>
    alert ? (
      <div role="alertdialog" data-kind={alert.kind} data-incident={alert.incidentId ?? ''}>
        {alert.title}
      </div>
    ) : null,
  playCitizenRescueChime: vi.fn(),
}));
vi.mock('@/components/profile/UserProfileModal', () => ({
  UserProfileModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog">profile-modal</div> : null),
}));
vi.mock('@/services/incidentService', () => ({
  incidentService: { getById: vi.fn(), getMyReports: vi.fn(), getTracking: vi.fn(), getCitizenMapIncidentByAlert: vi.fn() },
}));
vi.mock('@/services/notificationService', () => ({ notificationService: { list: vi.fn(), markRead: vi.fn() } }));
vi.mock('@/services/liveMapService', async (orig) => ({
  ...(await orig<typeof import('@/services/liveMapService')>()),
  liveMapService: { getStations: vi.fn(), getRescueUnits: vi.fn(), getServiceArea: vi.fn(), getActiveTrafficJams: vi.fn() },
}));
vi.mock('@/services/mapboxService', async (orig) => ({
  ...(await orig<typeof import('@/services/mapboxService')>()),
  mapboxService: { reverseGeocode: vi.fn() },
}));

const logout = vi.fn().mockResolvedValue(undefined);
const hubHandlers = new Map<string, (payload: unknown) => unknown>();

function LoginProbe() {
  const loc = useLocation();
  return <div data-testid="login">{JSON.stringify(loc.state ?? null)}</div>;
}

const renderHome = (user: Partial<AuthContextType['user']> | null = null) =>
  render(
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, logout } as unknown as AuthContextType}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );

const citizen = { id: 'c', fullName: 'Dân A', role: UserRole.Citizen, phoneNumber: '0981234567', email: 'a@b' };

/** Gọi handler hub đã đăng ký (giả lập backend đẩy sự kiện). */
const emit = async (event: string, payload: unknown) => {
  const handler = hubHandlers.get(event);
  expect(handler, `chưa đăng ký ${event}`).toBeDefined();
  await act(async () => {
    await handler!(payload);
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  hubHandlers.clear();
  vi.mocked(liveMapService.getStations).mockResolvedValue([]);
  vi.mocked(liveMapService.getRescueUnits).mockResolvedValue([]);
  vi.mocked(liveMapService.getServiceArea).mockResolvedValue({ enabled: true, name: 'SHTP', centerLat: 10.84, centerLng: 106.8, radiusKm: 4.5 });
  vi.mocked(liveMapService.getActiveTrafficJams).mockResolvedValue([]);
  vi.mocked(incidentService.getMyReports).mockResolvedValue({ success: true, message: '', data: { items: [] } } as never);
  vi.mocked(incidentService.getById).mockResolvedValue({ success: true, message: '', data: { viewedAsDuplicateReporter: false } } as never);
  vi.mocked(notificationService.list).mockResolvedValue({ items: [] } as never);
  vi.mocked(notificationService.markRead).mockResolvedValue();
  for (const hub of [incidentHubService, trackingHubService]) {
    vi.spyOn(hub, 'start').mockResolvedValue(false);
    vi.spyOn(hub, 'stop').mockResolvedValue();
    vi.spyOn(hub, 'invoke').mockResolvedValue(null);
    vi.spyOn(hub, 'onReconnected').mockReturnValue(() => {});
  }
  vi.spyOn(trackingHubService, 'on').mockReturnValue(() => {});
  vi.spyOn(incidentHubService, 'on').mockImplementation(((event: string, cb: (payload: unknown) => unknown) => {
    hubHandlers.set(event, cb);
    return () => hubHandlers.delete(event);
  }) as never);
});

describe('HomePage', () => {
  it('khách: hiện landing, nút đăng nhập, không có cảnh báo SĐT', () => {
    renderHome();
    expect(screen.getAllByText(t('citizen.layout.signIn')).length).toBeGreaterThan(0);
    expect(screen.getByText(t('citizen.landing.heroSubtitle'))).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Cảnh báo bổ sung số điện thoại' })).not.toBeInTheDocument();
  });

  it('khách bấm SOS → chuyển tới đăng nhập kèm lời nhắc (không mở modal)', async () => {
    renderHome();
    await userEvent.click(screen.getAllByText(t('citizen.layout.reportSos'))[0]);
    expect(screen.queryByText('sos-modal')).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId('login').textContent!)).toEqual({ message: t('citizen.sos.authRequiredPrompt') });
  });

  it('Citizen đã đăng nhập bấm SOS → mở modal SOS', async () => {
    renderHome(citizen);
    await userEvent.click(screen.getAllByText(t('citizen.layout.reportSos'))[0]);
    expect(screen.getByRole('dialog')).toHaveTextContent('sos-modal');
  });

  it('Citizen chưa có SĐT → cảnh báo, mở modal bổ sung SĐT', async () => {
    renderHome({ ...citizen, phoneNumber: '' });
    const aside = screen.getByRole('complementary', { name: 'Cảnh báo bổ sung số điện thoại' });
    await userEvent.click(within(aside).getByRole('button'));
    expect(screen.getByRole('dialog')).toHaveTextContent('phone-modal');
  });

  it('Operator không thấy cảnh báo SĐT, không nghe thông báo Citizen; menu người dùng có đăng xuất', async () => {
    renderHome({ id: 'o', fullName: 'Op Lan', role: UserRole.Operator, phoneNumber: '', email: 'op@resq.vn' });
    expect(screen.queryByRole('complementary', { name: 'Cảnh báo bổ sung số điện thoại' })).not.toBeInTheDocument();
    expect(notificationService.list).not.toHaveBeenCalled();
    // Bản đồ radar có thể vẫn nghe sự kiện, nhưng trang không bật pop-up Citizen cho Operator.
    const handler = hubHandlers.get(HubEvents.ReceiveAssignmentStatus);
    if (handler) await act(async () => void (await handler({ id: 'a1', incidentId: 'i1', status: 'Accepted' })));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(playCitizenRescueChime).not.toHaveBeenCalled();
    await userEvent.click(screen.getAllByText('Op Lan')[0]);
    await userEvent.click(screen.getAllByText(t('citizen.layout.signOut'))[0]);
    expect(logout).toHaveBeenCalled();
  });

  it('lấy vị trí GPS khi mở trang và lưu kèm địa chỉ', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 10.85, longitude: 106.81 } } as GeolocationPosition));
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true });
    vi.mocked(mapboxService.reverseGeocode).mockResolvedValue('Lô E2a');
    renderHome();
    await waitFor(() => expect(JSON.parse(localStorage.getItem('resq_citizen_coords') ?? '{}')).toMatchObject({ lat: 10.85, lng: 106.81, address: 'Lô E2a' }));
    Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
  });

  describe('thông báo realtime cho Citizen', () => {
    // Bản rút gọn backend gửi nhóm theo dõi sự cố (SignalRRealtimeNotifier.AssignmentStatusChangedAsync), enum dạng chuỗi.
    const accepted = { id: 'a1', incidentId: 'i1', rescueUnitPlate: '51A-123', rescueUnitType: 'FireTruck', status: 'Accepted' };

    it('đội nhận lệnh (ReceiveAssignmentStatus Accepted) → chuông + pop-up, cùng lượt chỉ báo một lần', async () => {
      renderHome(citizen);
      expect(incidentHubService.start).toHaveBeenCalled();
      await emit(HubEvents.ReceiveAssignmentStatus, accepted);
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveAttribute('data-kind', 'accepted');
      expect(dialog).toHaveAttribute('data-incident', 'i1');
      expect(incidentService.getById).toHaveBeenCalledWith('i1');
      expect(playCitizenRescueChime).toHaveBeenCalledTimes(1);
      await emit(HubEvents.ReceiveAssignmentStatus, accepted);
      expect(playCitizenRescueChime).toHaveBeenCalledTimes(1);
    });

    it('trạng thái khác Accepted → bỏ qua', async () => {
      renderHome(citizen);
      await emit(HubEvents.ReceiveAssignmentStatus, { ...accepted, status: 'EnRoute' });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(playCitizenRescueChime).not.toHaveBeenCalled();
    });

    it('người báo trùng (viewedAsDuplicateReporter) → không bật pop-up đội nhận lệnh', async () => {
      vi.mocked(incidentService.getById).mockResolvedValue({ success: true, message: '', data: { viewedAsDuplicateReporter: true } } as never);
      renderHome(citizen);
      await emit(HubEvents.ReceiveAssignmentStatus, accepted);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(playCitizenRescueChime).not.toHaveBeenCalled();
    });

    it('thông báo xác nhận báo cáo trùng → pop-up "đã có người báo"', async () => {
      renderHome(citizen);
      await emit(HubEvents.ReceiveNotification, {
        id: 'n1',
        type: 'StatusUpdate',
        title: 'Báo cáo trùng',
        message: 'Báo cáo của bạn trùng với sự cố đang xử lý',
        incidentId: 'i1',
      });
      expect(await screen.findByRole('alertdialog')).toHaveAttribute('data-kind', 'duplicate_confirmed');
      expect(playCitizenRescueChime).toHaveBeenCalledTimes(1);
    });

    it('cảnh báo sự cố khu vực (NotificationType.CitizenIncidentAlert) → thẻ thông báo, đóng thì đánh dấu đã đọc', async () => {
      renderHome(citizen);
      await emit(HubEvents.ReceiveNotification, {
        id: 'n2',
        type: 'CitizenIncidentAlert',
        message: 'Có sự cố tại Đường D1, Khu Công nghệ cao.',
        dataJson: JSON.stringify({ type: 'citizen_incident_alert', publicAlertId: 'pa1' }),
      });
      const toast = screen.getByRole('complementary', { name: 'Thông báo sự cố khu vực' });
      expect(toast).toHaveTextContent('Có sự cố tại Đường D1, Khu Công nghệ cao.');
      expect(toast).not.toHaveTextContent('ùn tắc');
      expect(JSON.parse(localStorage.getItem('resq_seen_citizen_alerts_c')!)).toEqual(['pa1']);
      expect(playCitizenRescueChime).not.toHaveBeenCalled();
      await userEvent.click(within(toast).getByRole('button', { name: 'Đóng thông báo' }));
      expect(screen.queryByRole('complementary', { name: 'Thông báo sự cố khu vực' })).not.toBeInTheDocument();
      expect(notificationService.markRead).toHaveBeenCalledWith('n2');
    });

    it('mở trang: cảnh báo khu vực chưa đọc còn hiệu lực → chỉ kèm cảnh báo ùn tắc khi Operator xác nhận có điểm ùn tắc', async () => {
      vi.mocked(notificationService.list).mockResolvedValue({
        items: [
          { id: 'n0', isRead: true, type: 'CitizenIncidentAlert', message: 'cũ', dataJson: JSON.stringify({ publicAlertId: 'old' }) },
          { id: 'n3', isRead: false, type: 'CitizenIncidentAlert', message: 'Có sự cố tại Đường D1', dataJson: JSON.stringify({ publicAlertId: 'pa3' }) },
        ],
      } as never);
      vi.mocked(incidentService.getCitizenMapIncidentByAlert).mockResolvedValue({
        id: 'inc-3',
        latitude: 10.8441,
        longitude: 106.8089,
        eventType: 'FireExplosion',
        area: 'Đường D1',
        message: 'Có sự cố tại Đường D1.',
      } as never);
      vi.mocked(liveMapService.getActiveTrafficJams).mockResolvedValue([
        { id: 'tj-1', lat: 10.8443, lng: 106.809, status: 'active' } as never,
      ]);
      renderHome(citizen);
      const toast = await screen.findByRole('complementary', { name: 'Thông báo sự cố khu vực' });
      expect(toast).toHaveTextContent('Có hỏa hoạn tại Đường D1.');
      expect(toast).toHaveTextContent('ùn tắc');
      expect(incidentService.getCitizenMapIncidentByAlert).toHaveBeenCalledWith('pa3');
      expect(incidentService.getCitizenMapIncidentByAlert).not.toHaveBeenCalledWith('old');
    });
  });
});
