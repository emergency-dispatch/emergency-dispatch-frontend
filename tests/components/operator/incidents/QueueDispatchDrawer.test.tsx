import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueueDispatchDrawer } from '@/components/operator/incidents/QueueDispatchDrawer';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { dispatchService } from '@/services/dispatchService';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { makeIncident } from '../../../setup/fixtures';
import { expectToast, t } from '../../../setup/render';
import type { RecommendedUnitResponseDto } from '@/types/dispatch';
import type { Vehicle } from '@/types/vehicle';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({
  useTeamByVehicle: () => new Map(),
  useStationTeams: () => ({ staff: [], teams: [] }),
  useAssignmentTeam: () => () => null,
}));
vi.mock('@/services/dispatchService', () => ({ dispatchService: { getRecommendations: vi.fn() } }));

const rec = vi.mocked(dispatchService.getRecommendations);

const v = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v', plate: 'X', type: 'fire_truck', unitType: 'FireTruck', status: 'available', stationId: 'st-1', stationName: 'Trạm 1', incidentId: null, assignmentId: null, lat: 10.84, lng: 106.8, ...o }) as Vehicle;

const row = (o: Partial<RecommendedUnitResponseDto>): RecommendedUnitResponseDto =>
  ({
    stationTeamId: 't1',
    stationTeamName: 'Tổ Alpha',
    teamStaffCount: 3,
    rescueUnitId: 'v1',
    plateNumber: '51A-1',
    unitType: 'FireTruck',
    status: 'Available',
    stationId: 'st-1',
    stationName: 'Trạm 1',
    currentLat: 10.84,
    currentLng: 106.8,
    distanceKm: 2.04,
    roadDistanceKm: 2.6,
    estimatedEtaMinutes: 4.4,
    activeTasksCount: 0,
    stationLoad: 0.25,
    stationActiveMissions: 1,
    cost: 0.31,
    score: 0.69,
    searchRadiusKm: 10,
    radiusExpanded: false,
    algorithmUsed: 'NearestAvailable',
    recommendationReason: '',
    isApproximate: false,
    isSupportUnit: false,
    ...o,
  }) as RecommendedUnitResponseDto;

const ROWS = [
  row({}),
  row({ stationTeamId: 't2', stationTeamName: 'Tổ Bravo', rescueUnitId: 'v2', plateNumber: '51A-2', unitType: 'Ambulance' }),
  row({ stationTeamId: 't9', stationTeamName: 'Tổ Bạn', rescueUnitId: 'v9', plateNumber: '99H-9', stationId: 'st-9', stationName: 'Trạm Bạn', isSupportUnit: true }),
];

const props = (o: Partial<ComponentProps<typeof QueueDispatchDrawer>> = {}): ComponentProps<typeof QueueDispatchDrawer> => ({
  incidentId: 'i1',
  onClose: vi.fn(),
  onOpenLiveMap: vi.fn(),
  pendingCount: 0,
  onNextCase: vi.fn(),
  onPlanComplete: vi.fn(),
  ...o,
});

const auth = { user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType;
const tree = (p: ComponentProps<typeof QueueDispatchDrawer>) => (
  <AuthContext.Provider value={auth}>
    <MemoryRouter>
      <QueueDispatchDrawer {...p} />
      <ToastHost />
    </MemoryRouter>
  </AuthContext.Provider>
);
const renderDrawer = (p: ComponentProps<typeof QueueDispatchDrawer>) => render(tree(p));

const teamCard = (name: string) => screen.getByText(name).closest('li, .rounded-lg, .rounded-xl') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  mockStore.current = makeDispatchStore({
    vehicles: [v({ id: 'v1', plate: '51A-1' }), v({ id: 'v2', plate: '51A-2', unitType: 'Ambulance', type: 'ambulance' })],
    stations: [{ id: 'st-1', name: 'Trạm 1', lat: 10.85, lng: 106.79 }] as never,
    incidents: [makeIncident({ id: 'i1', title: 'Cháy xưởng', status: 'approved', severity: 2 })],
  });
  rec.mockResolvedValue({ success: true, message: '', data: ROWS } as never);
});

