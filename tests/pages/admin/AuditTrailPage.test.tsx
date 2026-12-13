import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AuditTrailPage from '@/pages/admin/AuditTrailPage';
import { auditTrailService } from '@/services/admin/auditTrailService';
import { apiClient } from '@/services/apiClient';
import { page, renderWithRouter, t } from '../../setup/render';
import type { AuditTrailEntryDto, SystemAuditLogDto } from '@/types/auditTrail';

vi.mock('@/services/admin/auditTrailService', async (orig) => ({
  ...(await orig<typeof import('@/services/admin/auditTrailService')>()),
  auditTrailService: { list: vi.fn(), listSystem: vi.fn() },
}));

const svc = vi.mocked(auditTrailService);
const GUID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';

const entry = (o: Partial<AuditTrailEntryDto>): AuditTrailEntryDto => ({
  id: 'e1',
  incidentId: GUID,
  incidentTitle: 'Cháy kho',
  actorId: 'op1',
  actorName: 'Op Lan',
  actorRole: 'Operator',
  action: 'Verified',
  description: 'Xác minh Cấp 3',
  oldStateJson: '{"status":"Pending"}',
  newStateJson: '{"status":"Verified"}',
  timestamp: '2026-10-01T01:02:03Z',
  ...o,
});

const sysLog = (o: Partial<SystemAuditLogDto>): SystemAuditLogDto => ({
  id: 'x1',
  actorId: 'ad',
  actorName: 'Admin',
  actorRole: 'Admin',
  action: 'Updated',
  entityType: 'Station',
  entityId: 'st-1',
  entityName: 'Trạm A',
  description: 'Sửa trạm',
  oldValueJson: '{"name":"Trạm A","radius":5,"phone":"114"}',
  newValueJson: '{"name":"Trạm A2","radius":5,"phone":"114"}',
  ipAddress: '10.0.0.1',
  timestamp: '2026-10-01T01:00:00Z',
  ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  svc.list.mockResolvedValue(page([entry({})]) as never);
  svc.listSystem.mockResolvedValue(page([sysLog({})]) as never);
});

