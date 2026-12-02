import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseDossierPanel } from '@/components/operator/livemap/CaseDossierPanel';
import { ChangeSeverityDialog } from '@/components/operator/livemap/ChangeSeverityDialog';
import { DispatchShortages } from '@/components/operator/livemap/DispatchShortages';
import { AutoDispatchedDrawer } from '@/components/operator/incidents/AutoDispatchedDrawer';
import { DispatchAssignmentList } from '@/components/operator/incidents/DispatchAssignmentList';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { useTeamByVehicle } from '@/hooks/useStationTeams';
import { incidentService } from '@/services/incidentService';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { makeIncident } from '../../../setup/fixtures';
import { t } from '../../../setup/render';
import type { DispatchAssignmentResponseDto } from '@/types/dispatch';
import type { StationTeam } from '@/types/stationTeam';
import type { Vehicle } from '@/types/vehicle';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({
  useTeamByVehicle: vi.fn(() => new Map()),
  useStationTeams: () => ({ staff: [], teams: [] }),
  useAssignmentTeam: () => (_unitId: string, a?: DispatchAssignmentResponseDto) =>
    a?.stationTeamName ? { id: a.stationTeamId, name: a.stationTeamName } : null,
}));
vi.mock('@/services/incidentService', () => ({
  incidentService: { getAuditTrail: vi.fn(), getSupplements: vi.fn(), getLinkedReports: vi.fn() },
}));

const auth = { user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType;
const renderUi = (ui: ReactElement) =>
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AuthContext.Provider>,
  );

const assignment = (o: Partial<DispatchAssignmentResponseDto> = {}): DispatchAssignmentResponseDto => ({
  id: 'a1',
  incidentId: 'i1',
  incidentTitle: 'Cháy xưởng',
  incidentAddress: 'Q9',
  incidentLat: 10.84,
  incidentLng: 106.8,
  incidentSeverity: 'Level2',
  rescueUnitId: 'v1',
  rescueUnit: { id: 'v1', plateNumber: '51A-111.11', unitType: 'FireTruck', status: 'EnRoute', currentLat: 0, currentLng: 0, stationId: 'st-1', stationName: 'Trạm 1' },
  stationTeamId: 't1',
  stationTeamName: 'Tổ Alpha',
  dispatchedAt: '2026-12-01T03:00:00Z',
  status: 'EnRoute',
  ...o,
});

const v = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v', plate: 'X', type: 'fire_truck', unitType: 'FireTruck', status: 'available', stationId: 'st-1', stationName: 'Trạm 1', incidentId: null, assignmentId: null, lat: 0, lng: 0, ...o }) as Vehicle;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(incidentService.getAuditTrail).mockResolvedValue({ items: [], totalCount: 0 } as never);
  vi.mocked(incidentService.getSupplements).mockResolvedValue({ success: true, message: '', data: [] } as never);
  vi.mocked(incidentService.getLinkedReports).mockResolvedValue([] as never);
  vi.mocked(useTeamByVehicle).mockReturnValue(new Map());
  mockStore.current = makeDispatchStore();
});

describe('DispatchAssignmentList – các lượt điều của ca', () => {
  it('trạng thái từng lượt: đang tới, đã nghiệm thu, thu hồi, từ chối, không phản hồi; tổ tự nhận', () => {
    renderUi(
      <DispatchAssignmentList
        assignments={[
          assignment(),
          assignment({ id: 'a2', status: 'Completed', stationTeamName: 'Tổ Bravo' }),
          assignment({ id: 'a3', status: 'Cancelled', stationTeamName: null }),
          assignment({ id: 'a4', status: 'Rejected', rejectionReason: 'TooFar' }),
          assignment({ id: 'a5', status: 'Rejected', rejectionReason: 'NoResponse', isSelfDispatched: true }),
        ]}
      />,
    );
    expect(screen.getByText(t('enums.vehicleStatus.en_route'))).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.incidentList.reported'))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.autoDispatched.recalled'))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.autoDispatched.rejected'))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.autoDispatched.noResponse'))).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.incidentList.vehicleNoTeam'))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.selfDispatch.badge'))).toBeInTheDocument();
  });

  it('chưa có lượt nào → câu trống', () => {
    renderUi(<DispatchAssignmentList assignments={[]} />);
    expect(screen.getByText(t('incidents.autoDispatched.noneAssigned'))).toBeInTheDocument();
  });
});

