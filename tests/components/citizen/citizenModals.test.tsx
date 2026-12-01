import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CitizenPhoneModal } from '@/components/citizen/CitizenPhoneModal';
import { CitizenReportsModal } from '@/components/citizen/CitizenReportsModal';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { incidentService } from '@/services/incidentService';
import { UserRole } from '@/types/auth';
import { t } from '../../setup/render';
import type { IncidentResponseDto } from '@/types/incident';

vi.mock('@/services/incidentService', () => ({
  incidentService: { getIncidents: vi.fn(), getMyReports: vi.fn(), getById: vi.fn() },
}));

const inc = vi.mocked(incidentService);

const withAuth = (ui: ReactElement, ctx: Partial<AuthContextType>) =>
  render(<AuthContext.Provider value={ctx as AuthContextType}>{ui}</AuthContext.Provider>);

const dto = (o: Partial<IncidentResponseDto>): IncidentResponseDto =>
  ({ id: 'abcdef12-3456', title: 'Cháy', description: '', latitude: 10.84, longitude: 106.8, locationAddress: 'D1', status: 'Pending', severity: 'Level2', createdAt: '2026-10-01T00:00:00Z', mediaItems: [], ...o }) as IncidentResponseDto;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CitizenPhoneModal', () => {
  const user = { id: 'c', fullName: 'Dân A', phoneNumber: '' };

  it('đóng → không render', () => {
    const { container } = withAuth(<CitizenPhoneModal isOpen={false} onClose={vi.fn()} />, { user: user as never });
    expect(container).toBeEmptyDOMElement();
  });

  it('SĐT sai định dạng → báo lỗi, không lưu', async () => {
    const updateProfile = vi.fn();
    withAuth(<CitizenPhoneModal isOpen onClose={vi.fn()} />, { user: user as never, updateProfile });
    await userEvent.type(screen.getByPlaceholderText(t('citizen.sos.phoneModalPlaceholder')), '0123');
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('citizen.sos.phoneModalBtnSave')) }));
    expect(screen.getByText(t('citizen.sos.phoneModalInvalidError'))).toBeInTheDocument();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('lưu SĐT hợp lệ vào hồ sơ', async () => {
    const updateProfile = vi.fn().mockResolvedValue({});
    const onSuccess = vi.fn();
    withAuth(<CitizenPhoneModal isOpen onClose={vi.fn()} onSuccess={onSuccess} />, { user: user as never, updateProfile });
    await userEvent.type(screen.getByPlaceholderText(t('citizen.sos.phoneModalPlaceholder')), '0912345678');
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('citizen.sos.phoneModalBtnSave')) }));
    expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ fullName: 'Dân A', phoneNumber: '0912345678' }));
    expect(await screen.findByText(t('citizen.sos.phoneModalSaveSuccess'))).toBeInTheDocument();
    expect(onSuccess).toHaveBeenCalledWith('0912345678');
  });

  it('để trống → xóa SĐT; lỗi hiện thông báo', async () => {
    const updateProfile = vi.fn().mockRejectedValue(new Error('Lỗi mạng'));
    withAuth(<CitizenPhoneModal isOpen onClose={vi.fn()} />, { user: { ...user, phoneNumber: '0912345678' } as never, updateProfile });
    const input = screen.getByPlaceholderText(t('citizen.sos.phoneModalPlaceholder'));
    expect(input).toHaveValue('0912345678');
    await userEvent.clear(input);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('citizen.sos.phoneModalBtnRemove')) }));
    expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ phoneNumber: null }));
    expect(await screen.findByText('Lỗi mạng')).toBeInTheDocument();
  });
});

