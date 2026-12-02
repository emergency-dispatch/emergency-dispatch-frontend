import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import UnitTypesPage from '@/pages/admin/UnitTypesPage';
import IncidentTypesPage from '@/pages/admin/IncidentTypesPage';
import { CatalogTypeFormDrawer } from '@/components/admin/catalog/CatalogTypeFormDrawer';
import { DispatchPlanDrawer } from '@/components/admin/catalog/DispatchPlanDrawer';
import {
  catalogColor,
  catalogIcon,
  catalogName,
  catalogToDraft,
  draftToPlan,
  draftToUpsert,
  entryToUpsert,
  fallbackLevel,
  planSummary,
  planToDraft,
  validateCatalogDraft,
  validatePlanDraft,
  type PlanDraft,
} from '@/components/admin/catalog/catalogMeta';
import { typeCatalogService } from '@/services/typeCatalogService';
import { vehicleAdminService } from '@/services/admin/vehicleAdminService';
import i18n from '@/i18n';
import { expectToast, renderWithRouter, t } from '../../setup/render';
import type { IncidentTypeDto, RescueUnitTypeDto } from '@/types/typeCatalog';

vi.mock('@/services/typeCatalogService', () => ({
  typeCatalogService: {
    listUnitTypes: vi.fn(),
    createUnitType: vi.fn(),
    updateUnitType: vi.fn(),
    removeUnitType: vi.fn(),
    listIncidentTypes: vi.fn(),
    createIncidentType: vi.fn(),
    updateIncidentType: vi.fn(),
    removeIncidentType: vi.fn(),
    updateDispatchPlan: vi.fn(),
  },
}));
vi.mock('@/services/admin/vehicleAdminService', () => ({ vehicleAdminService: { listAll: vi.fn() } }));

const svc = vi.mocked(typeCatalogService);
const vehicles = vi.mocked(vehicleAdminService);

const unitType = (o: Partial<RescueUnitTypeDto> = {}): RescueUnitTypeDto => ({
  id: 'u-amb',
  code: 'Ambulance',
  nameVi: 'Xe cứu thương',
  nameEn: 'Ambulance',
  name: 'Xe cứu thương',
  description: null,
  icon: 'ambulance',
  color: '#DC2626',
  isSystem: false,
  isActive: true,
  displayOrder: 1,
  ...o,
});

const incidentType = (o: Partial<IncidentTypeDto> = {}): IncidentTypeDto => ({
  id: 'it-fire',
  code: 'HouseFire',
  nameVi: 'Cháy nhà dân',
  nameEn: 'House fire',
  name: 'Cháy nhà dân',
  description: null,
  icon: 'fire',
  color: null,
  category: 'FireExplosion',
  aiRecognizable: true,
  isSystem: false,
  isActive: true,
  displayOrder: 1,
  dispatchPlan: [
    { severity: 'Level1', totalUnits: 1, units: [{ unitTypeCode: 'FireTruck', quantity: 1, priority: 1 }] },
    { severity: 'Level2', totalUnits: 0, units: [] },
    { severity: 'Level3', totalUnits: 0, units: [] },
  ],
  ...o,
});

const UNIT_TYPES = [
  unitType({ id: 'u-fire', code: 'FireTruck', nameVi: 'Xe chữa cháy', nameEn: 'Fire truck', isSystem: true, displayOrder: 1 }),
  unitType({ id: 'u-amb', code: 'Ambulance', displayOrder: 2 }),
  unitType({ id: 'u-drone', code: 'Drone', nameVi: 'Thiết bị bay', nameEn: 'Drone', isActive: false, displayOrder: 3 }),
];

const row = (text: string) => screen.getByText(text).closest('tr')!;
const btn = (scope: HTMLElement, key: string) => within(scope).getByRole('button', { name: t(key) });

