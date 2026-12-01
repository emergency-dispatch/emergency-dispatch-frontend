import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveMapPage } from '@/pages/operator/LiveMapPage';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { makeDispatchStore, mockStore } from '../../setup/dispatchStore';
import { makeIncident } from '../../setup/fixtures';
import { expectToast, t } from '../../setup/render';
import type { FieldRequestDto } from '@/types/fieldRequest';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useDispatchRoutes', () => ({ useDispatchRoutes: () => [] }));
vi.mock('@/hooks/useStationTeams', () => ({ useTeamByVehicle: () => new Map(), useStationTeams: () => ({ staff: [], teams: [] }) }));

// Panel con giả: hiện prop quan trọng + nút gọi callback.
const h = vi.hoisted(() => ({ props: {} as Record<string, Record<string, unknown>> }));
const backup = { id: 'fr1', incidentId: 'i-high', type: 'Backup', status: 'Open', quantity: 1 } as FieldRequestDto;
vi.mock('@/components/operator/livemap/LiveMapView', () => ({
  LiveMapView: (p: Record<string, unknown>) => {
    h.props.map = p;
    return <div data-testid="map">pick:{String(!!p.pickLocation)}</div>;
  },
}));
vi.mock('@/components/operator/livemap/DispatchIncidentList', () => ({
  DispatchIncidentList: (p: {
    selectedIncidentId: string | null;
    onSelectIncident: (id: string | null) => void;
    onServeFieldRequest: (r: FieldRequestDto) => void;
    onOpenLinked: (id: string) => void;
  }) => (
    <div data-testid="list">
      selected:{String(p.selectedIncidentId)}
      <button onClick={() => p.onSelectIncident('i-high')}>open-high</button>
      <button onClick={() => p.onServeFieldRequest(backup)}>serve</button>
      <button onClick={() => p.onOpenLinked('i-low')}>linked</button>
    </div>
  ),
}));
vi.mock('@/components/operator/livemap/DispatchRecommendPanel', () => ({
  DispatchRecommendPanel: (p: {
    selectedIncidentId: string;
    fieldRequest: FieldRequestDto | null;
    openLinkedKey?: number;
    attentionCount: number;
    caseBody?: React.ReactNode;
    onAssign: (targets: unknown[], algorithm: string, options?: unknown) => Promise<boolean>;
    onBack: () => void;
    onOpenDossier: () => void;
    onCancelIncident?: () => void;
  }) => (
    <div data-testid="detail">
      detail:{p.selectedIncidentId} request:{p.fieldRequest?.id ?? 'none'} linkedKey:{String(p.openLinkedKey)} attention:{p.attentionCount}
      {p.caseBody}
      <button onClick={() => void p.onAssign([{ teamId: 't1', teamName: 'Tổ A', unitType: 'FireTruck' }], 'nearest')}>assign-one</button>
      <button
        onClick={() =>
          void p.onAssign(
            [
              { teamId: 't1', teamName: 'Tổ A', unitType: 'FireTruck' },
              { teamId: 't2', teamName: 'Tổ B', unitType: 'Ambulance' },
            ],
            'load_aware',
            { notes: 'Ngoài kế hoạch' },
          )
        }
      >
        assign-many
      </button>
      <button onClick={p.onBack}>back</button>
      <button onClick={p.onOpenDossier}>dossier</button>
      <button onClick={p.onCancelIncident}>cancel-case</button>
    </div>
  ),
}));
vi.mock('@/components/operator/livemap/CaseDossierPanel', () => ({
  CaseDossierPanel: (p: { startCancelling: boolean; errorMsg: string | null; onBack: () => void; onCancelCase: (r: string, b: null, c: string) => void }) => (
    <div data-testid="dossier">
      cancelling:{String(p.startCancelling)} error:{String(p.errorMsg)}
      <button onClick={() => p.onCancelCase('Trùng ca khác', null, 'Duplicate')}>confirm-cancel</button>
      <button onClick={p.onBack}>dossier-back</button>
    </div>
  ),
}));
vi.mock('@/components/operator/livemap/ReadyTeamsCard', () => ({ ReadyTeamsCard: () => null }));
vi.mock('@/components/operator/livemap/CreateIncidentPanel', () => ({
  CreateIncidentPanel: (p: { onCreated: (info: unknown) => void; onClose: () => void }) => (
    <div data-testid="create">
      <button onClick={() => p.onCreated({ incidentId: 'i-new', title: 'Sự cố mới', message: 'Đã tạo', dispatchSucceeded: false, dispatchMessage: 'Không còn xe' })}>created</button>
      <button onClick={p.onClose}>close-create</button>
    </div>
  ),
}));
vi.mock('@/components/operator/livemap/GpsSimulatorPanel', () => ({ GpsSimulatorPanel: () => null }));

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname + loc.search + JSON.stringify(loc.state ?? null)}</div>;
}