describe('AutoDispatchedDrawer – xem nhanh ca AI đã điều phối (§31.E)', () => {
  const aiIncident = (o: Parameters<typeof makeIncident>[0] = {}) =>
    makeIncident({
      id: 'i1',
      status: 'approved',
      title: 'Cháy xưởng gỗ',
      aiSummary: 'Đám cháy lớn, khói đen',
      autoDispatch: { state: 'Dispatched', at: '2026-12-01T03:00:00Z', confidence: 0.92, threshold: 0.85, note: null } as never,
      assignedVehicleIds: ['v1'],
      ...o,
    });

  it('tóm tắt AI + tổ đã giao; "Mở trên Live Map"; Esc đóng; lịch sử thu gọn sẵn', async () => {
    mockStore.current = makeDispatchStore({ assignmentsByIncident: new Map([['i1', [assignment()]]]) });
    const onClose = vi.fn();
    const onOpenLiveMap = vi.fn();
    renderUi(<AutoDispatchedDrawer incident={aiIncident()} onClose={onClose} onOpenLiveMap={onOpenLiveMap} />);
    const drawer = screen.getByRole('complementary', { name: t('incidents.autoDispatched.drawerLabel') });
    expect(within(drawer).getByText('Đám cháy lớn, khói đen')).toBeInTheDocument();
    expect(within(drawer).getByText(t('incidents.autoDispatched.teams', { count: 1 }))).toBeInTheDocument();
    expect(within(drawer).getByText('Tổ Alpha')).toBeInTheDocument();
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();

    const history = within(drawer).getByRole('button', { name: new RegExp(t('liveMap.recommend.history')) });
    expect(history).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(history);
    await waitFor(() => expect(incidentService.getAuditTrail).toHaveBeenCalled());

    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('incidents.queue.openOnMap')) }));
    expect(onOpenLiveMap).toHaveBeenCalledWith('i1');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('tổ cuối không nhận lệnh → ca không còn tổ nào: cảnh báo theo lý do lượt cuối', () => {
    mockStore.current = makeDispatchStore({
      assignmentsByIncident: new Map([
        [
          'i1',
          [
            assignment({ status: 'Cancelled', dispatchedAt: '2026-12-01T02:00:00Z' }),
            assignment({ id: 'a2', status: 'Rejected', rejectionReason: 'NoResponse', rejectedAt: '2026-12-01T03:05:00Z' }),
          ],
        ],
      ]),
    });
    renderUi(<AutoDispatchedDrawer incident={aiIncident({ assignedVehicleIds: [] })} onClose={vi.fn()} onOpenLiveMap={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(t('incidents.autoDispatched.noActiveTeam.noResponse'));
  });
});

