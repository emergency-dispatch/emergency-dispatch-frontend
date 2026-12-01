import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StationTeamsPage } from '@/pages/operator/StationTeamsPage';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { liveMapService } from '@/services/liveMapService';
import { stationTeamService } from '@/services/stationTeamService';
import { useStationTeams } from '@/hooks/useStationTeams';
import { makeDispatchStore, mockStore } from '../../setup/dispatchStore';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { expectToast, t } from '../../setup/render';
import type { StationStaff, StationTeam } from '@/types/stationTeam';
import type { Vehicle } from '@/types/vehicle';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({ useStationTeams: vi.fn() }));
vi.mock('@/services/liveMapService', async (orig) => ({
  ...(await orig<typeof import('@/services/liveMapService')>()),
  liveMapService: { getStation: vi.fn() },
}));
vi.mock('@/services/stationTeamService', () => ({
  stationTeamService: { loadStaff: vi.fn(), loadUnassignedStaff: vi.fn(), reloadStationTeams: vi.fn(), addStaff: vi.fn(), removeStaff: vi.fn(), deleteTeam: vi.fn(), saveTeam: vi.fn(), createStaff: vi.fn() },
}));

const svc = vi.mocked(stationTeamService);
const refreshProfile = vi.fn();

const staff = (o: Partial<StationStaff>): StationStaff => ({ id: 's', staffCode: null, fullName: 'X', phoneNumber: '', isLocked: false, stationId: 'st-1', teamId: null, ...o });
const vehicle = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v1', plate: '51A-1', type: 'fire_truck', unitType: 'FireTruck', status: 'available', stationId: 'st-1', ...o }) as Vehicle;

const staffList: StationStaff[] = [
  staff({ id: 'a', fullName: 'Anh Tuấn', teamId: 't1' }),
  staff({ id: 'b', fullName: 'Bình An', teamId: 't1' }),
  staff({ id: 'c', fullName: 'Chí Thanh' }),
  staff({ id: 'd', fullName: 'Dũng Rảnh', stationId: null }),
  staff({ id: 'e', fullName: 'Em Khóa', stationId: null, isLocked: true }),
];
const teams: StationTeam[] = [
  {
    id: 't1',
    stationId: 'st-1',
    name: 'Tổ Alpha',
    vehicleIds: ['v1'],
    vehiclePlates: ['51A-1'],
    members: [{ staffId: 'a', crewRole: 'commander' }, { staffId: 'b', crewRole: 'driver' }],
    functions: ['FireTruck'],
    canBeAssigned: true,
  },
];

const renderPage = (stationId: string | null = 'st-1') =>
  render(
    <AuthContext.Provider value={{ user: { id: 'op1', stationId }, refreshProfile } as unknown as AuthContextType}>
      <MemoryRouter>
        <StationTeamsPage />
        <ToastHost />
      </MemoryRouter>
    </AuthContext.Provider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockStore.current = makeDispatchStore({ vehicles: [vehicle({}), vehicle({ id: 'v2', plate: '51A-2', type: 'ambulance' })] });
  vi.mocked(useStationTeams).mockReturnValue({ staff: staffList, teams });
  vi.mocked(liveMapService.getStation).mockResolvedValue({ id: 'st-1', name: 'Trạm Thủ Đức', address: 'D1', phoneNumber: '114' } as never);
  svc.loadStaff.mockResolvedValue();
  svc.loadUnassignedStaff.mockResolvedValue();
  svc.reloadStationTeams.mockResolvedValue();
});