const LIVE_MAP = '/dashboard/command-center/live-map';
const renderPage = (entry: string | { pathname: string; state?: unknown } = LIVE_MAP) =>
  render(
    <AuthContext.Provider value={{ user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path={LIVE_MAP} element={<LiveMapPage />} />
          <Route path="*" element={<Probe />} />
        </Routes>
        <Routes>
          <Route path={LIVE_MAP} element={<Probe />} />
        </Routes>
        <ToastHost />
      </MemoryRouter>
    </AuthContext.Provider>,
  );

beforeEach(() => {
  h.props = {};
  mockStore.current = makeDispatchStore({
    incidents: [
      makeIncident({ id: 'i-low', status: 'approved', severity: 1 }),
      makeIncident({ id: 'i-high', status: 'approved', severity: 3 }),
      makeIncident({ id: 'i-pending' }),
      makeIncident({ id: 'i-ai', aiPending: true }),
      makeIncident({ id: 'i-new', status: 'approved' }),
    ],
    fieldRequests: [backup],
  });
});

describe('LiveMapPage', () => {
  it('chưa gán trạm → hướng dẫn', () => {
    mockStore.current = makeDispatchStore({ stationNotAssigned: 'Chưa gán trạm' });
    renderPage();
    expect(screen.getByText('Chưa gán trạm')).toBeInTheDocument();
  });

  it('mở ở "Theo dõi ca", không tự mở ca nào; bản đồ chỉ nhận ca đã duyệt', () => {
    renderPage();
    expect(screen.getByTestId('list')).toHaveTextContent('selected:null');
    expect((h.props.map.dispatchIncidents as { id: string }[]).map((i) => i.id)).toEqual(['i-low', 'i-high', 'i-new']);
    expect(h.props.map.pickLocation).toBeNull();
  });

  it('chọn ca → Chi tiết ca (kèm số ca cần xử lý); quay lại → danh sách', async () => {
    renderPage();
    await userEvent.click(screen.getByText('open-high'));
    const detail = screen.getByTestId('detail');
    expect(detail).toHaveTextContent('detail:i-high');
    // i-low (chưa có tổ) + i-high (chưa có tổ, có yêu cầu chi viện) + i-new (chưa có tổ).
    expect(detail).toHaveTextContent('attention:3');
    expect(mockStore.current.setIncidentDrawerOpen).toHaveBeenLastCalledWith(true, 'left');
    await userEvent.click(screen.getByText('back'));
    expect(screen.getByTestId('list')).toHaveTextContent('selected:null');
  });

  it('giao một tổ cho ca đang chọn; lỗi hiện trong Chi tiết ca, đóng được', async () => {
    vi.mocked(mockStore.current.assignTeams).mockResolvedValueOnce({ ok: false, message: 'Tổ vừa bận' });
    renderPage();
    await userEvent.click(screen.getByText('open-high'));
    await userEvent.click(screen.getByText('assign-one'));
    expect(mockStore.current.assignTeams).toHaveBeenCalledWith([{ teamId: 't1', teamName: 'Tổ A', unitType: 'FireTruck' }], 'i-high', 'nearest', undefined);
    expect(await screen.findByText('Tổ vừa bận')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.incidentList.dismissError') }));
    expect(screen.queryByText('Tổ vừa bận')).not.toBeInTheDocument();
  });

  it('giao nhiều tổ một lệnh thành công → toast', async () => {
    renderPage();
    await userEvent.click(screen.getByText('open-high'));
    await userEvent.click(screen.getByText('assign-many'));
    expect(mockStore.current.assignTeams).toHaveBeenCalledWith(expect.any(Array), 'i-high', 'load_aware', { notes: 'Ngoài kế hoạch' });
    await expectToast(t('liveMap.plan.assignedMany', { count: 2 }));
  });

  it('Hồ sơ ca: hủy ca (mở sẵn phần hủy) → rejectIncident rồi về danh sách', async () => {
    renderPage();
    await userEvent.click(screen.getByText('open-high'));
    await userEvent.click(screen.getByText('cancel-case'));
    expect(screen.getByTestId('dossier')).toHaveTextContent('cancelling:true');
    await userEvent.click(screen.getByText('confirm-cancel'));
    expect(mockStore.current.rejectIncident).toHaveBeenCalledWith('i-high', 'Trùng ca khác', null, 'Duplicate');
    await waitFor(() => expect(screen.getByTestId('list')).toHaveTextContent('selected:null'));
  });

  it('Hồ sơ ca: hủy lỗi → báo trong hồ sơ; quay lại Chi tiết ca', async () => {
    vi.mocked(mockStore.current.rejectIncident).mockResolvedValueOnce({ ok: false, message: 'Ca đã đóng' });
    renderPage();
    await userEvent.click(screen.getByText('open-high'));
    await userEvent.click(screen.getByText('dossier'));
    expect(screen.getByTestId('dossier')).toHaveTextContent('cancelling:false');
    await userEvent.click(screen.getByText('confirm-cancel'));
    expect(await screen.findByText(/error:Ca đã đóng/)).toBeInTheDocument();
    await userEvent.click(screen.getByText('dossier-back'));
    expect(screen.queryByTestId('dossier')).not.toBeInTheDocument();
    expect(screen.getByTestId('detail')).toHaveTextContent('detail:i-high');
  });

  it('§21.2 "Đáp ứng" yêu cầu chi viện → mở ca ở chế độ đáp ứng', async () => {
    renderPage();
    await userEvent.click(screen.getByText('serve'));
    expect(screen.getByTestId('detail')).toHaveTextContent('detail:i-high request:fr1');
  });

  it('BR-07 "Xem trùng" → mở ca và mở sẵn hộp báo cáo trùng', async () => {
    renderPage();
    await userEvent.click(screen.getByText('linked'));
    expect(screen.getByTestId('detail')).toHaveTextContent('detail:i-low');
    expect(screen.getByTestId('detail')).toHaveTextContent('linkedKey:1');
  });

  describe('deep link focusIncidentId', () => {
    it('ca đã duyệt → Chi tiết ca (openLinked → mở hộp báo cáo trùng)', async () => {
      renderPage({ pathname: LIVE_MAP, state: { focusIncidentId: 'i-low', openLinked: true } });
      await waitFor(() => expect(screen.getByTestId('detail')).toHaveTextContent('detail:i-low'));
      expect(screen.getByTestId('detail')).toHaveTextContent('linkedKey:1');
    });

    it('ca chờ người thẩm định → sang Hàng đợi, mở sẵn ca', async () => {
      renderPage({ pathname: LIVE_MAP, state: { focusIncidentId: 'i-pending' } });
      await waitFor(() =>
        expect(screen.getByTestId('loc')).toHaveTextContent('/dashboard/command-center/incidents{"openIncidentId":"i-pending"}'),
      );
    });

    it('ca AI đang phân tích (tự điều phối bật) → Hàng đợi tab "AI"', async () => {
      mockStore.current = makeDispatchStore({ ...mockStore.current, autoDispatchSettings: { enabled: true, minConfidence: 0.9 } });
      renderPage({ pathname: LIVE_MAP, state: { focusIncidentId: 'i-ai' } });
      await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/dashboard/command-center/incidents{"queueTab":"ai"}'));
    });
  });

  describe('tạo sự cố (?create=1)', () => {
    it('form tạo + bản đồ chọn vị trí; tạo xong → đóng form, mở ca mới, thông báo điều xe thất bại không tự ẩn', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      renderPage(`${LIVE_MAP}?create=1`);
      expect(screen.getByTestId('create')).toBeInTheDocument();
      expect(screen.getByTestId('map')).toHaveTextContent('pick:true');
      act(() => screen.getByText('created').click());
      expect(screen.queryByTestId('create')).not.toBeInTheDocument();
      expect(screen.getByTestId('detail')).toHaveTextContent('detail:i-new');
      const notice = screen.getByText('Đã tạo').closest('[role="status"]')!;
      expect(notice).toHaveTextContent('Không còn xe');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000);
      });
      expect(screen.getByText('Đã tạo')).toBeInTheDocument();
      vi.useRealTimers();
      await userEvent.click(screen.getByRole('button', { name: t('common.close') }));
      expect(screen.queryByText('Đã tạo')).not.toBeInTheDocument();
    });

    it('đóng form tạo → bỏ ?create, giữ tham số khác', async () => {
      renderPage(`${LIVE_MAP}?create=1&x=1`);
      await userEvent.click(screen.getByText('close-create'));
      expect(screen.getAllByTestId('loc').slice(-1)[0]).toHaveTextContent(`${LIVE_MAP}?x=1`);
      expect(screen.queryByTestId('create')).not.toBeInTheDocument();
    });
  });
});