describe('catalogMeta – kiểm tra form và kế hoạch điều xe', () => {
  it('validateCatalogDraft: mã (chỉ khi tạo mới), tên bắt buộc / ≤ 100, mô tả ≤ 500, thứ tự nguyên ≥ 0', () => {
    const ok = { ...catalogToDraft(null, 4), code: 'Boat', nameVi: 'Xuồng', nameEn: 'Boat' };
    expect(validateCatalogDraft(ok, true)).toEqual({});
    expect(ok.displayOrder).toBe('4');
    expect(validateCatalogDraft({ ...ok, code: '1Boat' }, true)).toHaveProperty('code');
    expect(validateCatalogDraft({ ...ok, code: '1Boat' }, false)).toEqual({});
    expect(validateCatalogDraft({ ...ok, nameVi: '  ', nameEn: 'x'.repeat(101) }, true)).toEqual({
      nameVi: t('admin.catalog.validation.nameRequired'),
      nameEn: t('admin.catalog.validation.tooLong', { max: 100 }),
    });
    expect(validateCatalogDraft({ ...ok, description: 'x'.repeat(501) }, true)).toHaveProperty('description');
    for (const displayOrder of ['', '-1', '1.5']) {
      expect(validateCatalogDraft({ ...ok, displayOrder }, true)).toHaveProperty('displayOrder');
    }
  });

  it('draftToUpsert / entryToUpsert: chuỗi rỗng → null, PUT gửi lại đủ trường (giữ màu cũ)', () => {
    const draft = { ...catalogToDraft(null, 1), code: ' Boat ', nameVi: ' Xuồng ', nameEn: 'Boat', displayOrder: '7' };
    expect(draftToUpsert(draft)).toEqual({
      code: 'Boat',
      nameVi: 'Xuồng',
      nameEn: 'Boat',
      description: null,
      icon: null,
      color: null,
      isActive: true,
      displayOrder: 7,
      category: 'Other',
    });
    expect(entryToUpsert(unitType(), false)).toEqual({
      nameVi: 'Xe cứu thương',
      nameEn: 'Ambulance',
      description: null,
      icon: 'ambulance',
      color: '#DC2626',
      isActive: false,
      displayOrder: 1,
      category: 'Other',
    });
    expect(entryToUpsert(incidentType(), true).category).toBe('FireExplosion');
  });

  it('planToDraft xếp theo priority; draftToPlan luôn đủ 3 cấp, priority = vị trí dòng', () => {
    const draft = planToDraft([
      {
        severity: 'Level2',
        units: [
          { unitTypeCode: 'Ambulance', quantity: 1, priority: 2 },
          { unitTypeCode: 'FireTruck', quantity: 2, priority: 1 },
        ],
      },
    ]);
    expect(draft.Level2.map((r) => r.unitTypeCode)).toEqual(['FireTruck', 'Ambulance']);
    expect(draftToPlan(draft)).toEqual([
      { severity: 'Level1', units: [] },
      {
        severity: 'Level2',
        units: [
          { unitTypeCode: 'FireTruck', quantity: 2, priority: 1 },
          { unitTypeCode: 'Ambulance', quantity: 1, priority: 2 },
        ],
      },
      { severity: 'Level3', units: [] },
    ]);
  });

  it('validatePlanDraft: thiếu loại xe, trùng loại, số tổ 1–5, tổng mỗi cấp ≤ 5', () => {
    const r = (unitTypeCode: string, quantity: number) => ({ key: `${unitTypeCode}${quantity}`, unitTypeCode, quantity });
    const draft: PlanDraft = {
      Level1: [r('', 1)],
      Level2: [r('FireTruck', 1), r('FireTruck', 2)],
      Level3: [r('FireTruck', 3), r('Ambulance', 3)],
    };
    expect(validatePlanDraft(draft)).toEqual({
      Level1: t('admin.catalog.plan.errors.missingType'),
      Level2: t('admin.catalog.plan.errors.duplicate'),
      Level3: t('admin.catalog.plan.errors.total', { max: 5 }),
    });
    expect(validatePlanDraft({ Level1: [r('FireTruck', 6)], Level2: [], Level3: [] })).toEqual({
      Level1: t('admin.catalog.plan.errors.quantity', { max: 5 }),
    });
    expect(validatePlanDraft({ Level1: [r('FireTruck', 5)], Level2: [], Level3: [] })).toEqual({});
  });

  it('fallbackLevel: cấp trống dùng cấp thấp hơn gần nhất, không có thì cấp thấp nhất đã cấu hình', () => {
    const r = { key: 'k', unitTypeCode: 'FireTruck', quantity: 1 };
    expect(fallbackLevel({ Level1: [], Level2: [], Level3: [] }, 'Level2')).toBeNull();
    expect(fallbackLevel({ Level1: [r], Level2: [], Level3: [] }, 'Level3')).toBe('Level1');
    expect(fallbackLevel({ Level1: [], Level2: [r], Level3: [] }, 'Level1')).toBe('Level2');
  });

  it('planSummary, catalogName theo ngôn ngữ, icon / màu lạ → mặc định', async () => {
    expect(planSummary(incidentType().dispatchPlan)).toEqual([
      { severity: 'Level1', total: 1 },
      { severity: 'Level2', total: 0 },
      { severity: 'Level3', total: 0 },
    ]);
    expect(catalogName(unitType())).toBe('Xe cứu thương');
    await i18n.changeLanguage('en');
    expect(catalogName(unitType())).toBe('Ambulance');
    expect(catalogName(unitType({ nameEn: '', name: '' }))).toBe('Ambulance');
    expect(catalogIcon('ambulance')).not.toBe(catalogIcon('khong-co'));
    expect(catalogIcon(null)).toBe(catalogIcon('khong-co'));
    expect(catalogColor('#abc')).toBe('#abc');
    expect(catalogColor('red')).toBe('#64748B');
  });
});

