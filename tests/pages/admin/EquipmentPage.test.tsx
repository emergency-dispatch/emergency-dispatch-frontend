import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EquipmentPage from '@/pages/admin/EquipmentPage';
import { equipmentService } from '@/services/equipmentService';
import { stationAdminService } from '@/services/admin/stationAdminService';
import { vehicleAdminService } from '@/services/admin/vehicleAdminService';
import { auditTrailService } from '@/services/admin/auditTrailService';
import { matchesLocation } from '@/components/admin/equipment/adminEquipmentMeta';
import { compareEquipment, isOnDeletedUnit, matchesEquipment, sinceText } from '@/components/equipment/equipmentMeta';
import { expectToast, page, renderWithRouter, t } from '../../setup/render';
import type { EquipmentDto } from '@/types/equipment';

vi.mock('@/services/equipmentService', () => ({
  equipmentService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), setStatus: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/services/admin/stationAdminService', () => ({ stationAdminService: { list: vi.fn() } }));
vi.mock('@/services/admin/vehicleAdminService', () => ({ vehicleAdminService: { listAll: vi.fn() } }));
vi.mock('@/services/admin/auditTrailService', () => ({ auditTrailService: { listSystem: vi.fn() } }));

const svc = vi.mocked(equipmentService);

const equip = (o: Partial<EquipmentDto> = {}): EquipmentDto => ({
  id: 'e1',
  name: 'Bình chữa cháy CO2',
  category: 'FireFighting',
  status: 'Available',
  quantity: 4,
  stationId: 's1',
  stationName: 'Trạm Thủ Đức',
  rescueUnitId: 'u1',
  rescueUnitPlate: '51A-111.11',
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
  equip({
    id: 'e3',
    name: 'Máy bộ đàm',
    category: 'Communication',
    status: 'Maintenance',
    statusNote: 'Hỏng pin, chờ thay',
    statusChangedAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
    quantity: 1,
    stationId: 's2',
    stationName: 'Trạm Quận 9',
    rescueUnitId: 'u9',
    rescueUnitPlate: null, // xe đã bị xóa mềm
  }),
];

const notFound = () => {
  const err = new axios.AxiosError('Not found');
  err.response = { status: 404, data: {} } as never;
  return err;
};

const row = (name: string) => screen.getByText(name).closest('tr')!;

beforeEach(() => {
  vi.clearAllMocks();
  svc.list.mockResolvedValue(ITEMS);
  vi.mocked(stationAdminService.list).mockResolvedValue(
    page([
      { id: 's1', code: 'ST-001', name: 'Trạm Thủ Đức' },
      { id: 's2', code: 'ST-002', name: 'Trạm Quận 9' },
      { id: 's3', code: 'ST-003', name: 'Trạm Bình Thạnh' },
    ]) as never,
  );
  vi.mocked(vehicleAdminService.listAll).mockResolvedValue([
    { id: 'u1', plateNumber: '51A-111.11', unitType: 'FireTruck', status: 'Available', statusName: 'Available', stationId: 's1' },
    { id: 'u2', plateNumber: '51A-222.22', unitType: 'Ambulance', status: 'Available', statusName: 'Available', stationId: 's2' },
  ] as never);
  vi.mocked(auditTrailService.listSystem).mockResolvedValue(page([]) as never);
});

describe('equipmentMeta / adminEquipmentMeta – lọc thiết bị', () => {
  it('matchesEquipment theo nhóm / trạng thái / vị trí / trạm / từ khóa; skip để đếm chip', () => {
    const f = { category: 'Medical' as const, status: '' as const, unit: '', query: '', station: '' };
    expect(matchesEquipment(ITEMS[0], f)).toBe(false);
    expect(matchesEquipment(ITEMS[0], f, 'category')).toBe(true);
    expect(matchesEquipment(ITEMS[1], { ...f, unit: 'stock' })).toBe(true);
    expect(matchesEquipment(ITEMS[1], { ...f, station: 's2' })).toBe(false);
    expect(matchesEquipment(ITEMS[2], { ...f, category: '', query: 'hong pin' })).toBe(true);
  });

  it('matchesLocation: kho / trên xe / xe đã xóa; bảo trì xếp trước', () => {
    expect(isOnDeletedUnit(ITEMS[2])).toBe(true);
    expect(matchesLocation(ITEMS[1], 'stock')).toBe(true);
    expect(matchesLocation(ITEMS[0], 'vehicle')).toBe(true);
    expect(matchesLocation(ITEMS[2], 'vehicle')).toBe(false);
    expect(matchesLocation(ITEMS[2], 'deletedUnit')).toBe(true);
    expect(matchesLocation(ITEMS[0], '')).toBe(true);
    expect([ITEMS[0], ITEMS[2]].sort(compareEquipment)[0].id).toBe('e3');
    expect(sinceText(new Date().toISOString(), Date.now())).toBe(t('common.duration.justNow'));
  });
});

describe('EquipmentPage – thiết bị mọi trạm (Admin)', () => {
  it('thẻ số liệu: tổng mục / số lượng, đang bảo trì, kho trạm, xe đã xóa; bấm thẻ bảo trì → lọc', async () => {
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Bình chữa cháy CO2');
    const stat = (key: string) =>
      screen.getAllByText(t(key)).map((el) => el.closest('button[aria-pressed]')).find(Boolean) as HTMLElement;
    expect(stat('admin.equipment.stats.items')).toHaveTextContent('3');
    expect(stat('admin.equipment.stats.maintenance')).toHaveTextContent('1');
    expect(stat('admin.equipment.stats.stock')).toHaveTextContent('1');
    expect(stat('admin.equipment.stats.attention')).toHaveTextContent('1');

    await userEvent.click(stat('admin.equipment.stats.maintenance'));
    expect(stat('admin.equipment.stats.maintenance')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Bình chữa cháy CO2')).not.toBeInTheDocument();
    expect(screen.getByText('Máy bộ đàm')).toBeInTheDocument();
    expect(screen.getByText('Hỏng pin, chờ thay')).toBeInTheDocument();
  });

  it('lọc theo trạm (bấm tên trạm trong bảng), nhóm, vị trí; không khớp → nút xóa bộ lọc', async () => {
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Bình chữa cháy CO2');
    await userEvent.click(within(row('Máy bộ đàm')).getByTitle(t('admin.equipment.filterThisStation')));
    expect(screen.getByRole('combobox', { name: t('admin.equipment.filterByStation') })).toHaveValue('s2');
    expect(screen.queryByText('Cáng cứu thương')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: t('vehicles.equipment.filters.clear') }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: t('admin.equipment.location.label') }), 'stock');
    expect(screen.getByText('Cáng cứu thương')).toBeInTheDocument();
    expect(screen.queryByText('Bình chữa cháy CO2')).not.toBeInTheDocument();

    const groups = within(screen.getByRole('group', { name: t('vehicles.equipment.filters.categoryLabel') }));
    await userEvent.click(groups.getByRole('button', { name: new RegExp(t('vehicles.equipment.category.FireFighting')) }));
    expect(screen.getByText(t('vehicles.equipment.noMatch'))).toBeInTheDocument();
  });

  it('?view=station → ma trận trạm × nhóm; trạm chưa có thiết bị được đánh dấu; bấm ô → về Bảng đã lọc', async () => {
    renderWithRouter(<EquipmentPage />, '/admin/equipment?view=station');
    await screen.findByText(t('admin.equipment.matrix.stationEmpty'));
    expect(screen.getByText('Trạm Bình Thạnh').closest('tr')).toHaveTextContent(t('admin.equipment.matrix.stationEmpty'));
    await userEvent.click(
      screen.getByRole('button', {
        name: t('admin.equipment.matrix.cellLabel', {
          station: 'Trạm Thủ Đức',
          category: t('vehicles.equipment.category.Medical'),
        }),
      }),
    );
    expect(screen.getByRole('button', { name: new RegExp(t('admin.equipment.view.table')) })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Cáng cứu thương')).toBeInTheDocument();
    expect(screen.queryByText('Bình chữa cháy CO2')).not.toBeInTheDocument();
  });

  it('chưa có thiết bị → trạng thái trống; lỗi tải danh mục trạm / xe → cảnh báo', async () => {
    svc.list.mockResolvedValue([]);
    vi.mocked(vehicleAdminService.listAll).mockRejectedValue(new Error('x'));
    renderWithRouter(<EquipmentPage />);
    expect(await screen.findByText(t('admin.equipment.empty'))).toBeInTheDocument();
    expect(await screen.findByText(t('admin.equipment.referencesFailed'))).toBeInTheDocument();
  });

  it('chuyển Bảo trì: bắt buộc lý do ≥ 5 ký tự (bấm lý do gợi ý), gửi PUT status → toast', async () => {
    svc.setStatus.mockResolvedValue(equip({ status: 'Maintenance', statusNote: t('vehicles.equipment.status.quickReasons.broken') }));
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Bình chữa cháy CO2');
    await userEvent.click(
      within(row('Bình chữa cháy CO2')).getByRole('button', {
        name: `${t('vehicles.equipment.actions.setMaintenance')}: Bình chữa cháy CO2`,
      }),
    );
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: t('vehicles.equipment.status.confirmMaintenance') });
    await userEvent.type(within(dialog).getByRole('textbox'), 'Hỏng');
    expect(confirm).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: t('vehicles.equipment.status.quickReasons.broken') }));
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(svc.setStatus).toHaveBeenCalledWith('e1', 'Maintenance', t('vehicles.equipment.status.quickReasons.broken'));
    await expectToast(t('vehicles.equipment.notices.maintenance', { name: 'Bình chữa cháy CO2' }));
  });

  it('về Sẵn sàng: hiện lý do cũ, không cần nhập; thiết bị đã bị xóa nơi khác (404) → báo + tải lại', async () => {
    svc.setStatus.mockRejectedValueOnce(notFound());
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Máy bộ đàm');
    await userEvent.click(
      within(row('Máy bộ đàm')).getByRole('button', { name: `${t('vehicles.equipment.actions.setAvailable')}: Máy bộ đàm` }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Hỏng pin, chờ thay')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: t('vehicles.equipment.status.confirmAvailable') }));
    expect(svc.setStatus).toHaveBeenCalledWith('e3', 'Available', undefined);
    expect(await screen.findByText(t('vehicles.equipment.notices.gone'))).toBeInTheDocument();
    expect(svc.list).toHaveBeenCalledTimes(2);
  });

  it('xóa thiết bị: hộp xác nhận ghi vị trí, DELETE → gỡ khỏi bảng + toast; lỗi khác → hiện trong hộp', async () => {
    svc.remove.mockRejectedValueOnce(new Error('Không xóa được')).mockResolvedValueOnce(undefined);
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Cáng cứu thương');
    await userEvent.click(
      within(row('Cáng cứu thương')).getByRole('button', {
        name: t('vehicles.equipment.actions.deleteLabel', { name: 'Cáng cứu thương' }),
      }),
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(`Trạm Thủ Đức · ${t('vehicles.equipment.stock')}`);
    await userEvent.click(within(dialog).getByRole('button', { name: t('vehicles.equipment.delete.confirm') }));
    expect(await within(dialog).findByText('Không xóa được')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: t('vehicles.equipment.delete.confirm') }));
    await expectToast(t('vehicles.equipment.notices.deleted', { name: 'Cáng cứu thương' }));
    expect(screen.queryByText('Cáng cứu thương')).not.toBeInTheDocument();
  });

  it('thêm thiết bị: bắt chọn trạm + tên; chọn trạm lọc xe của trạm đó; tạo → toast kèm tên trạm', async () => {
    svc.create.mockImplementation(async (input) => equip({ id: 'e9', ...input, stationName: 'Trạm Quận 9', rescueUnitPlate: '51A-222.22' }));
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Bình chữa cháy CO2');
    await userEvent.click(screen.getByRole('button', { name: t('admin.equipment.add') }));
    const drawer = screen.getByRole('complementary');
    // Chưa chọn trạm, chưa có tên → khóa cả hai nút lưu
    expect(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.save') })).toBeDisabled();
    expect(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.saveAndNext') })).toBeDisabled();
    expect(within(drawer).getByText(t('vehicles.equipment.form.locationPickStation'))).toBeInTheDocument();

    await userEvent.selectOptions(within(drawer).getAllByRole('combobox')[0], 's2');
    expect(within(drawer).queryByText('51A-111.11')).not.toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('radio', { name: /51A-222\.22/ }));
    await userEvent.type(within(drawer).getByPlaceholderText(t('vehicles.equipment.form.namePlaceholder')), 'Mặt nạ phòng độc');
    await userEvent.click(within(drawer).getByRole('radio', { name: new RegExp(t('vehicles.equipment.category.Protective')) }));
    await userEvent.click(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.increase') }));
    await userEvent.click(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.save') }));
    expect(svc.create).toHaveBeenCalledWith({
      name: 'Mặt nạ phòng độc',
      category: 'Protective',
      quantity: 2,
      stationId: 's2',
      rescueUnitId: 'u2',
      notes: null,
    });
    await expectToast(t('admin.equipment.created', { name: 'Mặt nạ phòng độc', station: 'Trạm Quận 9' }));
  });

  it('sửa thiết bị trên xe đã xóa: bắt chọn vị trí khác; đổi trạm báo chuyển trạm; hiện lịch sử thay đổi', async () => {
    vi.mocked(auditTrailService.listSystem).mockResolvedValue(
      page(
        [
          {
            id: 'a1',
            actorId: 'x',
            actorName: 'Admin A',
            actorRole: 'Admin',
            action: 'StatusChanged',
            entityType: 'Equipment',
            entityId: 'e3',
            entityName: 'Máy bộ đàm',
            description: '',
            oldValueJson: '{"status":"Available"}',
            newValueJson: '{"status":"Maintenance"}',
            ipAddress: null,
            timestamp: '2026-11-29T03:00:00Z',
          },
        ],
        { totalCount: 3 },
      ) as never,
    );
    svc.update.mockImplementation(async (_id, input) => equip({ ...ITEMS[2], ...input, rescueUnitPlate: null }));
    renderWithRouter(<EquipmentPage />);
    await screen.findByText('Máy bộ đàm');
    await userEvent.click(
      within(row('Máy bộ đàm')).getByRole('button', { name: t('vehicles.equipment.actions.editLabel', { name: 'Máy bộ đàm' }) }),
    );
    const drawer = screen.getByRole('complementary');
    expect(within(drawer).getByText(t('vehicles.equipment.form.deletedUnitError'))).toBeInTheDocument();
    expect(await within(drawer).findByText('Admin A')).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.equipment.history.more', { count: 2 }))).toBeInTheDocument();
    expect(auditTrailService.listSystem).toHaveBeenCalledWith(
      { entityType: 'Equipment', entityId: 'e3' },
      { pageIndex: 1, pageSize: 8 },
    );

    await userEvent.selectOptions(within(drawer).getAllByRole('combobox')[0], 's1');
    expect(within(drawer).getByText(t('vehicles.equipment.form.unitReset'))).toBeInTheDocument();
    expect(
      within(drawer).getByText(t('vehicles.equipment.form.moveStation', { from: 'ST-002 · Trạm Quận 9', to: 'ST-001 · Trạm Thủ Đức' })),
    ).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.save') }));
    expect(svc.update).toHaveBeenCalledWith('e3', expect.objectContaining({ stationId: 's1', rescueUnitId: null }));
    await expectToast(t('vehicles.equipment.notices.updated', { name: 'Máy bộ đàm' }));
  });

  it('"Lưu & thêm tiếp" giữ drawer mở, xóa tên, báo đã thêm', async () => {
    svc.create.mockImplementation(async (input) => equip({ id: 'e8', ...input }));
    renderWithRouter(<EquipmentPage />, '/admin/equipment?stationId=s1');
    await screen.findByText('Bình chữa cháy CO2');
    await userEvent.click(screen.getByRole('button', { name: t('admin.equipment.add') }));
    const drawer = screen.getByRole('complementary');
    const name = within(drawer).getByPlaceholderText(t('vehicles.equipment.form.namePlaceholder'));
    await userEvent.type(name, 'Dây thừng');
    await userEvent.click(within(drawer).getByRole('button', { name: t('vehicles.equipment.form.saveAndNext') }));
    expect(await within(drawer).findByText(t('vehicles.equipment.form.addedInline', { name: 'Dây thừng' }))).toBeInTheDocument();
    expect(name).toHaveValue('');
    expect(svc.create).toHaveBeenCalledWith(expect.objectContaining({ stationId: 's1', rescueUnitId: null }));
    await waitFor(() => expect(screen.getAllByText('Dây thừng').length).toBeGreaterThan(0));
  });
});
