import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VehiclesPage } from '@/pages/operator/VehiclesPage';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { equipmentService } from '@/services/equipmentService';
import { liveMapService } from '@/services/liveMapService';
import { makeDispatchStore, mockStore } from '../../setup/dispatchStore';
import { expectToast, t } from '../../setup/render';
import type { EquipmentDto } from '@/types/equipment';
import type { Vehicle } from '@/types/vehicle';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({ useTeamByVehicle: () => new Map() }));
vi.mock('@/services/liveMapService', async (orig) => ({
  ...(await orig<typeof import('@/services/liveMapService')>()),
  liveMapService: { getRescueUnit: vi.fn() },
}));
vi.mock('@/services/equipmentService', () => ({
  equipmentService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn() },
}));

const svc = vi.mocked(equipmentService);

const v = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v', plate: 'X', type: 'fire_truck', unitType: 'FireTruck', status: 'available', unitStatus: 'Available', stationId: 'st-1', stationName: 'Trạm 1', incidentId: null, assignmentId: null, lat: 0, lng: 0, ...o }) as Vehicle;

const equip = (o: Partial<EquipmentDto> = {}): EquipmentDto => ({
  id: 'e1',
  name: 'Bình chữa cháy CO2',
  category: 'FireFighting',
  status: 'Available',
  quantity: 4,
  stationId: 'st-1',
  stationName: 'Trạm 1',
  rescueUnitId: 'a',
  rescueUnitPlate: '51A-001',
  notes: null,
  statusNote: null,
  statusChangedAt: null,
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: null,
  ...o,
});

const ITEMS = [
  equip(),
  equip({ id: 'e2', name: 'Cáng cứu thương', category: 'Medical', quantity: 2, rescueUnitId: null, rescueUnitPlate: null }),
  equip({ id: 'e3', name: 'Máy cắt thủy lực', category: 'Rescue', status: 'Maintenance', statusNote: 'Rò dầu', quantity: 1 }),
];

function Probe() {
  const loc = useLocation();
  return <output data-testid="loc">{loc.search}</output>;
}

const renderPage = (url = '/dashboard/command-center/vehicles?tab=equipment') =>
  render(
    <AuthContext.Provider value={{ user: { id: 'op1', stationId: 'st-1', stationName: 'Trạm 1' }, refreshProfile: vi.fn() } as unknown as AuthContextType}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/dashboard/command-center/vehicles"
            element={
              <>
                <VehiclesPage />
                <Probe />
              </>
            }
          />
        </Routes>
        <ToastHost />
      </MemoryRouter>
    </AuthContext.Provider>,
  );

const row = (name: string) => screen.getByText(name).closest('tr')!;

beforeEach(() => {
  vi.clearAllMocks();
  mockStore.current = makeDispatchStore({
    vehicles: [v({ id: 'a', plate: '51A-001' }), v({ id: 'b', plate: '51A-002', unitType: 'Ambulance', type: 'ambulance' })],
  });
  svc.list.mockResolvedValue(ITEMS);
  vi.mocked(liveMapService.getRescueUnit).mockResolvedValue({ unitType: 'FireTruck' } as never);
});