describe('UnitTypesPage – danh mục loại xe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    svc.listUnitTypes.mockResolvedValue(UNIT_TYPES);
    vehicles.listAll.mockResolvedValue([{ unitType: 'Ambulance' }, { unitType: 'Ambulance' }, { unitType: 'Ambulance' }] as never);
  });

  it('liệt kê kèm số xe; loại hệ thống / còn xe không xóa được; lọc trạng thái + tìm kiếm', async () => {
    renderWithRouter(<UnitTypesPage />);
    await screen.findByText('Xe chữa cháy');
    expect(svc.listUnitTypes).toHaveBeenCalledWith(true);
    await waitFor(() => expect(within(row('Xe cứu thương')).getByText('3')).toBeInTheDocument());
    expect(btn(row('Xe chữa cháy'), 'admin.catalog.table.delete')).toBeDisabled();
    expect(btn(row('Xe cứu thương'), 'admin.catalog.table.delete')).toBeDisabled();
    expect(btn(row('Thiết bị bay'), 'admin.catalog.table.delete')).toBeEnabled();
    expect(within(row('Xe chữa cháy')).getByText(t('admin.catalog.system'))).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: t('admin.common.filterByStatus') }), 'hidden');
    expect(screen.queryByText('Xe chữa cháy')).not.toBeInTheDocument();
    expect(screen.getByText('Thiết bị bay')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: t('admin.common.filterByStatus') }), '');
    await userEvent.type(screen.getByPlaceholderText(t('admin.catalog.unitTypes.searchPlaceholder')), 'cuu thuong');
    await waitFor(() => expect(screen.queryByText('Xe chữa cháy')).not.toBeInTheDocument());
    expect(screen.getByText('Xe cứu thương')).toBeInTheDocument();
  });

  it('?status=hidden trên URL → chỉ loại đã ẩn; không khớp → trạng thái trống', async () => {
    svc.listUnitTypes.mockResolvedValue([UNIT_TYPES[0]]);
    renderWithRouter(<UnitTypesPage />, '/admin/unit-types?status=hidden');
    expect(await screen.findByText(t('admin.catalog.unitTypes.empty'))).toBeInTheDocument();
  });

  it('ẩn loại xe → PUT đủ trường với isActive = false, toast, tải lại', async () => {
    svc.updateUnitType.mockResolvedValue({ ...UNIT_TYPES[1], isActive: false });
    renderWithRouter(<UnitTypesPage />);
    await screen.findByText('Xe cứu thương');
    await userEvent.click(btn(row('Xe cứu thương'), 'admin.catalog.table.hide'));
    expect(svc.updateUnitType).toHaveBeenCalledWith('u-amb', expect.objectContaining({ isActive: false, nameVi: 'Xe cứu thương' }));
    await expectToast(t('admin.catalog.unitTypes.hidden', { name: 'Xe cứu thương' }));
    expect(svc.listUnitTypes).toHaveBeenCalledTimes(2);
  });

  it('dùng lại loại đã ẩn; lỗi → Notice đỏ', async () => {
    svc.updateUnitType.mockRejectedValueOnce(new Error('Không lưu được'));
    renderWithRouter(<UnitTypesPage />);
    await screen.findByText('Thiết bị bay');
    await userEvent.click(btn(row('Thiết bị bay'), 'admin.catalog.table.show'));
    expect(svc.updateUnitType).toHaveBeenCalledWith('u-drone', expect.objectContaining({ isActive: true }));
    expect(await screen.findByText('Không lưu được')).toBeInTheDocument();
  });

  it('xóa: hộp xác nhận → DELETE + toast; 409 (đang dùng) → hiện câu backend', async () => {
    svc.removeUnitType.mockResolvedValueOnce(undefined);
    renderWithRouter(<UnitTypesPage />);
    await screen.findByText('Thiết bị bay');
    await userEvent.click(btn(row('Thiết bị bay'), 'admin.catalog.table.delete'));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: t('admin.catalog.unitTypes.deleteConfirm') }));
    expect(svc.removeUnitType).toHaveBeenCalledWith('u-drone');
    await expectToast(t('admin.catalog.unitTypes.deleted', { name: 'Thiết bị bay' }));

    svc.removeUnitType.mockRejectedValueOnce(new Error('Loại xe đang được dùng, hãy ẩn thay vì xóa.'));
    await userEvent.click(btn(row('Thiết bị bay'), 'admin.catalog.table.delete'));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: t('admin.catalog.unitTypes.deleteConfirm') }),
    );
    expect(await screen.findByText('Loại xe đang được dùng, hãy ẩn thay vì xóa.')).toBeInTheDocument();
  });

  it('thêm loại xe: thứ tự gợi ý = lớn nhất + 1, tạo xong → toast', async () => {
    svc.createUnitType.mockResolvedValue(unitType({ id: 'u-boat', code: 'Boat', nameVi: 'Xuồng', nameEn: 'Boat' }));
    renderWithRouter(<UnitTypesPage />);
    await screen.findByText('Xe chữa cháy');
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.unitTypes.add') }));
    const drawer = screen.getByRole('complementary');
    expect(within(drawer).getByRole('spinbutton')).toHaveValue(4);
    const [code, nameVi, nameEn] = within(drawer).getAllByRole('textbox');
    await userEvent.type(code, 'Boat');
    await userEvent.type(nameVi, 'Xuồng');
    await userEvent.type(nameEn, 'Boat');
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.form.save') }));
    expect(svc.createUnitType).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'Boat', nameVi: 'Xuồng', nameEn: 'Boat', displayOrder: 4, isActive: true }),
    );
    await expectToast(t('admin.catalog.unitTypes.added', { name: 'Xuồng' }));
  });
});