describe('CitizenReportsModal', () => {
  it('Citizen: chỉ dùng my-reports (mới nhất trước), dọn id lưu cục bộ không thuộc tài khoản', async () => {
    localStorage.setItem('resq_my_reported_incident_ids', JSON.stringify(['r2', 'other-account']));
    // Cùng cấu trúc MyReportDto của backend (reportedAt, mediaUrls / mediaItems).
    inc.getMyReports.mockResolvedValue({
      success: true,
      message: '',
      data: {
        items: [
          { id: 'r1', code: 'SC-1', title: 'Cháy cũ', description: '', locationAddress: 'A', status: 'Completed', severity: 'Level1', reportedAt: '2026-09-01T00:00:00Z', mediaUrls: ['a.jpg'], mediaItems: [] },
          { id: 'r2', code: 'SC-2', title: 'Cháy kho mới', description: '', locationAddress: 'B', status: 'Pending', severity: 'Level2', reportedAt: '2026-10-05T00:00:00Z', mediaUrls: [], mediaItems: [] },
        ],
      },
    } as never);
    withAuth(<CitizenReportsModal isOpen onClose={vi.fn()} />, { user: { role: UserRole.Citizen } as never });
    expect(await screen.findByText('Cháy kho mới')).toBeInTheDocument();
    expect(inc.getMyReports).toHaveBeenCalledWith({ pageSize: 50 });
    expect(inc.getIncidents).not.toHaveBeenCalled();
    // Đã đăng nhập → không gọi chi tiết các id cục bộ (tránh 403 với sự cố của tài khoản khác).
    expect(inc.getById).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('resq_my_reported_incident_ids')!)).toEqual(['r2']);
    const titles = screen.getAllByText(/Cháy kho mới|Cháy cũ/).map((e) => e.textContent);
    expect(titles).toEqual(['Cháy kho mới', 'Cháy cũ']);
    expect(screen.getByText(t('citizen.reports.status.completed'))).toBeInTheDocument();
  });

  it('khách vãng lai: tải chi tiết các sự cố vừa báo từ trình duyệt này, bỏ id không còn truy cập được', async () => {
    localStorage.setItem('resq_my_reported_incident_ids', JSON.stringify(['local-1', 'gone']));
    inc.getById.mockImplementation((id: string) =>
      id === 'local-1'
        ? Promise.resolve({ success: true, message: '', data: dto({ id: 'local-1', title: 'Cháy kho mới', createdAt: '2026-10-05T00:00:00Z' }) } as never)
        : Promise.reject(new Error('403')),
    );
    withAuth(<CitizenReportsModal isOpen onClose={vi.fn()} />, { user: null });
    expect(await screen.findByText('Cháy kho mới')).toBeInTheDocument();
    expect(inc.getMyReports).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('resq_my_reported_incident_ids')!)).toEqual(['local-1']);
  });

  it('Operator / Admin dùng danh sách toàn hệ thống', async () => {
    inc.getIncidents.mockResolvedValue({ success: true, message: '', data: { items: [dto({ status: 'Dispatched', title: 'Đang điều xe' })] } } as never);
    withAuth(<CitizenReportsModal isOpen onClose={vi.fn()} />, { user: { role: UserRole.Operator } as never });
    expect(await screen.findByText('Đang điều xe')).toBeInTheDocument();
    expect(inc.getIncidents).toHaveBeenCalledWith({ pageSize: 50 });
    expect(screen.getAllByText(t('citizen.reports.trackRescueUnit')).length).toBeGreaterThan(0);
  });

  it('khách vãng lai không có báo cáo → trạng thái trống', async () => {
    withAuth(<CitizenReportsModal isOpen onClose={vi.fn()} />, { user: null });
    expect(await screen.findByText(t('citizen.reports.emptyTitle'))).toBeInTheDocument();
  });

  it('lỗi tải → thông báo', async () => {
    inc.getMyReports.mockRejectedValue(new Error('Hết phiên'));
    withAuth(<CitizenReportsModal isOpen onClose={vi.fn()} />, { user: { role: UserRole.Citizen } as never });
    expect(await screen.findByText('Hết phiên')).toBeInTheDocument();
  });

  it('khóa cuộn trang khi mở', async () => {
    const { unmount } = withAuth(<CitizenReportsModal isOpen onClose={vi.fn()} />, { user: null });
    expect(document.body.style.overflow).toBe('hidden');
    await screen.findByText(t('citizen.reports.emptyTitle'));
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});