describe('QueueDispatchDrawer – bước "Điều xe" sau khi duyệt (FR-OP-04)', () => {
  it('ca đã duyệt chưa có tổ: tải gợi ý NearestAvailable, danh sách xếp hạng, chưa giao → "Để sau"', async () => {
    renderDrawer(props());
    expect(screen.getByRole('complementary', { name: t('incidents.dispatchStep.kicker') })).toBeInTheDocument();
    expect(screen.getByText('Cháy xưởng')).toBeInTheDocument();
    expect(screen.getByText(t('incidents.dispatchStep.noneAssigned'))).toBeInTheDocument();
    expect(await screen.findByText('Tổ Alpha')).toBeInTheDocument();
    expect(rec).toHaveBeenCalledWith('i1', 'NearestAvailable', undefined);
    expect(screen.getByText(t('liveMap.recommend.supportUnit', { station: 'Trạm Bạn' }))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('incidents.dispatchStep.finish') })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.dispatchStep.later') }));
    expect(screen.getByRole('button', { name: t('incidents.dispatchStep.openLiveMap') })).toBeEnabled();
  });

  it('giao một tổ trạm mình → assignTeams(tổ, chức năng, thuật toán); lỗi → hiện trong drawer', async () => {
    vi.mocked(mockStore.current.assignTeams).mockResolvedValueOnce({ ok: false, message: 'Tổ vừa bận' });
    renderDrawer(props());
    await screen.findByText('Tổ Alpha');
    await userEvent.click(within(teamCard('Tổ Alpha')).getByRole('button', { name: t('liveMap.recommend.assign') }));
    expect(mockStore.current.assignTeams).toHaveBeenCalledWith(
      [{ teamId: 't1', teamName: 'Tổ Alpha', unitType: 'FireTruck' }],
      'i1',
      'nearest',
      undefined,
    );
    expect(await screen.findByText('Tổ vừa bận')).toBeInTheDocument();
  });

  it('tổ trạm khác → hỏi xác nhận điều hỗ trợ; hủy thì không giao', async () => {
    renderDrawer(props());
    await screen.findByText('Tổ Bạn');
    await userEvent.click(within(teamCard('Tổ Bạn')).getByRole('button', { name: t('liveMap.recommend.assign') }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(t('liveMap.support.confirmTitle', { station: 'Trạm Bạn' }));
    await userEvent.click(within(dialog).getByRole('button', { name: t('liveMap.offPlan.cancel') }));
    expect(mockStore.current.assignTeams).not.toHaveBeenCalled();
  });

  it('đổi thuật toán Load-Aware → tải lại gợi ý', async () => {
    renderDrawer(props());
    await screen.findByText('Tổ Alpha');
    await userEvent.click(screen.getByRole('radio', { name: t('enums.algorithm.load_aware.label') }));
    await waitFor(() => expect(rec).toHaveBeenLastCalledWith('i1', 'LoadAware', undefined));
  });

  it('Cấp 2 đã đủ tổ (BR-14) → không gợi ý; còn ca chờ → nút "Ca tiếp theo (N)"', async () => {
    mockStore.current = makeDispatchStore({
      ...mockStore.current,
      vehicles: [v({ id: 'v1', plate: '51A-1', status: 'en_route', incidentId: 'i1' })],
      incidents: [makeIncident({ id: 'i1', title: 'Cháy xưởng', status: 'approved', severity: 2, assignedVehicleIds: ['v1'] })],
    });
    const p = props({ pendingCount: 3 });
    renderDrawer(p);
    expect(screen.getAllByText(t('incidents.dispatchStep.fullLevel12')).length).toBeGreaterThan(0);
    expect(rec).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.dispatchStep.nextCase', { count: 3 }) }));
    expect(p.onNextCase).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.dispatchStep.followLiveMap') }));
    expect(p.onOpenLiveMap).toHaveBeenCalledWith('i1');
    // Mở ra đã đủ → không tự chuyển Live Map
    expect(p.onPlanComplete).not.toHaveBeenCalled();
  });

  it('vừa giao đủ khi Hàng đợi trống → onPlanComplete (tự sang Live Map)', async () => {
    const p = props({ pendingCount: 0 });
    const { rerender } = renderDrawer(p);
    await screen.findByText('Tổ Alpha');
    mockStore.current = makeDispatchStore({
      ...mockStore.current,
      incidents: [makeIncident({ id: 'i1', title: 'Cháy xưởng', status: 'approved', severity: 2, assignedVehicleIds: ['v1'] })],
    });
    rerender(tree(p));
    await waitFor(() => expect(p.onPlanComplete).toHaveBeenCalledWith('i1'));
  });

  it('có kế hoạch điều xe → chia nhóm theo chức năng, giao nhiều tổ một lệnh → toast', async () => {
    mockStore.current = makeDispatchStore({
      ...mockStore.current,
      vehicleLimitFor: () => ({
        max: 2,
        planLevel: 'Level2',
        planUnits: [
          { unitTypeCode: 'FireTruck', quantity: 1, priority: 1 },
          { unitTypeCode: 'Ambulance', quantity: 1, priority: 2 },
        ],
      }),
    });
    renderDrawer(props());
    expect(await screen.findByText(t('liveMap.plan.group', { type: t('enums.unitType.FireTruck') }))).toBeInTheDocument();
    expect(rec).toHaveBeenCalledWith('i1', 'NearestAvailable', undefined);
    const assignMany = await screen.findByRole('button', { name: t('liveMap.plan.assignSelected', { count: 2 }) });
    await userEvent.click(assignMany);
    expect(mockStore.current.assignTeams).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ teamId: 't1', unitType: 'FireTruck' }),
        expect.objectContaining({ teamId: 't2', unitType: 'Ambulance' }),
      ]),
      'i1',
      'nearest',
      undefined,
    );
    await expectToast(t('liveMap.plan.assignedMany', { count: 2 }));
  });

  it('ca bị hủy / chuyển trạm khi đang mở → báo không điều xe được, không gọi gợi ý', () => {
    mockStore.current = makeDispatchStore({ incidents: [makeIncident({ id: 'i1', status: 'pending' })] });
    renderDrawer(props());
    expect(screen.getByText(t('incidents.dispatchStep.unavailable'))).toBeInTheDocument();
    expect(rec).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: t('incidents.dispatchStep.openLiveMap') })).toBeDisabled();
  });
});