describe('CatalogTypeFormDrawer – thêm / sửa loại', () => {
  beforeEach(() => vi.clearAllMocks());

  it('tạo mới: mã sai → báo lỗi sau khi bấm lưu, không gọi API; lỗi API hiện trong drawer', async () => {
    const onSaved = vi.fn();
    svc.createUnitType.mockRejectedValue(new Error('Mã đã tồn tại'));
    renderWithRouter(<CatalogTypeFormDrawer kind="unit" initial={null} nextOrder={2} onClose={vi.fn()} onSaved={onSaved} />);
    const [code, nameVi, nameEn] = screen.getAllByRole('textbox');
    await userEvent.type(code, '9x');
    expect(screen.queryByText(t('admin.catalog.validation.code'))).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.form.save') }));
    expect(screen.getByText(t('admin.catalog.validation.code'))).toBeInTheDocument();
    expect(screen.getAllByText(t('admin.catalog.validation.nameRequired'))).toHaveLength(2);
    expect(svc.createUnitType).not.toHaveBeenCalled();

    await userEvent.clear(code);
    await userEvent.type(code, 'Boat');
    await userEvent.type(nameVi, 'Xuồng');
    await userEvent.type(nameEn, 'Boat');
    await userEvent.click(screen.getByRole('button', { name: 'ladder' }));
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.form.save') }));
    expect(svc.createUnitType).toHaveBeenCalledWith(expect.objectContaining({ code: 'Boat', icon: 'ladder' }));
    expect(await screen.findByText('Mã đã tồn tại')).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('sửa loại xe: khóa ô mã, giữ màu cũ, PUT theo id', async () => {
    const onSaved = vi.fn();
    svc.updateUnitType.mockResolvedValue(unitType({ nameVi: 'Xe cứu thương 4x4' }));
    renderWithRouter(<CatalogTypeFormDrawer kind="unit" initial={unitType()} nextOrder={9} onClose={vi.fn()} onSaved={onSaved} />);
    const [code, nameVi] = screen.getAllByRole('textbox');
    expect(code).toBeDisabled();
    await userEvent.type(nameVi, ' 4x4');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.form.save') }));
    expect(svc.updateUnitType).toHaveBeenCalledWith(
      'u-amb',
      expect.objectContaining({ nameVi: 'Xe cứu thương 4x4', color: '#DC2626', isActive: false, displayOrder: 1 }),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('loại sự cố hệ thống: không đổi được nhóm; loại thường đổi nhóm rồi lưu', async () => {
    const { unmount } = renderWithRouter(
      <CatalogTypeFormDrawer kind="incident" initial={incidentType({ isSystem: true })} nextOrder={2} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: t('admin.catalog.category.Other') })).toBeDisabled();
    expect(screen.getByText(t('admin.catalog.form.categoryLocked'))).toBeInTheDocument();
    unmount();

    svc.updateIncidentType.mockResolvedValue(incidentType({ category: 'Other' }));
    renderWithRouter(<CatalogTypeFormDrawer kind="incident" initial={incidentType()} nextOrder={2} onClose={vi.fn()} onSaved={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.category.Other') }));
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.form.save') }));
    expect(svc.updateIncidentType).toHaveBeenCalledWith('it-fire', expect.objectContaining({ category: 'Other' }));
  });
});

describe('IncidentTypesPage – danh mục loại sự cố', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    svc.listUnitTypes.mockResolvedValue(UNIT_TYPES);
    svc.listIncidentTypes.mockResolvedValue([
      incidentType(),
      incidentType({
        id: 'it-crash',
        code: 'Crash',
        nameVi: 'Va chạm giao thông',
        nameEn: 'Crash',
        category: 'TrafficAccident',
        isSystem: true,
        displayOrder: 2,
      }),
      incidentType({
        id: 'it-other',
        code: 'Other',
        nameVi: 'Sự cố khác',
        nameEn: 'Other incident',
        category: 'Other',
        aiRecognizable: false,
        displayOrder: 99,
        dispatchPlan: [],
      }),
    ]);
  });

  it('cột kế hoạch "1 · — · —", nhãn AI nhận diện; lọc theo nhóm', async () => {
    renderWithRouter(<IncidentTypesPage />);
    await screen.findByText('Cháy nhà dân');
    const fire = row('Cháy nhà dân');
    expect(within(fire).getByTitle(t('admin.catalog.table.planLevelTitle', { n: 1, count: 1 }))).toHaveTextContent('1');
    expect(within(fire).getByTitle(t('admin.catalog.table.planEmptyTitle', { n: 2 }))).toHaveTextContent('—');
    expect(within(fire).getByText(t('admin.catalog.aiRecognizable'))).toBeInTheDocument();
    expect(within(row('Sự cố khác')).queryByText(t('admin.catalog.aiRecognizable'))).not.toBeInTheDocument();
    expect(btn(row('Va chạm giao thông'), 'admin.catalog.table.delete')).toBeDisabled();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: t('admin.catalog.filterByCategory') }), 'TrafficAccident');
    expect(screen.queryByText('Cháy nhà dân')).not.toBeInTheDocument();
    expect(screen.getByText('Va chạm giao thông')).toBeInTheDocument();
  });

  it('thêm loại sự cố: thứ tự gợi ý bỏ qua loại "Khác" (99)', async () => {
    renderWithRouter(<IncidentTypesPage />);
    await screen.findByText('Cháy nhà dân');
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.incidentTypes.add') }));
    expect(screen.getByRole('spinbutton')).toHaveValue(3);
  });

  it('mở kế hoạch điều xe → lưu → toast + tải lại', async () => {
    svc.updateDispatchPlan.mockResolvedValue(incidentType());
    renderWithRouter(<IncidentTypesPage />);
    await screen.findByText('Cháy nhà dân');
    await userEvent.click(btn(row('Cháy nhà dân'), 'admin.catalog.table.editPlan'));
    expect(screen.getByText(t('admin.catalog.plan.title', { name: 'Cháy nhà dân' }))).toBeInTheDocument();
    const qty = screen.getAllByRole('spinbutton', { name: t('admin.catalog.plan.quantity') })[0];
    fireEvent.change(qty, { target: { value: '2' } });
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.plan.save') }));
    expect(svc.updateDispatchPlan).toHaveBeenCalledWith('it-fire', {
      levels: [
        { severity: 'Level1', units: [{ unitTypeCode: 'FireTruck', quantity: 2, priority: 1 }] },
        { severity: 'Level2', units: [] },
        { severity: 'Level3', units: [] },
      ],
    });
    await expectToast(t('admin.catalog.plan.saved', { name: 'Cháy nhà dân' }));
  });
});

