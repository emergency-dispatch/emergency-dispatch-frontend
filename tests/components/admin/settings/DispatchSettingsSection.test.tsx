import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DispatchSettingsSection } from '@/components/admin/settings/DispatchSettingsSection';
import { adminSettingsService, type DispatchSettings } from '@/services/admin/adminSettingsService';
import { expectToast, renderWithRouter, t } from '../../../setup/render';

// Tham số điều phối nằm chung trang "Điều phối & leo thang" (/admin/settings/escalation); /admin/settings/dispatch chỉ chuyển hướng.
vi.mock('@/services/admin/adminSettingsService', async (orig) => ({
  ...(await orig<typeof import('@/services/admin/adminSettingsService')>()),
  adminSettingsService: { getDispatchSettings: vi.fn(), getEscalationSettings: vi.fn(), updateDispatchSettings: vi.fn(), getDefaults: vi.fn() },
}));

const svc = vi.mocked(adminSettingsService);
// Đủ trường như DispatchSettingsDto của backend — PUT ghi đè cả object.
const dispatch: DispatchSettings = {
  weights: { distance: 0.5, stationLoad: 0.3, activeMissions: 0.2 },
  radiusStepsKm: [10, 15],
  recoveryMinutes: 5,
  autoExpireHours: 24,
  autoDispatchEnabled: false,
  autoDispatchMinConfidence: 0.9,
  autoDispatchMode: 'Ensemble',
  autoDispatchDuplicateRadiusMeters: 500,
  autoDispatchDuplicateWindowMinutes: 30,
};

beforeEach(() => {
  vi.clearAllMocks();
  svc.getDispatchSettings.mockResolvedValue({ values: dispatch, updatedAt: '2026-10-01T03:00:00Z', updatedByName: 'Admin A' });
  svc.getEscalationSettings.mockResolvedValue({ values: { maxRadiusKm: 30 } as never, updatedAt: null, updatedByName: null });
});

const weightInputs = () => screen.getAllByRole('spinbutton').slice(0, 3);
const field = (label: string) => screen.getByText(label).closest('div')!.querySelector('input')!;
const save = () => screen.getByRole('button', { name: t('admin.common.settings.save') });
const sumText = (n: number) => `${t('admin.settings.dispatch.weightSum')} ${n} / 1`;

