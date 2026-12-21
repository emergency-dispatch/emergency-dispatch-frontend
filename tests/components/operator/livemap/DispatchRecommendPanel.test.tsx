import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DispatchRecommendPanel } from '@/components/operator/livemap/DispatchRecommendPanel';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { useStationTeams, useTeamByVehicle } from '@/hooks/useStationTeams';
import { dispatchService } from '@/services/dispatchService';
import { incidentService } from '@/services/incidentService';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { makeIncident } from '../../../setup/fixtures';
import { expectToast, t } from '../../../setup/render';
import type { RecommendedUnitResponseDto } from '@/types/dispatch';
import type { FieldRequestDto } from '@/types/fieldRequest';
import type { Vehicle } from '@/types/vehicle';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({ useTeamByVehicle: vi.fn(), useStationTeams: vi.fn() }));
vi.mock('@/services/dispatchService', () => ({ dispatchService: { getRecommendations: vi.fn() } }));
vi.mock('@/services/incidentService', () => ({ incidentService: { getAuditTrail: vi.fn(), getSupplements: vi.fn() } }));

const rec = vi.mocked(dispatchService.getRecommendations);

const v = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v', plate: 'X', type: 'fire_truck', unitType: 'FireTruck', status: 'available', stationId: 'st-1', stationName: 'Trạm 1', incidentId: null, assignmentId: null, lat: 0, lng: 0, ...o }) as Vehicle;

/** Một dòng gợi ý = (tổ, chức năng) — cùng cấu trúc RecommendedUnitResponseDto của backend (§34). */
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

const rows = [
  row({}),
  // Tổ Alpha có thêm chức năng thứ 2 → gom thành một thẻ, chọn chức năng.
  row({ rescueUnitId: 'v5', plateNumber: '51A-5', unitType: 'Ambulance', roadDistanceKm: 3.1 }),
  row({ stationTeamId: 't2', stationTeamName: 'Tổ Bravo', rescueUnitId: 'v2', plateNumber: '51A-2', roadDistanceKm: null, distanceKm: 3.4, estimatedEtaMinutes: 7 }),
  row({ stationTeamId: 't9', stationTeamName: 'Tổ Bạn', rescueUnitId: 'v9', plateNumber: '99H-9', stationId: 'st-9', stationName: 'Trạm Bạn', isSupportUnit: true, searchRadiusKm: 20, radiusExpanded: true }),
];

const props = (o: Partial<ComponentProps<typeof DispatchRecommendPanel>> = {}): ComponentProps<typeof DispatchRecommendPanel> => ({
  selectedIncidentId: 'i1',
  assigningTeamId: null,
  onAssign: vi.fn(() => Promise.resolve(true)),
  onBack: vi.fn(),
  onOpenDossier: vi.fn(),
  attentionCount: 0,
  ...o,
});

const renderPanel = (p: ComponentProps<typeof DispatchRecommendPanel>) =>
  render(
    <AuthContext.Provider value={{ user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType}>
      <MemoryRouter>
        <DispatchRecommendPanel {...p} />
        <ToastHost />
      </MemoryRouter>
    </AuthContext.Provider>,
  );

const card = (teamName: string) => screen.getByText(teamName).closest('.rounded-lg') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useTeamByVehicle).mockReturnValue(new Map());
  vi.mocked(useStationTeams).mockReturnValue({ staff: [], teams: [] });
  vi.mocked(incidentService.getAuditTrail).mockResolvedValue({ items: [], totalCount: 0 } as never);
  vi.mocked(incidentService.getSupplements).mockResolvedValue({ success: true, message: '', data: [] } as never);
  mockStore.current = makeDispatchStore({
    vehicles: [v({ id: 'v1', plate: '51A-1' }), v({ id: 'v2', plate: '51A-2' }), v({ id: 'vx', status: 'en_route', incidentId: 'i2' })],
    incidents: [
      makeIncident({ id: 'i1', title: 'Cháy xưởng', status: 'approved', severity: 3, source: 'PhoneCall' }),
      makeIncident({ id: 'i2', title: 'Va chạm', status: 'approved', severity: 1, assignedVehicleIds: ['vx'] }),
      makeIncident({ id: 'i3', title: 'Xong', status: 'completed' }),
    ],
    escalatedIncidentIds: new Set(['i1']),
  });
  rec.mockResolvedValue({ success: true, message: '', data: rows } as never);
});