describe('AuditTrailPage – tab sự cố', () => {
  it('mặc định tab sự cố; mã sự cố từ URL', async () => {
    renderWithRouter(<AuditTrailPage />, `/admin/audit-trail?incident=${GUID}&action=Verified`);
    expect(screen.getByRole('tab', { name: t('admin.monitoring.audit.tabs.incident') })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Xác minh Cấp 3')).toBeInTheDocument();
    expect(svc.list).toHaveBeenCalledWith({ incidentId: GUID, action: 'Verified', fromDate: undefined, toDate: undefined }, { pageIndex: 1, pageSize: 20 });
  });

  it('§38: gõ mã SC (đủ hoặc một phần) → lọc incidentCode; dán GUID → lọc incidentId', async () => {
    renderWithRouter(<AuditTrailPage />);
    await screen.findByText('Xác minh Cấp 3');
    const input = screen.getByPlaceholderText(t('admin.monitoring.audit.incidentIdPlaceholder'));
    expect(screen.getByText(t('admin.monitoring.audit.incidentIdHint'))).toBeInTheDocument();
    await userEvent.type(input, '0042');
    await waitFor(() =>
      expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ incidentId: undefined, incidentCode: '0042' }), { pageIndex: 1, pageSize: 20 }),
    );
    await userEvent.clear(input);
    await userEvent.type(input, GUID);
    await waitFor(() =>
      expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ incidentId: GUID, incidentCode: undefined }), { pageIndex: 1, pageSize: 20 }),
    );
  });

  it('drawer chi tiết: trước → sau tiếng Việt dễ đọc, lọc theo sự cố', async () => {
    renderWithRouter(<AuditTrailPage />);
    await userEvent.click(await screen.findByText('Xác minh Cấp 3'));
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.audit.detailTitle') });
    expect(within(drawer).getByText(t('admin.monitoring.audit.field.status'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.incident.status.Pending'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.incident.status.Verified'))).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: t('admin.monitoring.audit.viewIncidentRecords') }));
    await waitFor(() => expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ incidentId: GUID }), expect.anything()));
  });

  it('sự cố gom trùng: dịch rõ trường dữ liệu, hiện thông tin & diễn biến sự cố gốc và nhảy sang nhật ký sự cố gốc', async () => {
    const parentId = '08236dc1-efaa-48ba-acfe-e85d23d804ed';
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: parentId,
          code: 'SC-261212-0016',
          title: 'Tai nạn giao thông ngã tư D1',
          locationAddress: 'Đường D1, KCN',
          status: 'Completed',
          severity: 'Level2',
          responsibleStationName: 'Trạm KCN 1',
        },
      },
    } as never);

    svc.list
      .mockResolvedValueOnce(
        page([
          entry({
            action: 'Created',
            incidentCode: 'SC-261212-0017',
            description: 'Tiếp nhận báo cáo SOS',
            oldStateJson: null,
            newStateJson: JSON.stringify({
              status: 'Linked',
              mediaCount: 1,
              queuedForAi: false,
              linkedToIncidentId: parentId,
              linkDistanceMeters: 105.7,
              reportedEventType: 'TrafficAccident',
            }),
          }),
        ]) as never,
      )
      .mockResolvedValueOnce(
        page([
          entry({
            id: 'p-log-1',
            incidentId: parentId,
            incidentCode: 'SC-261212-0016',
            action: 'Completed',
            description: 'Đã xử lý xong hiện trường',
          }),
        ]) as never,
      );

    renderWithRouter(<AuditTrailPage />);
    await userEvent.click(await screen.findByText('Tiếp nhận báo cáo SOS'));
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.audit.detailTitle') });

    expect(within(drawer).getByText(t('admin.monitoring.audit.field.mediaCount'))).toBeInTheDocument();
    expect(within(drawer).getByText('105.7 m')).toBeInTheDocument();
    expect(within(drawer).getByText(t('enums.category.accident'))).toBeInTheDocument();
    expect(await within(drawer).findByText('Tai nạn giao thông ngã tư D1')).toBeInTheDocument();
    expect(within(drawer).getByText('Đã xử lý xong hiện trường')).toBeInTheDocument();

    await userEvent.click(
      within(drawer).getByRole('button', { name: t('admin.monitoring.audit.relatedIncident.viewAllParentRecords') }),
    );
    await waitFor(() =>
      expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ incidentCode: 'SC-261212-0016' }), expect.anything()),
    );
    getSpy.mockRestore();
  });

  it('bản ghi điều xe: ẩn GUID kỹ thuật mặc định, Việt hóa thuật toán & thời gian ms', async () => {
    svc.list.mockResolvedValueOnce(
      page([
        entry({
          action: 'Dispatched',
          description: 'Điều 2 xe',
          oldStateJson: null,
          newStateJson: JSON.stringify({
            teamIds: ['c39caa25-1916-4e67-99ef-07aa7d163d86'],
            unitIds: ['1dc76a26-96a8-4b5c-9b4b-d0f14e251edf'],
            plates: ['59A-877.96', '59B-433.21'],
            algorithm: 'NearestAvailable',
            extraUnitsOverride: false,
            dispatchTimeMs: 34624,
          }),
        }),
      ]) as never,
    );

    renderWithRouter(<AuditTrailPage />);
    await userEvent.click(await screen.findByText('Điều 2 xe'));
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.audit.detailTitle') });

    expect(within(drawer).getByText(t('admin.monitoring.audit.field.plates'))).toBeInTheDocument();
    expect(within(drawer).getByText('59A-877.96, 59B-433.21')).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.audit.algorithm.NearestAvailable'))).toBeInTheDocument();
    expect(within(drawer).getByText('34.6 s')).toBeInTheDocument();
    expect(within(drawer).queryByText(/c39caa25/)).not.toBeInTheDocument();

    await userEvent.click(
      within(drawer).getByRole('button', { name: t('admin.monitoring.audit.showTechnicalIds', { count: 2 }) }),
    );
    expect(within(drawer).getByText(/c39caa25/)).toBeInTheDocument();
  });

  it('rút lệnh quá hạn: định dạng mảng assignments thành danh sách biển số dễ đọc, không lặp "Hệ thống · Hệ thống"', async () => {
    svc.list.mockResolvedValueOnce(
      page([
        entry({
          actorName: 'System',
          actorRole: 'System',
          action: 'AssignmentRejected',
          description: 'Hệ thống tự rút lệnh 2 xe',
          oldStateJson: null,
          newStateJson: JSON.stringify({
            autoWithdrawn: true,
            reason: 'NoResponse',
            timeoutMinutes: 3,
            assignments: [
              { assignmentId: 'a1', plate: '51C-885.44', teamId: 't1', dispatchedAt: '2026-12-12T00:30:39.026392Z' },
              { assignmentId: 'a2', plate: '51A-665.41', teamId: 't2', dispatchedAt: '2026-12-12T00:30:39.026392Z' },
            ],
          }),
        }),
      ]) as never,
    );

    renderWithRouter(<AuditTrailPage />);
    await userEvent.click(await screen.findByText('Hệ thống tự rút lệnh 2 xe'));
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.audit.detailTitle') });

    expect(within(drawer).getByText(t('admin.monitoring.audit.field.assignments'))).toBeInTheDocument();
    expect(within(drawer).getByText(/51C-885\.44/)).toBeInTheDocument();
    expect(within(drawer).getByText(/51A-665\.41/)).toBeInTheDocument();
    expect(within(drawer).queryByText(/assignmentId/)).not.toBeInTheDocument();
    expect(within(drawer).queryByText('· Hệ thống')).not.toBeInTheDocument();
  });

  it('thẩm định ùn tắc hiện đúng nhãn', async () => {
    svc.list.mockResolvedValue(page([entry({ action: 'StatusChanged', newStateJson: '{"trafficJamStatus":"Dismissed"}', description: 'Ùn tắc' })]) as never);
    renderWithRouter(<AuditTrailPage />);
    expect(await screen.findByText(t('admin.monitoring.audit.trafficJamAction.Dismissed'))).toBeInTheDocument();
  });

  it('lỗi tải', async () => {
    svc.list.mockRejectedValue(new Error('Không có quyền'));
    renderWithRouter(<AuditTrailPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không có quyền');
  });
});