describe('DispatchSettingsSection', () => {
  it('đang tải → form; lưu bị khóa khi chưa đổi; người cập nhật gần nhất', async () => {
    renderWithRouter(<DispatchSettingsSection />);
    expect(screen.getByText(t('admin.common.settings.loading'))).toBeInTheDocument();
    expect(await screen.findByText(t('admin.settings.dispatch.weightsTitle'))).toBeInTheDocument();
    expect(save()).toBeDisabled();
    expect(screen.getByRole('button', { name: t('admin.common.settings.discard') })).toBeDisabled();
    expect(screen.getByText(/Admin A/)).toBeInTheDocument();
    expect(screen.getByText(sumText(1))).toBeInTheDocument();
  });

  it('tổng trọng số ≠ 1 → báo lỗi, không lưu được; hủy thay đổi', async () => {
    renderWithRouter(<DispatchSettingsSection />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    const [distance] = weightInputs();
    await userEvent.clear(distance);
    await userEvent.type(distance, '0.6');
    expect(screen.getByText(sumText(1.1))).toBeInTheDocument();
    expect(screen.getByText(t('admin.settings.validation.weightsSum'))).toBeInTheDocument();
    expect(save()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: t('admin.common.settings.discard') }));
    expect(screen.getByText(sumText(1))).toBeInTheDocument();
  });

  it('thêm / bỏ nấc bán kính, lưu cả object kèm phần AI tự điều phối', async () => {
    svc.updateDispatchSettings.mockResolvedValue({ values: dispatch, updatedAt: 'x', updatedByName: null });
    const onSaved = vi.fn();
    renderWithRouter(<DispatchSettingsSection onSaved={onSaved} />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    await userEvent.click(screen.getByRole('button', { name: t('admin.settings.dispatch.addStep') }));
    expect(screen.getByRole('spinbutton', { name: t('admin.settings.dispatch.stepLabel', { n: 3 }) })).toHaveValue(20);
    await userEvent.click(screen.getByRole('button', { name: t('admin.settings.dispatch.removeStep', { n: 1 }) }));
    await userEvent.click(save());
    expect(svc.updateDispatchSettings).toHaveBeenCalledWith({ ...dispatch, radiusStepsKm: [15, 20] });
    await expectToast(t('admin.settings.dispatch.saved'));
    // Khung leo thang cùng trang tải lại để kiểm tra theo nấc mới.
    expect(onSaved).toHaveBeenCalled();
  });

  it('nấc cuối vượt bán kính tối đa của cấu hình leo thang → lỗi', async () => {
    renderWithRouter(<DispatchSettingsSection />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    const step2 = screen.getByRole('spinbutton', { name: t('admin.settings.dispatch.stepLabel', { n: 2 }) });
    await userEvent.clear(step2);
    await userEvent.type(step2, '45');
    expect(screen.getByText(t('admin.settings.validation.stepsExceedMax', { km: 30 }))).toBeInTheDocument();
  });

  it('§59 đánh dấu quá hạn: ngoài 1–168 giờ → lỗi', async () => {
    renderWithRouter(<DispatchSettingsSection />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    const hours = field(t('admin.settings.dispatch.autoExpire'));
    await userEvent.clear(hours);
    await userEvent.type(hours, '169');
    expect(screen.getByText(t('admin.settings.validation.autoExpireRange', { min: 1, max: 168 }))).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('AI tự điều phối: bật, chọn Single, ngưỡng theo % (lưu 0.85); ngoài giới hạn backend → lỗi kể cả khi đang tắt', async () => {
    svc.updateDispatchSettings.mockResolvedValue({ values: dispatch, updatedAt: 'x', updatedByName: null });
    renderWithRouter(<DispatchSettingsSection />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    const confidence = field(t('admin.settings.dispatch.auto.confidence'));
    expect(confidence).toHaveValue(90);
    await userEvent.clear(confidence);
    await userEvent.type(confidence, '40');
    expect(screen.getByText(t('admin.settings.validation.confidenceRange', { min: 50, max: 100 }))).toBeInTheDocument();
    const radius = field(t('admin.settings.dispatch.auto.duplicateRadius'));
    await userEvent.clear(radius);
    await userEvent.type(radius, '6000');
    expect(screen.getByText(t('admin.settings.validation.duplicateRadiusRange', { min: 50, max: 5000 }))).toBeInTheDocument();
    expect(save()).toBeDisabled();

    await userEvent.clear(confidence);
    await userEvent.type(confidence, '85');
    await userEvent.clear(radius);
    await userEvent.type(radius, '300');
    await userEvent.click(screen.getByRole('checkbox', { name: t('admin.settings.dispatch.auto.enable') }));
    await userEvent.click(screen.getByRole('radio', { name: new RegExp(t('admin.settings.dispatch.auto.modes.Single')) }));
    await userEvent.click(save());
    expect(svc.updateDispatchSettings).toHaveBeenCalledWith({
      ...dispatch,
      autoDispatchEnabled: true,
      autoDispatchMode: 'Single',
      autoDispatchMinConfidence: 0.85,
      autoDispatchDuplicateRadiusMeters: 300,
    });
  });

  it('khôi phục mặc định (có xác nhận) → điền sẵn, chưa lưu', async () => {
    svc.getDefaults.mockResolvedValue({
      dispatch: { ...dispatch, recoveryMinutes: 10 },
      escalation: {} as never,
      serviceArea: {} as never,
      duplicateDetection: {} as never,
    });
    renderWithRouter(<DispatchSettingsSection />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    await userEvent.click(screen.getByRole('button', { name: t('admin.common.settings.restoreDefaults') }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('admin.common.settings.restoreConfirm') }));
    await expectToast(t('admin.common.settings.defaultsFilled'));
    await waitFor(() => expect(save()).toBeEnabled());
    expect(svc.updateDispatchSettings).not.toHaveBeenCalled();
  });

  it('lỗi lưu / lỗi tải', async () => {
    svc.updateDispatchSettings.mockRejectedValue(new Error('Cấu hình không hợp lệ'));
    const { unmount } = renderWithRouter(<DispatchSettingsSection />);
    await screen.findByText(t('admin.settings.dispatch.weightsTitle'));
    const recovery = field(t('admin.settings.dispatch.recovery'));
    await userEvent.clear(recovery);
    await userEvent.type(recovery, '7');
    await userEvent.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent('Cấu hình không hợp lệ');
    unmount();

    svc.getDispatchSettings.mockRejectedValue(new Error('403'));
    renderWithRouter(<DispatchSettingsSection />);
    expect(await screen.findByRole('alert')).toHaveTextContent('403');
  });
});
