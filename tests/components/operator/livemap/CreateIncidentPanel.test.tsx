import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateIncidentPanel } from '@/components/operator/livemap/CreateIncidentPanel';
import { mapboxService } from '@/services/mapboxService';
import { mediaService } from '@/services/mediaService';
import { searchAddressInArea } from '@/services/admin/geocodeService';
import { DEFAULT_SERVICE_AREA } from '@/utils/serviceArea';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import type { IncidentTypeDto } from '@/types/typeCatalog';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { makeIncident } from '../../../setup/fixtures';
import { t } from '../../../setup/render';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/services/mapboxService', async (orig) => ({
  ...(await orig<typeof import('@/services/mapboxService')>()),
  mapboxService: { tryReverseGeocode: vi.fn() },
}));
vi.mock('@/services/mediaService', () => ({ mediaService: { upload: vi.fn() } }));
vi.mock('@/services/admin/geocodeService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/admin/geocodeService')>();
  return {
    ...actual,
    searchAddressInArea: vi.fn(),
    searchAddress: vi.fn(),
    searchOpenStreetMap: vi.fn(),
    searchOpenStreetMapInArea: vi.fn(),
  };
});

const inside = { lat: DEFAULT_SERVICE_AREA.centerLat, lng: DEFAULT_SERVICE_AREA.centerLng };
const DRAFT_KEY = 'resq.operator.createIncidentDraft';

/** Form lưu nháp theo tài khoản (sessionStorage) → cần user đăng nhập. */
const renderAs = (ui: ReactElement, userId = 'op1') => {
  const wrap = (node: ReactElement) => (
    <AuthContext.Provider value={{ user: { id: userId } } as unknown as AuthContextType}>{node}</AuthContext.Provider>
  );
  const result = render(wrap(ui));
  return { ...result, rerender: (next: ReactElement) => result.rerender(wrap(next)) };
};

const props = (o: Partial<React.ComponentProps<typeof CreateIncidentPanel>> = {}) => ({
  position: null,
  onLocate: vi.fn(),
  nearby: [],
  onViewIncident: vi.fn(),
  onClose: vi.fn(),
  onCreated: vi.fn(),
  ...o,
});

const fillRequired = async () => {
  await userEvent.click(screen.getByRole('button', { name: t('enums.incidentSource.Cctv') }));
  await userEvent.click(screen.getByRole('button', { name: t('enums.category.fire') }));
  await userEvent.click(screen.getByRole('button', { name: t('enums.severity.level2') }));
  await userEvent.type(screen.getByPlaceholderText(t('liveMap.create.notesPlaceholder')), 'Camera thấy khói');
};

beforeEach(() => {
  vi.clearAllMocks();
  mockStore.current = makeDispatchStore();
  vi.mocked(mapboxService.tryReverseGeocode).mockResolvedValue('Đường D1, Khu CNC');
});