describe('CaseDossierPanel – Hồ sơ ca đã duyệt (Live Map)', () => {
  const props = (o: Partial<Parameters<typeof CaseDossierPanel>[0]> = {}) => ({
    incident: makeIncident({ id: 'i1', status: 'approved', linkedReportCount: 2 }),
    assignments: [assignment()],
    startCancelling: false,
    isCancelling: false,
    errorMsg: null,
    onBack: vi.fn(),
    onCancelCase: vi.fn(),
    ...o,
  });

  it('tab Hồ sơ / Báo cáo trùng / Lịch sử (các lượt điều tổ); mở tab trùng → đánh dấu đã xem', async () => {
    const p = props();
    renderUi(<CaseDossierPanel {...p} />);
    expect(screen.getByRole('complementary', { name: t('liveMap.dossier.title') })).toBeInTheDocument();
    expect(screen.getByText('SC-261201-0001')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: t('incidents.drawer.tabHistory') }));
    expect(screen.getByText(t('liveMap.dossier.dispatches', { count: 1 }))).toBeInTheDocument();
    expect(screen.getByText('Tổ Alpha')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: (n) => n.startsWith(t('incidents.drawer.tabLinked', { count: 2 })) }));
    expect(mockStore.current.markLinkedReportsSeen).toHaveBeenCalledWith('i1');
    await waitFor(() => expect(incidentService.getLinkedReports).toHaveBeenCalled());
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.dossier.back')) }));
    expect(p.onBack).toHaveBeenCalled();
  });

  it('ca Operator tạo: nội dung tin báo (ghi chú Operator) đứng đầu; không có tab trùng khi không có báo cáo trùng', () => {
    mockStore.current = makeDispatchStore({ operatorNotesOf: vi.fn(() => 'Người dân gọi 114 báo cháy') });
    renderUi(<CaseDossierPanel {...props({ incident: makeIncident({ id: 'i1', status: 'approved', source: 'PhoneCall' }) })} />);
    expect(screen.getByText(t('liveMap.dossier.operatorReport'))).toBeInTheDocument();
    expect(screen.getByText('Người dân gọi 114 báo cháy')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: (n) => n.startsWith(t('incidents.drawer.tabLinked', { count: 0 })) })).not.toBeInTheDocument();
  });

  it('hủy ca (mở sẵn phần hủy): gửi ghi chú + mã lý do; lỗi hiện dưới form; "quay lại" đóng phần hủy', async () => {
    const p = props({ startCancelling: true, errorMsg: 'Ca đã đóng' });
    renderUi(<CaseDossierPanel {...p} />);
    expect(screen.getByText('Ca đã đóng')).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(t('incidents.drawer.rejectNotePlaceholder')), '  Báo nhầm  ');
    await userEvent.click(screen.getByRole('button', { name: t('incidents.drawer.confirmReject') }));
    expect(p.onCancelCase).toHaveBeenCalledWith('Báo nhầm', null, 'FalseReport');
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.incidentList.back') }));
    expect(screen.getByRole('button', { name: new RegExp(t('liveMap.detail.cancelCase')) })).toBeInTheDocument();
  });

  it('ca đã hoàn tất → không cho hủy', () => {
    renderUi(<CaseDossierPanel {...props({ incident: makeIncident({ id: 'i1', status: 'completed' }) })} />);
    expect(screen.queryByRole('button', { name: new RegExp(t('liveMap.detail.cancelCase')) })).not.toBeInTheDocument();
  });
});

describe('ChangeSeverityDialog – đổi mức độ ca đã xác minh (§21.1)', () => {
  const dialogProps = (o: Partial<Parameters<typeof ChangeSeverityDialog>[0]> = {}) => ({
    incident: makeIncident({ id: 'i1', status: 'approved', severity: 2, incidentTypeCode: 'FireExplosion' }),
    currentOperatorId: 'op1',
    activeVehicleCount: 1,
    onClose: vi.fn(),
    onSubmit: vi.fn(() => Promise.resolve({ ok: true as const, message: 'Đã đổi mức độ' })),
    onDone: vi.fn(),
    ...o,
  });

  it('chưa đổi gì / lý do < 5 ký tự → khóa nút lưu; nâng cấp → nhắc đội nhận thông báo; lưu → onDone(câu backend)', async () => {
    const p = dialogProps();
    renderUi(<ChangeSeverityDialog {...p} />);
    const submit = screen.getByRole('button', { name: t('liveMap.severityChange.submit') });
    await userEvent.type(screen.getByLabelText(new RegExp(t('liveMap.severityChange.reason'))), 'Cháy lan rộng');
    expect(screen.getByText(t('liveMap.severityChange.unchanged'))).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: t('enums.severity.level3') }));
    expect(screen.getByText(t('liveMap.severityChange.raiseNote'))).toBeInTheDocument();
    await userEvent.click(submit);
    expect(p.onSubmit).toHaveBeenCalledWith(3, undefined, 'Cháy lan rộng', undefined);
    await waitFor(() => expect(p.onDone).toHaveBeenCalledWith('Đã đổi mức độ'));
  });

  it('hạ mức khi đang nhiều tổ hơn chuẩn → nhắc rút bớt; đổi nhóm → gửi nhóm + loại chung; lỗi → hiện trong hộp', async () => {
    const p = dialogProps({
      incident: makeIncident({ id: 'i1', status: 'approved', severity: 3, incidentTypeCode: 'FireExplosion' }),
      activeVehicleCount: 3,
      onSubmit: vi.fn(() => Promise.resolve({ ok: false as const, message: 'Sự cố đã đóng' })),
    });
    renderUi(<ChangeSeverityDialog {...p} />);
    await userEvent.click(screen.getByRole('button', { name: t('enums.severity.level1') }));
    expect(
      screen.getByText(
        t('liveMap.severityChange.lowerExtraUnits', { count: 3, level: t('enums.severity.level1'), max: 1 }),
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('enums.category.accident')) }));
    const reason = screen.getByLabelText(new RegExp(t('liveMap.severityChange.reason')));
    await userEvent.type(reason, 'abc');
    expect(screen.getByText(t('liveMap.severityChange.minChars', { min: 5, length: 3 }))).toBeInTheDocument();
    await userEvent.type(reason, 'de');
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.severityChange.submit') }));
    expect(p.onSubmit).toHaveBeenCalledWith(1, 'accident', 'abcde', 'TrafficAccident');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sự cố đã đóng');
    expect(p.onDone).not.toHaveBeenCalled();
  });

  it('Operator khác đang giữ khóa → chỉ xem, khóa mọi lựa chọn', () => {
    const lock = { operatorId: 'op2', operatorName: 'Operator B', expiresAt: new Date(Date.now() + 60_000).toISOString() };
    renderUi(
      <ChangeSeverityDialog
        {...dialogProps({ incident: makeIncident({ id: 'i1', status: 'approved', severity: 2, lock: lock as never }) })}
      />,
    );
    expect(screen.getByText(t('liveMap.severityChange.lockedByOther', { name: 'Operator B' }))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('enums.severity.level3') })).toBeDisabled();
  });
});