describe('DispatchRecommendPanel', () => {
  it('chưa chọn sự cố → hướng dẫn, không gọi API', () => {
    renderPanel(props({ selectedIncidentId: null }));
    expect(screen.getByText(t('liveMap.recommend.emptyLine1'), { exact: false })).toBeInTheDocument();
    expect(rec).not.toHaveBeenCalled();
  });

  it('ca chưa có tổ: tải gợi ý NearestAvailable, gom theo tổ; quãng đường đường bộ / ước lượng, ETA, tổ trạm khác', async () => {
    renderPanel(props());
    expect(rec).toHaveBeenCalledWith('i1', 'NearestAvailable', undefined);
    expect(await screen.findByText('Tổ Alpha')).toBeInTheDocument();
    // Leo thang → bán kính nhân đôi.
    expect(screen.getByText(t('liveMap.recommend.radiusDoubled'))).toBeInTheDocument();
    const alpha = card('Tổ Alpha');
    // Tổ nhiều chức năng → chọn 1 (§34).
    expect(within(alpha).getAllByRole('radio').map((r) => r.textContent)).toEqual([t('enums.unitType.FireTruck'), t('enums.unitType.Ambulance')]);
    expect(alpha).toHaveTextContent(t('liveMap.recommend.distance', { km: '2.6' }));
    expect(alpha).toHaveTextContent(t('liveMap.recommend.etaShort', { count: 4 }));
    expect(alpha).not.toHaveTextContent(t('liveMap.recommend.approximate'));
    // Không có quãng đường bộ → đường chim bay + "ước lượng".
    expect(card('Tổ Bravo')).toHaveTextContent(`${t('liveMap.recommend.distance', { km: '3.4' })}${t('liveMap.recommend.approximate')}`);
    expect(card('Tổ Bạn')).toHaveTextContent(t('liveMap.recommend.supportUnit', { station: 'Trạm Bạn' }));
    // Thẻ ca: mã, tiêu đề, nhãn leo thang.
    expect(screen.getByText('SC-261201-0001')).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.recommend.escalated'))).toBeInTheDocument();
  });

  it('giao một tổ: gửi tổ + chức năng đang chọn', async () => {
    const p = props();
    renderPanel(p);
    const alpha = await screen.findByText('Tổ Alpha').then(() => card('Tổ Alpha'));
    await userEvent.click(within(alpha).getByRole('radio', { name: t('enums.unitType.Ambulance') }));
    await userEvent.click(within(alpha).getByRole('button', { name: t('liveMap.recommend.assign') }));
    expect(p.onAssign).toHaveBeenCalledWith([{ teamId: 't1', teamName: 'Tổ Alpha', unitType: 'Ambulance' }], 'nearest', undefined);
  });

  it('tổ trạm khác → hỏi xác nhận trước khi điều hỗ trợ; hủy thì không giao', async () => {
    const p = props();
    renderPanel(p);
    await screen.findByText('Tổ Bạn');
    await userEvent.click(within(card('Tổ Bạn')).getByRole('button', { name: t('liveMap.support.assign') }));
    let dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(t('liveMap.support.confirmTitle', { station: 'Trạm Bạn' }));
    await userEvent.click(within(dialog).getByRole('button', { name: t('liveMap.support.cancel') }));
    expect(p.onAssign).not.toHaveBeenCalled();

    await userEvent.click(within(card('Tổ Bạn')).getByRole('button', { name: t('liveMap.support.assign') }));
    dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: t('liveMap.support.confirm') }));
    await waitFor(() => expect(p.onAssign).toHaveBeenCalledWith([{ teamId: 't9', teamName: 'Tổ Bạn', unitType: 'FireTruck' }], 'nearest', undefined));
  });

  it('đổi thuật toán Load-Aware → tải lại, hiện chi phí và giao theo thuật toán', async () => {
    const p = props();
    renderPanel(p);
    await screen.findByText('Tổ Alpha');
    await userEvent.click(screen.getByRole('radio', { name: t('enums.algorithm.load_aware.label') }));
    await waitFor(() => expect(rec).toHaveBeenLastCalledWith('i1', 'LoadAware', undefined));
    await waitFor(() => expect(card('Tổ Bravo')).toHaveTextContent('· 0.31'));
    await userEvent.click(within(card('Tổ Bravo')).getByRole('button', { name: t('liveMap.recommend.assign') }));
    expect(p.onAssign).toHaveBeenCalledWith([{ teamId: 't2', teamName: 'Tổ Bravo', unitType: 'FireTruck' }], 'load_aware', undefined);
  });

  it('Cấp 1 đã đủ tổ (BR-14) → không gợi ý; giao thêm cần lý do ≥ 5 ký tự, gửi allowExtraUnits', async () => {
    const p = props({ selectedIncidentId: 'i2' });
    renderPanel(p);
    expect(screen.getByText(t('liveMap.recommend.maxReached', { max: 1 }))).toBeInTheDocument();
    expect(rec).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.recommend.addExtra')) }));
    expect(await screen.findByText('Tổ Alpha')).toBeInTheDocument();
    // Thẻ tập trung "Giao thêm tổ": tick ô Chọn rồi bấm nút đáy "Điều phối N tổ".
    expect(screen.getByText(t('liveMap.recommend.extraTitle', { level: 1 }))).toBeInTheDocument();
    await userEvent.click(within(card('Tổ Bravo')).getByRole('checkbox'));
    const assign = screen.getByRole('button', { name: t('liveMap.fieldRequests.assignSelected', { count: 1 }) });
    expect(assign).toBeDisabled();
    expect(screen.getByText(t('liveMap.recommend.extraNeedReason'))).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.recommend.minChars', { min: 5, length: 0 }))).toBeInTheDocument();
    // Biên 4 ký tự (TC_DSP_006): vẫn khóa, hiện bộ đếm "(4/5)".
    const reason = screen.getByPlaceholderText(t('liveMap.recommend.extraPlaceholder'));
    await userEvent.type(reason, 'Cháy');
    expect(screen.getByText(t('liveMap.recommend.minChars', { min: 5, length: 4 }))).toBeInTheDocument();
    expect(assign).toBeDisabled();
    await userEvent.type(reason, ' lan sang kho bên');
    expect(assign).toBeEnabled();
    await userEvent.click(assign);
    expect(p.onAssign).toHaveBeenCalledWith([{ teamId: 't2', teamName: 'Tổ Bravo', unitType: 'FireTruck' }], 'nearest', {
      allowExtraUnits: true,
      notes: 'Cháy lan sang kho bên',
    });
  });

  it('sự cố đã đóng → không gợi ý, không cho hủy ca; lỗi tải gợi ý hiện trong panel', async () => {
    const { unmount } = renderPanel(props({ selectedIncidentId: 'i3', onCancelIncident: vi.fn() }));
    expect(screen.getByText(t('liveMap.recommend.incidentClosed'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: new RegExp(t('liveMap.detail.cancelCase')) })).not.toBeInTheDocument();
    expect(rec).not.toHaveBeenCalled();
    unmount();

    rec.mockResolvedValue({ success: false, message: 'Không tìm được tổ', data: [] } as never);
    renderPanel(props());
    expect(await screen.findByText('Không tìm được tổ')).toBeInTheDocument();
  });

  it('nút quay lại (kèm số ca cần xử lý), Hồ sơ ca, lịch sử xử lý (dialog)', async () => {
    const p = props({ attentionCount: 2 });
    renderPanel(p);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.detail.attention', { count: 2 }).trim()) }));
    expect(p.onBack).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.dossier.title') }));
    expect(p.onOpenDossier).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.recommend.history') }));
    expect(screen.getByRole('dialog', { name: t('liveMap.recommend.historyDialog') })).toBeInTheDocument();
    await waitFor(() => expect(incidentService.getAuditTrail).toHaveBeenCalledWith('i1'));
  });

  it('§32 có kế hoạch điều xe → bảng "Lực lượng theo kế hoạch Cấp N" + tiến độ từng chức năng', async () => {
    mockStore.current = makeDispatchStore({
      ...mockStore.current,
      vehicleLimitFor: () => ({
        max: 2,
        planLevel: 'Level3',
        planUnits: [
          { unitTypeCode: 'FireTruck', quantity: 1, priority: 1 },
          { unitTypeCode: 'Ambulance', quantity: 1, priority: 2 },
        ],
      }) as never,
    });
    renderPanel(props());
    expect(screen.getByRole('region', { name: t('liveMap.board.title', { level: 3 }) })).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.board.planItem', { assigned: 0, quantity: 1, type: t('enums.unitType.FireTruck') }))).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.board.count', { active: 0, max: 2 }))).toBeInTheDocument();
    // Gợi ý theo các chức năng còn thiếu.
    await waitFor(() => expect(rec).toHaveBeenCalledWith('i1', 'NearestAvailable', undefined));
  });

  describe('§21.2 đáp ứng yêu cầu chi viện', () => {
    const request = {
      id: 'fr1',
      incidentId: 'i1',
      type: 'Backup',
      status: 'Open',
      quantity: 2,
      requestedUnitType: 'FireTruck',
      plateNumber: '51A-7',
      description: 'Cần thêm xe nước',
      createdAt: new Date().toISOString(),
    } as FieldRequestDto;

    it('chọn tối đa số tổ đội xin, giao một lần kèm yêu cầu → toast và thoát', async () => {
      const onExitFieldRequest = vi.fn();
      renderPanel(props({ fieldRequest: request, onExitFieldRequest }));
      expect(screen.getByText(t('liveMap.fieldRequests.serveTitle'))).toBeInTheDocument();
      expect(screen.getByText('“Cần thêm xe nước”')).toBeInTheDocument();
      await screen.findByText('Tổ Alpha');
      const boxes = screen.getAllByRole('checkbox', { name: t('liveMap.fieldRequests.select') });
      await userEvent.click(boxes[0]);
      await userEvent.click(boxes[1]);
      // Đủ 2 tổ → ô còn lại bị khóa.
      expect(boxes[2]).toBeDisabled();
      await userEvent.click(screen.getByRole('button', { name: t('liveMap.fieldRequests.assignSelected', { count: 2 }) }));
      expect(mockStore.current.assignForFieldRequest).toHaveBeenCalledWith(
        'fr1',
        'i1',
        [
          { teamId: 't1', teamName: 'Tổ Alpha', unitType: 'FireTruck' },
          { teamId: 't2', teamName: 'Tổ Bravo', unitType: 'FireTruck' },
        ],
        'nearest',
      );
      await expectToast(t('liveMap.fieldRequests.served'));
      expect(onExitFieldRequest).toHaveBeenCalled();
    });

    it('lỗi giao → hiện trong khung yêu cầu, không thoát', async () => {
      mockStore.current = makeDispatchStore({
        ...mockStore.current,
        assignForFieldRequest: vi.fn(() => Promise.resolve({ ok: false, message: 'Tổ vừa bận' })),
      });
      const onExitFieldRequest = vi.fn();
      renderPanel(props({ fieldRequest: request, onExitFieldRequest }));
      await screen.findByText('Tổ Alpha');
      await userEvent.click(screen.getAllByRole('checkbox', { name: t('liveMap.fieldRequests.select') })[0]);
      await userEvent.click(screen.getByRole('button', { name: t('liveMap.fieldRequests.assignSelected', { count: 1 }) }));
      expect(await screen.findByText('Tổ vừa bận')).toBeInTheDocument();
      expect(onExitFieldRequest).not.toHaveBeenCalled();
    });
  });
});