describe('CreateIncidentPanel', () => {
  it('bấm tạo khi trống → báo lỗi từng mục, không gọi API', async () => {
    renderAs(<CreateIncidentPanel {...props()} />);
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.submit') }));
    for (const key of ['requiredLocation', 'requiredSource', 'requiredType', 'requiredSeverity']) {
      expect(screen.getByText(t(`liveMap.create.${key}`))).toBeInTheDocument();
    }
    expect(mockStore.current.createOperatorIncident).not.toHaveBeenCalled();
  });

  it('có ghim → tra ngược địa chỉ; tạo thành công', async () => {
    const p = props({ position: inside });
    renderAs(<CreateIncidentPanel {...p} />);
    expect(await screen.findByDisplayValue('Đường D1, Khu CNC')).toBeInTheDocument();
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.submit') }));
    expect(mockStore.current.createOperatorIncident).toHaveBeenCalledWith({
      title: undefined,
      description: undefined,
      latitude: inside.lat,
      longitude: inside.lng,
      locationAddress: 'Đường D1, Khu CNC',
      source: 'Cctv',
      eventType: 'FireExplosion',
      severity: 'Level2',
      operatorNotes: 'Camera thấy khói',
      // Loại chung của nhóm → không gửi, backend tự lấy theo eventType.
      incidentTypeCode: undefined,
      reporterName: undefined,
      reporterPhone: undefined,
      mediaUrls: [],
    });
    await waitFor(() => expect(p.onCreated).toHaveBeenCalledWith(expect.objectContaining({ incidentId: 'new', title: 'Đường D1, Khu CNC' })));
    // Tạo xong → xóa nháp.
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('tra ngược không ra địa chỉ (null) → ô địa chỉ trống + nhắc nhập tay, không điền địa chỉ mặc định', async () => {
    vi.mocked(mapboxService.tryReverseGeocode).mockResolvedValueOnce('Đường D1, Khu CNC').mockResolvedValueOnce(null);
    const { rerender } = renderAs(<CreateIncidentPanel {...props({ position: inside })} />);
    // Đang tra thì ô hiện chữ "Đang lấy địa chỉ…" → lấy ô theo giá trị sau khi tra xong.
    const addressInput = await screen.findByDisplayValue('Đường D1, Khu CNC');
    expect(screen.queryByText(t('liveMap.create.addressNotFound'))).not.toBeInTheDocument();

    // Dời ghim tới chỗ tra không ra → xóa địa chỉ của ghim cũ (không còn đúng), hiện câu nhắc.
    const moved = { lat: inside.lat + 0.001, lng: inside.lng };
    rerender(<CreateIncidentPanel {...props({ position: moved })} />);
    expect(await screen.findByText(t('liveMap.create.addressNotFound'))).toBeInTheDocument();
    expect(addressInput).toHaveValue('');
    expect(mapboxService.tryReverseGeocode).toHaveBeenLastCalledWith(moved.lng, moved.lat);

    // Bấm tạo khi chưa nhập địa chỉ → báo thiếu địa chỉ, không gửi.
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.submit') }));
    expect(screen.getByText(t('liveMap.create.requiredAddress'))).toBeInTheDocument();
    expect(mockStore.current.createOperatorIncident).not.toHaveBeenCalled();

    // Operator tự gõ → câu nhắc ẩn.
    await userEvent.type(addressInput, 'Cổng KCNC');
    expect(screen.queryByText(t('liveMap.create.addressNotFound'))).not.toBeInTheDocument();
  });

  it('ghi chú < 5 ký tự → lỗi, không gửi', async () => {
    renderAs(<CreateIncidentPanel {...props({ position: inside })} />);
    await screen.findByDisplayValue('Đường D1, Khu CNC');
    await userEvent.click(screen.getByRole('button', { name: t('enums.incidentSource.Cctv') }));
    await userEvent.click(screen.getByRole('button', { name: t('enums.category.fire') }));
    await userEvent.click(screen.getByRole('button', { name: t('enums.severity.level2') }));
    await userEvent.type(screen.getByPlaceholderText(t('liveMap.create.notesPlaceholder')), 'khói');
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.submit') }));
    expect(screen.getByText(t('liveMap.create.notesMin', { min: 5, length: 4 }))).toBeInTheDocument();
    expect(mockStore.current.createOperatorIncident).not.toHaveBeenCalled();
  });

  it('§31: chọn loại chi tiết trong nhóm Khác → gửi incidentTypeCode', async () => {
    const type = (code: string, nameVi: string): IncidentTypeDto =>
      ({ id: code, code, nameVi, nameEn: code, name: nameVi, category: 'Other', isActive: true, displayOrder: 0 }) as IncidentTypeDto;
    mockStore.current = makeDispatchStore({ incidentTypesOf: () => [type('Other', 'Sự cố khác'), type('OilSpill', 'Tràn dầu')] });
    renderAs(<CreateIncidentPanel {...props({ position: inside })} />);
    await screen.findByDisplayValue('Đường D1, Khu CNC');
    await userEvent.click(screen.getByRole('button', { name: t('enums.incidentSource.Cctv') }));
    await userEvent.click(screen.getByRole('button', { name: t('enums.category.other') }));
    await userEvent.click(screen.getByRole('radio', { name: 'Tràn dầu' }));
    await userEvent.click(screen.getByRole('button', { name: t('enums.severity.level1') }));
    await userEvent.type(screen.getByPlaceholderText(t('liveMap.create.notesPlaceholder')), 'Tràn dầu trên đường D1');
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.submit') }));
    expect(mockStore.current.createOperatorIncident).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'Other', incidentTypeCode: 'OilSpill', severity: 'Level1' }),
    );
  });

  it('bản nháp: lưu theo tài khoản, mở lại điền lại; tài khoản khác không thấy', async () => {
    const first = renderAs(<CreateIncidentPanel {...props()} />);
    await userEvent.click(screen.getByRole('button', { name: t('enums.category.accident') }));
    await userEvent.type(screen.getByPlaceholderText(t('liveMap.create.notesPlaceholder')), 'Va chạm 2 xe');
    expect(JSON.parse(sessionStorage.getItem(DRAFT_KEY)!)).toMatchObject({ userId: 'op1', category: 'accident', notes: 'Va chạm 2 xe' });
    first.unmount();

    const again = renderAs(<CreateIncidentPanel {...props()} />);
    expect(screen.getByDisplayValue('Va chạm 2 xe')).toBeInTheDocument();
    again.unmount();

    renderAs(<CreateIncidentPanel {...props()} />, 'op2');
    expect(screen.queryByDisplayValue('Va chạm 2 xe')).not.toBeInTheDocument();
  });

  it('trang yêu cầu đóng (closeRequestKey tăng) → đóng, giữ nháp', async () => {
    const p = props();
    const view = renderAs(<CreateIncidentPanel {...p} />);
    await userEvent.click(screen.getByRole('button', { name: t('enums.category.fire') }));
    view.rerender(<CreateIncidentPanel {...p} closeRequestKey={1} />);
    expect(p.onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sessionStorage.getItem(DRAFT_KEY)).not.toBeNull();
  });

  it('ghim ngoài khu vực → cảnh báo và khóa nút tạo', async () => {
    renderAs(<CreateIncidentPanel {...props({ position: { lat: inside.lat + 0.1, lng: inside.lng } })} />);
    expect(screen.getAllByText(t('liveMap.create.outOfAreaTitle')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: t('liveMap.create.submit') })).toBeDisabled();
  });

  it('chọn Điện thoại → mở mục người báo; SĐT sai định dạng', async () => {
    renderAs(<CreateIncidentPanel {...props({ position: inside })} />);
    await userEvent.click(screen.getByRole('button', { name: t('enums.incidentSource.PhoneCall') }));
    const phone = screen.getByRole('textbox', { name: t('liveMap.create.reporterPhone') });
    await userEvent.type(phone, '01234567890');
    expect(screen.getByText(t('liveMap.create.phoneInvalid'))).toBeInTheDocument();
    await userEvent.clear(phone);
    await userEvent.type(phone, '0981-234-567');
    expect(phone).toHaveValue('0981234567');
    expect(screen.queryByText(t('liveMap.create.phoneInvalid'))).not.toBeInTheDocument();
  });

  it('cảnh báo trùng sự cố gần đó: xem / không trùng', async () => {
    const p = props({ position: inside, nearby: [{ incident: makeIncident({ id: 'dup', title: 'SOS cũ' }), distanceM: 120, minutesAgo: 8 }] });
    renderAs(<CreateIncidentPanel {...p} />);
    expect(screen.getByText(t('liveMap.create.duplicateTitle', { count: 1 }))).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.create.duplicateMeta', { distance: 120, minutes: 8 }), { exact: false })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.viewIncident') }));
    expect(p.onViewIncident).toHaveBeenCalledWith('dup');
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.notDuplicate') }));
    expect(screen.queryByText(t('liveMap.create.duplicateTitle', { count: 1 }))).not.toBeInTheDocument();
  });

  it('chọn gợi ý địa chỉ → dời ghim', async () => {
    vi.mocked(searchAddressInArea).mockResolvedValue([{ label: 'ĐH FPT, Lô E2a', lat: 10.84, lng: 106.81 }]);
    const p = props();
    renderAs(<CreateIncidentPanel {...p} />);
    await userEvent.type(screen.getByPlaceholderText(t('liveMap.create.addressPlaceholder')), 'FPT');
    const suggestion = await screen.findByText('ĐH FPT, Lô E2a');
    fireEvent.mouseDown(suggestion.closest('button')!);
    expect(p.onLocate).toHaveBeenCalledWith({ lat: 10.84, lng: 106.81 });
    expect(screen.getByDisplayValue('ĐH FPT, Lô E2a')).toBeInTheDocument();
  });

  it('tải ảnh hiện trường và xóa', async () => {
    vi.mocked(mediaService.upload).mockResolvedValue('https://cdn/a.jpg');
    const { container } = renderAs(<CreateIncidentPanel {...props()} />);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.create.more')) }));
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
    });
    expect(mediaService.upload).toHaveBeenCalled();
    expect(screen.getByText(t('liveMap.create.media', { count: 1, max: 5 }))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.removeMedia') }));
    expect(screen.getByText(t('liveMap.create.media', { count: 0, max: 5 }))).toBeInTheDocument();
  });

  it('tải ảnh lỗi', async () => {
    vi.mocked(mediaService.upload).mockRejectedValue(new Error('File quá lớn'));
    const { container } = renderAs(<CreateIncidentPanel {...props()} />);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.create.more')) }));
    await act(async () => {
      fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], 'a.jpg')] } });
    });
    expect(screen.getByText('File quá lớn')).toBeInTheDocument();
  });

  it('lỗi từ server hiện danh sách lỗi', async () => {
    vi.mocked(mockStore.current.createOperatorIncident).mockResolvedValue({ ok: false, message: 'Không hợp lệ', errors: ['Thiếu ghi chú'] });
    renderAs(<CreateIncidentPanel {...props({ position: inside })} />);
    await screen.findByDisplayValue('Đường D1, Khu CNC');
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.create.submit') }));
    const alert = await screen.findByText('Không hợp lệ');
    expect(alert.closest('[role=alert]')).toHaveTextContent('Thiếu ghi chú');
  });

  it('đóng khi đang nhập → xác nhận bỏ; trống → đóng ngay; Esc', async () => {
    const p = props();
    const { unmount } = renderAs(<CreateIncidentPanel {...p} />);
    await userEvent.click(screen.getByRole('button', { name: t('common.close') }));
    expect(p.onClose).toHaveBeenCalledTimes(1);
    unmount();

    const p2 = props();
    renderAs(<CreateIncidentPanel {...p2} />);
    await userEvent.click(screen.getByRole('button', { name: t('enums.category.accident') }));
    await userEvent.click(screen.getByRole('button', { name: t('common.close') }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: t('liveMap.create.keepEditing') }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('liveMap.create.discard') }));
    expect(p2.onClose).toHaveBeenCalled();
    // Chỉ Hủy / X / Esc mới bỏ nháp.
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});