describe('DispatchShortages – chức năng chưa có tổ để điều phối', () => {
  const team = (o: Partial<StationTeam>): StationTeam =>
    ({ id: 't', stationId: 'st-1', name: 'Tổ', vehicleIds: [], vehiclePlates: [], members: [], functions: [], canBeAssigned: true, ...o }) as StationTeam;

  it('mỗi chức năng một dòng kèm lý do tóm tắt; bung ra thấy từng xe; xe đang giữ ca khác → mở ca đó', async () => {
    mockStore.current = makeDispatchStore({
      vehicles: [
        v({ id: 'v1', plate: '51A-1', status: 'en_route', incidentId: 'i2' }),
        v({ id: 'v2', plate: '51A-2' }),
        v({ id: 'v3', plate: '51A-3', status: 'unavailable', unitStatus: 'Maintenance' }),
        v({ id: 'v4', plate: '51A-4' }),
      ],
      incidents: [makeIncident({ id: 'i2', code: 'SC-261201-0002', status: 'approved' })],
    });
    vi.mocked(useTeamByVehicle).mockReturnValue(
      new Map([
        ['v1', team({ id: 't1', name: 'Tổ 1' })],
        ['v2', team({ id: 't2', name: 'Tổ 2', canBeAssigned: false })],
        ['v4', team({ id: 't4', name: 'Tổ 4' })],
      ]),
    );
    const onOpenIncident = vi.fn();
    renderUi(
      <DispatchShortages
        incidentId="i1"
        missingByType={new Map([['FireTruck', 2]])}
        shortages={[
          {
            unitType: 'FireTruck',
            message: 'Không có tổ trong 30 km',
            farTeams: [{ teamId: 't4', teamName: 'Tổ 4', stationName: 'Trạm 1', unitType: 'FireTruck', vehicleId: 'v4', plate: '51A-4', km: 42.3 }],
          },
          { unitType: null, message: 'Không còn tổ nào', farTeams: null },
        ]}
        onOpenIncident={onOpenIncident}
      />,
    );
    expect(screen.getByText(t('liveMap.shortage.heading'))).toBeInTheDocument();
    const row = screen.getByRole('button', { name: new RegExp(t('liveMap.plan.teams', { count: 2, type: t('enums.unitType.FireTruck') })) });
    expect(row).toHaveTextContent(t('liveMap.shortage.sumMission', { count: 1 }));
    await userEvent.click(row);
    expect(screen.getByText(t('liveMap.shortage.noStaff'))).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.shortage.tooFar', { km: '42.3' }))).toBeInTheDocument();
    expect(screen.getByText(t('enums.vehicleStatus.unavailable'))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'SC-261201-0002' }));
    expect(onOpenIncident).toHaveBeenCalledWith('i2');
    // Dòng không rõ chức năng: câu backend, không bung được
    expect(screen.getByText('Không còn tổ nào')).toBeInTheDocument();
  });

  it('không thiếu chức năng nào → không hiện gì', () => {
    const { container } = renderUi(<DispatchShortages incidentId="i1" shortages={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