describe('Operator Đội xe – tab Thiết bị (§25)', () => {
  it('liệt kê thiết bị trạm mình (bảo trì lên đầu); tab ghi số mục + số đang bảo trì', async () => {
    renderPage();
    await screen.findByText('Bình chữa cháy CO2');
    expect(svc.list).toHaveBeenCalledWith();
    const names = screen.getAllByRole('row').slice(1).map((r) => r.querySelector('p')?.textContent);
    expect(names[0]).toBe('Máy cắt thủy lực');
    expect(screen.getByText('Rò dầu')).toBeInTheDocument();
  });

  it('lọc trạng thái / vị trí / nhóm qua URL; xóa bộ lọc', async () => {
    renderPage();
    await screen.findByText('Bình chữa cháy CO2');
    const status = within(screen.getByRole('group', { name: t('vehicles.equipment.filters.statusLabel') }));
    await userEvent.click(status.getByRole('button', { name: new RegExp(`^${t('vehicles.equipment.statusLabel.Maintenance')}`) }));
    expect(screen.getByTestId('loc')).toHaveTextContent('status=Maintenance');
    expect(screen.queryByText('Bình chữa cháy CO2')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: t('vehicles.equipment.filters.clear') }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: t('vehicles.equipment.filters.unitLabel') }), 'stock');
    expect(screen.getByTestId('loc')).toHaveTextContent('unit=stock');
    expect(screen.getByText('Cáng cứu thương')).toBeInTheDocument();
    expect(screen.queryByText('Bình chữa cháy CO2')).not.toBeInTheDocument();
  });

  it('?view=vehicle → nhóm theo xe + kho trạm; thêm thiết bị cho đúng xe', async () => {
    svc.create.mockImplementation(async (input) => equip({ id: 'e9', ...input, rescueUnitPlate: '51A-002' }));
    renderPage('/dashboard/command-center/vehicles?tab=equipment&view=vehicle');
    await screen.findByText('Bình chữa cháy CO2');
    expect(screen.getByText(t('vehicles.equipment.group.stockHint'), { exact: false })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('vehicles.equipment.group.addLabel', { place: '51A-002' }) }));
    const drawer = screen.getByRole('complementary');
    // Operator: không có ô chọn trạm, trạm cố định
    expect(within(drawer).queryByText(t('vehicles.equipment.form.station'))).not.toBeInTheDocument();
    expect(within(drawer).getByRole('radio', { name: /51A-002/ })).toBeChecked();
    await userEvent.type(within(drawer).getByPlaceholderText(t('vehicles.equipment.form.namePlaceholder')), 'Bộ sơ cứu');
    await userEvent.click(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.save') }));
    expect(svc.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Bộ sơ cứu', stationId: 'st-1', rescueUnitId: 'b' }));
    await expectToast(t('vehicles.equipment.notices.created', { name: 'Bộ sơ cứu' }));
  });

  it('chuyển Bảo trì từ bảng (lý do ≥ 5 ký tự) → toast; tải lỗi → báo lỗi', async () => {
    svc.setStatus.mockResolvedValue(equip({ status: 'Maintenance', statusNote: 'Van bị kẹt' }));
    renderPage();
    await screen.findByText('Bình chữa cháy CO2');
    await userEvent.click(
      within(row('Bình chữa cháy CO2')).getByRole('button', {
        name: `${t('vehicles.equipment.actions.setMaintenance')}: Bình chữa cháy CO2`,
      }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Van bị kẹt');
    await userEvent.click(within(dialog).getByRole('button', { name: t('vehicles.equipment.status.confirmMaintenance') }));
    expect(svc.setStatus).toHaveBeenCalledWith('e1', 'Maintenance', 'Van bị kẹt');
    await expectToast(t('vehicles.equipment.notices.maintenance', { name: 'Bình chữa cháy CO2' }));
  });

  it('tải danh sách lỗi → thông báo lỗi', async () => {
    svc.list.mockRejectedValue(new Error('Không có quyền'));
    renderPage();
    expect(await screen.findByText('Không có quyền')).toBeInTheDocument();
  });
});

describe('Operator Đội xe – popup thiết bị của một xe', () => {
  it('bấm cột Thiết bị ở tab Xe → popup thiết bị của xe; "Xem ở tab Thiết bị" chuyển tab lọc sẵn xe', async () => {
    renderPage('/dashboard/command-center/vehicles');
    const open = await screen.findByRole('button', { name: t('vehicles.page.equipmentOpen', { plate: '51A-001' }) });
    await waitFor(() => expect(open).toHaveTextContent(t('vehicles.page.equipmentCount', { count: 2 })));
    await userEvent.click(open);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Bình chữa cháy CO2')).toBeInTheDocument();
    expect(within(dialog).getByText('Máy cắt thủy lực')).toBeInTheDocument();
    expect(within(dialog).queryByText('Cáng cứu thương')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: new RegExp(t('vehicles.equipment.popup.openTab')) }));
    expect(screen.getByTestId('loc')).toHaveTextContent('tab=equipment');
    expect(screen.getByTestId('loc')).toHaveTextContent('unit=a');
  });

  it('xe chưa có thiết bị → popup trống, thêm thiết bị đặt sẵn xe đó', async () => {
    renderPage('/dashboard/command-center/vehicles');
    await userEvent.click(await screen.findByRole('button', { name: t('vehicles.page.equipmentOpen', { plate: '51A-002' }) }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(t('vehicles.equipment.popup.empty'))).toBeInTheDocument();
    await userEvent.click(within(dialog).getAllByRole('button', { name: new RegExp(t('vehicles.equipment.popup.add')) })[0]);
    expect(within(screen.getByRole('complementary')).getByRole('radio', { name: /51A-002/ })).toBeChecked();
  });
});