describe('StationTeamsPage', () => {
  it('chưa có trạm → thông báo không phải trưởng trạm', async () => {
    renderPage(null);
    expect(await screen.findByText(t('teams.page.notHead'))).toBeInTheDocument();
    expect(refreshProfile).toHaveBeenCalled();
  });

  it('lỗi tải trạm', async () => {
    vi.mocked(liveMapService.getStation).mockRejectedValue(new Error('403 Forbidden'));
    renderPage();
    expect(await screen.findByText('403 Forbidden')).toBeInTheDocument();
  });

  it('hiện nhân sự, tổ, xe chưa có tổ', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Trạm Thủ Đức' })).toBeInTheDocument();
    expect(svc.reloadStationTeams).toHaveBeenCalledWith('st-1');
    expect(screen.getAllByText('Tổ Alpha').length).toBeGreaterThan(0);
    expect(screen.getByText(t('teams.page.vehiclesWithoutTeam'), { exact: false })).toHaveTextContent('51A-2');
    expect(screen.getAllByText('Chí Thanh').length).toBeGreaterThan(0);
    expect(screen.queryByText('Dũng Rảnh')).not.toBeInTheDocument();
    expect(svc.loadUnassignedStaff).toHaveBeenCalled();
  });

  it('lỗi tải nhân sự chưa có trạm → báo lỗi nhưng vẫn hiện trạm', async () => {
    svc.loadUnassignedStaff.mockRejectedValue(new Error('500 boom'));
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Trạm Thủ Đức' })).toBeInTheDocument();
    expect(await screen.findByText('500 boom')).toBeInTheDocument();
  });

  it('thêm nhân sự chưa thuộc trạm (bỏ người bị khóa)', async () => {
    svc.addStaff.mockResolvedValue();
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.staff.add') }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Dũng Rảnh')).toBeInTheDocument();
    expect(within(dialog).queryByText('Em Khóa')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('checkbox'));
    await userEvent.click(within(dialog).getByRole('button', { name: t('teams.addStaff.confirmCount', { count: 1 }) }));
    expect(svc.addStaff).toHaveBeenCalledWith('st-1', ['d']);
    await expectToast(t('teams.page.staffAdded', { count: 1 }));
  });

  it('gỡ nhân sự khỏi trạm', async () => {
    svc.removeStaff.mockResolvedValue();
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.staff.removeLabel', { name: 'Chí Thanh' }) }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('teams.page.removeConfirm') }));
    expect(svc.removeStaff).toHaveBeenCalledWith('st-1', 'c');
  });

  it('xe của tổ đang làm nhiệm vụ → khóa gỡ thành viên', async () => {
    mockStore.current = makeDispatchStore({ vehicles: [vehicle({ status: 'en_route' })] });
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    expect(screen.getByRole('button', { name: t('teams.staff.removeLabel', { name: 'Anh Tuấn' }) })).toBeDisabled();
  });

  it('tổ cũ nhiều xe: thẻ hiện đủ biển số + chức năng theo backend; một xe bận → khóa sửa tổ', async () => {
    mockStore.current = makeDispatchStore({
      vehicles: [vehicle({}), vehicle({ id: 'v2', plate: '51A-2', type: 'ambulance', unitType: 'Ambulance', status: 'en_route' })],
    });
    vi.mocked(useStationTeams).mockReturnValue({
      staff: staffList,
      teams: [{ ...teams[0], vehicleIds: ['v1', 'v2', 'gone'], vehiclePlates: ['51A-1', '51A-2', '51A-9'], functions: ['FireTruck', 'Ambulance'] }],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    expect(screen.getAllByText('51A-1').length).toBeGreaterThan(0);
    expect(screen.getAllByText('51A-2').length).toBeGreaterThan(0);
    expect(screen.getByText('51A-9')).toBeInTheDocument();
    expect(screen.getByText(t('teams.card.vehicleGone'), { exact: false })).toBeInTheDocument();
    // §34: nhãn chức năng = tên loại xe (danh mục), từ `functions` backend trả.
    expect(screen.getAllByText(t('enums.unitType.FireTruck')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t('enums.unitType.Ambulance')).length).toBeGreaterThan(0);
    // Cả hai xe đều có tổ → không còn cảnh báo "xe chưa có tổ"
    expect(screen.queryByText(t('teams.page.vehiclesWithoutTeam'), { exact: false })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('teams.card.editLabel', { name: 'Tổ Alpha' }) })).toBeDisabled();
  });

  it('§34 tổ không giao được (canBeAssigned = false) → cảnh báo đỏ đúng lý do', async () => {
    vi.mocked(useStationTeams).mockReturnValue({
      staff: staffList,
      teams: [
        { ...teams[0], canBeAssigned: false },
        { ...teams[0], id: 't2', name: 'Tổ Trống', vehicleIds: [], vehiclePlates: [], members: [], functions: [], canBeAssigned: false },
      ],
    });
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    expect(screen.getByText(t('teams.card.cannotAssignNoStaff'))).toBeInTheDocument();
    expect(screen.getByText(t('teams.card.cannotAssignNoVehicle'))).toBeInTheDocument();
  });

  it('xóa tổ lỗi → thông báo lỗi', async () => {
    svc.deleteTeam.mockRejectedValue(new Error('Tổ đang làm nhiệm vụ'));
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.card.deleteLabel', { name: 'Tổ Alpha' }) }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('teams.page.deleteConfirm') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tổ đang làm nhiệm vụ');
  });

  it('tạo tổ: 1 tổ = 1 xe (chọn xe khác thì thay), thành viên, tổ trưởng (vương miện)', async () => {
    mockStore.current = makeDispatchStore({
      vehicles: [
        vehicle({}),
        vehicle({ id: 'v2', plate: '51A-2', type: 'ambulance', unitType: 'Ambulance' }),
        vehicle({ id: 'v3', plate: '51A-3', type: 'rescue', unitType: 'HeavyRescueVehicle' }),
      ],
    });
    svc.saveTeam.mockResolvedValue({ ...teams[0], id: 't2', name: 'Tổ 2' });
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.page.createTeam') }));
    const drawer = screen.getByRole('heading', { name: t('teams.form.createTitle') }).closest('aside')!;
    // xe v1 đã có tổ Alpha → bị khóa
    expect(within(drawer).getByRole('radio', { name: /51A-1/ })).toBeDisabled();
    expect(within(drawer).getByText(t('teams.form.hasTeam', { team: 'Tổ Alpha' }))).toBeInTheDocument();
    // Chưa chọn xe → cảnh báo tổ chỉ ở trạm.
    expect(within(drawer).getByText(t('teams.form.atStationWarning'))).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('radio', { name: /51A-2/ }));
    await userEvent.click(within(drawer).getByRole('radio', { name: /51A-3/ }));
    expect(within(drawer).getByRole('radio', { name: /51A-2/ })).not.toBeChecked();
    expect(within(drawer).getByRole('radio', { name: /51A-3/ })).toBeChecked();
    expect(within(drawer).getByText(t('enums.teamFunction.rescue'))).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('checkbox', { name: /Chí Thanh/ }));
    await userEvent.click(within(drawer).getByTitle(t('teams.form.setLeader', { name: 'Chí Thanh' })));
    await userEvent.click(within(drawer).getByRole('button', { name: t('teams.form.save') }));
    expect(svc.saveTeam).toHaveBeenCalledWith(
      'st-1',
      { name: t('teams.form.defaultName', { index: 2 }), vehicleIds: ['v3'], members: [{ staffId: 'c', crewRole: 'commander' }] },
      null,
    );
    await expectToast(t('teams.page.teamCreated', { name: 'Tổ 2' }));
  });

  it('sửa tổ: đặt người khác làm tổ trưởng → người cũ về thành viên; vai trò cũ lưu thành thành viên thường', async () => {
    svc.saveTeam.mockResolvedValue(teams[0]);
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.card.editLabel', { name: 'Tổ Alpha' }) }));
    const drawer = screen.getByRole('heading', { name: t('teams.form.editTitle', { name: 'Tổ Alpha' }) }).closest('aside')!;
    const leaderBtn = (name: string) => within(drawer).getByTitle(t('teams.form.setLeader', { name }));
    expect(leaderBtn('Anh Tuấn')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(leaderBtn('Bình An'));
    expect(leaderBtn('Bình An')).toHaveAttribute('aria-pressed', 'true');
    expect(leaderBtn('Anh Tuấn')).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(within(drawer).getByRole('button', { name: t('teams.form.save') }));
    expect(svc.saveTeam).toHaveBeenCalledWith(
      'st-1',
      { name: 'Tổ Alpha', vehicleIds: ['v1'], members: [{ staffId: 'a', crewRole: 'rescuer' }, { staffId: 'b', crewRole: 'commander' }] },
      't1',
    );
  });

  it('sửa tổ cũ đang gắn nhiều xe → báo lỗi 1 tổ = 1 xe, khóa lưu', async () => {
    mockStore.current = makeDispatchStore({ vehicles: [vehicle({}), vehicle({ id: 'v2', plate: '51A-2', unitType: 'Ambulance', type: 'ambulance' })] });
    vi.mocked(useStationTeams).mockReturnValue({ staff: staffList, teams: [{ ...teams[0], vehicleIds: ['v1', 'v2'], vehiclePlates: ['51A-1', '51A-2'] }] });
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.card.editLabel', { name: 'Tổ Alpha' }) }));
    const drawer = screen.getByRole('heading', { name: t('teams.form.editTitle', { name: 'Tổ Alpha' }) }).closest('aside')!;
    expect(within(drawer).getAllByText(t('teams.form.oneVehicle', { count: 2 })).length).toBeGreaterThan(0);
    expect(within(drawer).getByRole('button', { name: t('teams.form.save') })).toBeDisabled();
    // Bỏ bớt một xe → lưu được.
    await userEvent.click(within(drawer).getByRole('radio', { name: /51A-2/ }));
    expect(within(drawer).getByRole('button', { name: t('teams.form.save') })).toBeEnabled();
  });

  it('tạo tài khoản cứu hộ: báo lỗi từng ô khi bấm tạo', async () => {
    svc.createStaff.mockResolvedValue({ id: 'n', fullName: 'Mới Toanh' } as never);
    renderPage();
    await screen.findByRole('heading', { name: 'Trạm Thủ Đức' });
    await userEvent.click(screen.getByRole('button', { name: t('teams.staff.create') }));
    const drawer = screen.getByRole('heading', { name: t('teams.createStaff.title') }).closest('aside')!;
    await userEvent.click(within(drawer).getByRole('button', { name: t('teams.createStaff.submit') }));
    expect(within(drawer).getByText(t('teams.createStaff.nameRequired'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('teams.createStaff.emailRequired'))).toBeInTheDocument();
    expect(svc.createStaff).not.toHaveBeenCalled();

    const [name] = within(drawer).getAllByRole('textbox');
    await userEvent.type(name, 'Mới Toanh');
    await userEvent.type(drawer.querySelector('input[type=email]')!, 'MOI@resq.vn');
    await userEvent.type(drawer.querySelector('input[type=password]')!, '123456');
    await userEvent.click(within(drawer).getByRole('button', { name: t('teams.createStaff.submit') }));
    expect(svc.createStaff).toHaveBeenCalledWith({ fullName: 'Mới Toanh', email: 'moi@resq.vn', password: '123456', phoneNumber: '' });
    await expectToast(t('teams.createStaff.created', { name: 'Mới Toanh' }));
  });
});