describe('DispatchPlanDrawer – kế hoạch điều xe theo cấp (§32)', () => {
  beforeEach(() => vi.clearAllMocks());

  const levelSection = (n: number) =>
    screen.getByRole('heading', { name: t('admin.catalog.plan.level', { n }) }).closest('section')!;

  it('chưa đổi → không lưu được; cấp trống ghi "dùng kế hoạch Cấp 1"', () => {
    renderWithRouter(<DispatchPlanDrawer incidentType={incidentType()} unitTypes={UNIT_TYPES} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.getByRole('button', { name: t('admin.catalog.plan.save') })).toBeDisabled();
    expect(within(levelSection(2)).getByText(t('admin.catalog.plan.emptyFallback', { n: 1 }))).toBeInTheDocument();
    expect(within(levelSection(1)).getByText(t('admin.catalog.plan.total', { total: 1, max: 5 }))).toBeInTheDocument();
  });

  it('thêm dòng lấy loại xe đang dùng chưa có (bỏ loại đã ẩn); đổi thứ tự ưu tiên; lưu đủ 3 cấp', async () => {
    const onSaved = vi.fn();
    svc.updateDispatchPlan.mockResolvedValue(incidentType());
    renderWithRouter(<DispatchPlanDrawer incidentType={incidentType()} unitTypes={UNIT_TYPES} onClose={vi.fn()} onSaved={onSaved} />);
    const l1 = levelSection(1);
    await userEvent.click(within(l1).getByRole('button', { name: t('admin.catalog.plan.addUnit') }));
    const selects = within(l1).getAllByRole('combobox');
    expect(selects[1]).toHaveValue('Ambulance');
    expect(within(selects[1]).queryByRole('option', { name: 'Thiết bị bay' })).not.toBeInTheDocument();
    // Cả 2 loại đang dùng đã có → hết nút thêm
    expect(within(l1).getByRole('button', { name: t('admin.catalog.plan.addUnit') })).toBeDisabled();
    await userEvent.click(within(l1).getAllByRole('button', { name: t('admin.catalog.plan.moveUp') })[1]);
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.plan.save') }));
    expect(svc.updateDispatchPlan).toHaveBeenCalledWith('it-fire', {
      levels: [
        {
          severity: 'Level1',
          units: [
            { unitTypeCode: 'Ambulance', quantity: 1, priority: 1 },
            { unitTypeCode: 'FireTruck', quantity: 1, priority: 2 },
          ],
        },
        { severity: 'Level2', units: [] },
        { severity: 'Level3', units: [] },
      ],
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('tổng số tổ một cấp > 5 → lỗi, khóa nút lưu; bỏ dòng → hết lỗi', async () => {
    renderWithRouter(<DispatchPlanDrawer incidentType={incidentType()} unitTypes={UNIT_TYPES} onClose={vi.fn()} onSaved={vi.fn()} />);
    const l1 = levelSection(1);
    await userEvent.click(within(l1).getByRole('button', { name: t('admin.catalog.plan.addUnit') }));
    fireEvent.change(within(l1).getAllByRole('spinbutton')[1], { target: { value: '5' } });
    expect(within(l1).getByText(t('admin.catalog.plan.errors.total', { max: 5 }))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('admin.catalog.plan.save') })).toBeDisabled();
    await userEvent.click(within(l1).getAllByRole('button', { name: t('admin.catalog.plan.remove') })[1]);
    expect(within(l1).queryByText(t('admin.catalog.plan.errors.total', { max: 5 }))).not.toBeInTheDocument();
  });

  it('loại nhóm Khác chưa có kế hoạch → báo dùng kế hoạch "Sự cố khác"; loại xe đã ẩn vẫn giữ trong ô chọn', () => {
    const { unmount } = renderWithRouter(
      <DispatchPlanDrawer
        incidentType={incidentType({ code: 'Flood', category: 'Other', dispatchPlan: [] })}
        unitTypes={UNIT_TYPES}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByText(t('admin.catalog.plan.otherFallback'))).toBeInTheDocument();
    unmount();

    renderWithRouter(
      <DispatchPlanDrawer
        incidentType={incidentType({
          dispatchPlan: [{ severity: 'Level3', units: [{ unitTypeCode: 'Drone', quantity: 1, priority: 1 }] }],
        })}
        unitTypes={UNIT_TYPES}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const select = within(levelSection(3)).getByRole('combobox');
    expect(select).toHaveValue('Drone');
    expect(within(select).getByRole('option', { name: `Thiết bị bay ${t('admin.catalog.plan.hiddenType')}` })).toBeInTheDocument();
    expect(screen.queryByText(t('admin.catalog.plan.noPlanAtAll'))).not.toBeInTheDocument();
  });

  it('lỗi tải danh mục loại xe / lỗi lưu → Notice trong drawer', async () => {
    svc.updateDispatchPlan.mockRejectedValue(new Error('Kế hoạch không hợp lệ'));
    renderWithRouter(
      <DispatchPlanDrawer incidentType={incidentType()} unitTypes={null} unitTypesError="x" onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    expect(screen.getByText(t('admin.catalog.plan.unitTypesFailed'))).toBeInTheDocument();
    fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '3' } });
    await userEvent.click(screen.getByRole('button', { name: t('admin.catalog.plan.save') }));
    expect(await screen.findByText('Kế hoạch không hợp lệ')).toBeInTheDocument();
  });
});