describe('AuditTrailPage – tab quản trị', () => {
  it('chuyển tab → tải nhật ký quản trị', async () => {
    renderWithRouter(<AuditTrailPage />);
    await screen.findByText('Xác minh Cấp 3');
    await userEvent.click(screen.getByRole('tab', { name: t('admin.monitoring.audit.tabs.system') }));
    expect(await screen.findByText('Sửa trạm')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: t('admin.monitoring.audit.tabs.system') })).toHaveAttribute('aria-selected', 'true');
  });

  it('drawer so sánh trước/sau, ẩn trường không đổi, lọc theo đối tượng', async () => {
    renderWithRouter(<AuditTrailPage />, '/admin/audit-trail?tab=system&entityType=Station');
    await userEvent.click(await screen.findByText('Sửa trạm'));
    expect(svc.listSystem).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'Station' }), expect.anything());
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.audit.system.detailTitle') });
    expect(within(drawer).getByText('10.0.0.1')).toBeInTheDocument();
    expect(within(drawer).getByText('Trạm A2')).toBeInTheDocument();
    const toggle = within(drawer).getByRole('button', { name: t('admin.monitoring.audit.system.showUnchanged', { count: 2 }) });
    await userEvent.click(toggle);
    expect(within(drawer).getAllByText('114').length).toBeGreaterThan(0);
    await userEvent.click(within(drawer).getByRole('button', { name: t('admin.monitoring.audit.system.viewEntityRecords') }));
    await waitFor(() => expect(svc.listSystem).toHaveBeenLastCalledWith(expect.objectContaining({ entityId: 'st-1' }), expect.anything()));
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.audit.system.clearEntity') }));
    await waitFor(() => expect(svc.listSystem).toHaveBeenLastCalledWith(expect.objectContaining({ entityId: undefined }), expect.anything()));
  });

  it('bản ghi tạo mới chỉ có "sau"', async () => {
    svc.listSystem.mockResolvedValue(page([sysLog({ action: 'Created', oldValueJson: null, description: 'Tạo trạm' })]) as never);
    renderWithRouter(<AuditTrailPage />, '/admin/audit-trail?tab=system');
    await userEvent.click(await screen.findByText('Tạo trạm'));
    expect(screen.getByText(t('admin.monitoring.audit.system.afterOnly'))).toBeInTheDocument();
  });
});
