import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReportsPage from '@/pages/admin/ReportsPage';
import { reportAdminService } from '@/services/admin/reportAdminService';
import * as reportAnalytics from '@/services/admin/reportAnalytics';
import type { RichIncidentRecord } from '@/services/admin/reportAnalytics';
import { stationAdminService } from '@/services/admin/stationAdminService';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { expectToast, page, t } from '../../setup/render';

vi.mock('@/services/admin/reportAdminService', () => ({
  reportAdminService: { listIncidents: vi.fn(), getSummary: vi.fn(), exportIncidents: vi.fn() },
}));
vi.mock('@/services/admin/reportAnalytics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/admin/reportAnalytics')>();
  return { ...actual, loadRichReportDataset: vi.fn() };
});
vi.mock('@/services/admin/stationAdminService', () => ({ stationAdminService: { list: vi.fn() } }));

const svc = vi.mocked(reportAdminService);
const loadRichSpy = vi.mocked(reportAnalytics.loadRichReportDataset);

const record = (o: Partial<RichIncidentRecord>): RichIncidentRecord => ({
  id: 'i1',
  code: 'SC-261001-0001',
  title: 'Cháy kho',
  locationAddress: 'Đường D1',
  eventType: 'FireExplosion',
  source: 'CitizenApp',
  severity: 'Level3',
  aiSeverityScore: 88,
  status: 'Completed',
  cancellationReason: null,
  resolutionSummary: 'Đã dập tắt',
  responsibleStationId: 's1',
  responsibleStationName: 'Trạm A',
  isDuplicate: false,
  duplicateOfCode: null,
  linkedReportCount: 0,
  isOutOfServiceArea: false,
  backupRequestCount: 0,
  backupFulfilledCount: 0,
  escalationCount: 0,
  hasReinforcement: false,
  assignmentsCount: 1,
  rejectedAssignmentsCount: 0,
  reportedAt: '2026-10-01T01:00:00Z',
  verifiedAt: '2026-10-01T01:02:00Z',
  firstDispatchedAt: '2026-10-01T01:03:00Z',
  firstArrivedAt: '2026-10-01T01:12:00Z',
  closedAt: '2026-10-01T02:15:00Z',
  responseMinutes: 12,
  resolutionMinutes: 75,
  verifiedByName: 'Op A',
  closedByName: null,
  stations: ['Trạm A'],
  units: ['51A-1'],
  stationIds: ['s1'],
  unitIds: ['u1'],
  unitDispatches: [
    {
      rescueUnitId: 'u1',
      plateNumber: '51A-1',
      unitType: 'FireTruck',
      stationId: 's1',
      stationName: 'Trạm A',
      dispatchedAt: '2026-10-01T01:03:00Z',
      arrivedAt: '2026-10-01T01:12:00Z',
      completedAt: '2026-10-01T02:15:00Z',
      isCompleted: true,
      isReinforcement: false,
      responseMinutes: 9,
    },
  ],
  rejectedPlates: [],
  ...o,
});

function AuditProbe() {
  return <div data-testid="audit">{useLocation().search}</div>;
}

const renderPage = (url = '/admin/reports') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/admin/reports" element={<ReportsPage />} />
        <Route path="/admin/audit-trail" element={<AuditProbe />} />
      </Routes>
      <ToastHost />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(stationAdminService.list).mockResolvedValue(page([{ id: 's1', name: 'Trạm A' }]) as never);
  loadRichSpy.mockResolvedValue({
    truncated: false,
    items: [
      record({}),
      record({
        id: 'i2',
        code: 'SC-261001-0002',
        title: 'Báo khống',
        status: 'Cancelled',
        cancellationReason: 'FalseReport',
        severity: 'Unclassified',
        resolutionMinutes: null,
        responseMinutes: null,
        unitDispatches: [],
        units: [],
        unitIds: [],
      }),
    ],
  });
});

describe('ReportsPage', () => {
  it('thẻ thống kê và bảng; đọc bộ lọc từ URL (ngày sai định dạng bị bỏ)', async () => {
    renderPage('/admin/reports?from=2026-10-01&to=01/10/2026&status=Cancelled&severity=Unclassified&station=s1');
    expect(await screen.findByText('Báo khống')).toBeInTheDocument();
    expect(loadRichSpy).toHaveBeenCalledWith('2026-10-01', undefined);
    expect(within(screen.getByRole('table')).getByText(t('enums.cancellationReason.FalseReport'))).toBeInTheDocument();
    expect(screen.queryByText('Cháy kho')).not.toBeInTheDocument();
  });

  it('xóa bộ lọc', async () => {
    renderPage('/admin/reports?status=Completed');
    await screen.findByText('Cháy kho');
    expect(screen.queryByText('Báo khống')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('admin.common.clearFilters') }));
    expect(await screen.findByText('Báo khống')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('admin.common.clearFilters') })).not.toBeInTheDocument();
  });

  it('xuất CSV thành công / PDF lỗi, cảnh báo chạm trần và mở rộng 4 chỉ số phụ', async () => {
    loadRichSpy.mockResolvedValue({ truncated: true, items: [record({})] });
    svc.exportIncidents.mockResolvedValueOnce('bao-cao.csv').mockRejectedValueOnce(new Error('Quá 5000 dòng'));
    renderPage();
    expect(await screen.findByText(t('admin.monitoring.reports.truncatedNotice'))).toBeInTheDocument();
    expect(screen.queryByText('1 giờ 15 phút')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.reports.expandStats') }));
    expect(screen.getAllByText('1 giờ 15 phút').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.reports.exportCsv') }));
    expect(svc.exportIncidents).toHaveBeenCalledWith(expect.objectContaining({ status: 'All' }), 'Csv');
    await expectToast(t('admin.monitoring.reports.downloaded', { name: 'bao-cao.csv' }));
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.reports.exportPdf') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Quá 5000 dòng');
  });

  it('không có dữ liệu → khóa nút xuất', async () => {
    loadRichSpy.mockResolvedValue({ truncated: false, items: [] });
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: new RegExp(t('admin.monitoring.reports.tabs.incidents')) }));
    expect(await screen.findByText(t('admin.monitoring.reports.table.empty'))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: t('admin.monitoring.reports.exportCsv') })).toBeDisabled());
  });

  it('mở chi tiết sự cố → mốc thời gian, chuyển sang nhật ký', async () => {
    loadRichSpy.mockResolvedValue({
      truncated: false,
      items: [record({ firstDispatchedAt: null, firstArrivedAt: null })],
    });
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: new RegExp(t('admin.monitoring.reports.tabs.incidents')) }));
    await userEvent.click(await screen.findByText('Cháy kho'));
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.reports.drawer.title') });
    expect(within(drawer).getByText('Đã dập tắt')).toBeInTheDocument();
    expect(within(drawer).getByText('88%')).toBeInTheDocument();
    expect(within(drawer).getAllByText(t('admin.monitoring.reports.drawer.none')).length).toBeGreaterThan(0);
    await userEvent.click(within(drawer).getByRole('button', { name: t('admin.monitoring.reports.drawer.viewAudit') }));
    expect(screen.getByTestId('audit')).toHaveTextContent('?incident=i1');
  });

  it('mặc định tab Phân tích, thu gọn bộ lọc nâng cao, sắp xếp & drill-down theo đội xe', async () => {
    loadRichSpy.mockResolvedValue({
      truncated: false,
      items: [
        record({
          id: 'i1',
          title: 'Cháy nhà xưởng',
          hasReinforcement: true,
          backupRequestCount: 1,
          backupFulfilledCount: 1,
          unitIds: ['u1', 'u2'],
          units: ['51A-1', '51B-9999'],
          unitDispatches: [
            {
              rescueUnitId: 'u1',
              plateNumber: '51A-1',
              unitType: 'FireTruck',
              stationId: 's1',
              stationName: 'Trạm A',
              dispatchedAt: '2026-10-01T01:03:00Z',
              arrivedAt: '2026-10-01T01:10:00Z',
              completedAt: '2026-10-01T02:00:00Z',
              isCompleted: true,
              isReinforcement: false,
              responseMinutes: 7,
            },
            {
              rescueUnitId: 'u2',
              plateNumber: '51B-9999',
              unitType: 'Ambulance',
              stationId: 's2',
              stationName: 'Trạm B',
              dispatchedAt: '2026-10-01T01:08:00Z',
              arrivedAt: '2026-10-01T01:18:00Z',
              completedAt: '2026-10-01T02:00:00Z',
              isCompleted: true,
              isReinforcement: true,
              responseMinutes: 10,
            },
          ],
        }),
        record({
          id: 'i-dup',
          title: 'Tin trùng cháy xưởng',
          status: 'Linked',
          isDuplicate: true,
          duplicateOfCode: 'SC-261001-0001',
          unitDispatches: [],
          units: [],
          unitIds: [],
        }),
      ],
    });

    renderPage();
    expect(await screen.findByText(t('admin.monitoring.reports.analytics.byEventType'))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.reports.analytics.trendPrev') }));
    expect(screen.getByRole('button', { name: t('admin.monitoring.reports.analytics.trendToday') })).toBeInTheDocument();

    // Bộ lọc nâng cao thu gọn mặc định → bấm mở ra mới thấy ô Loại sự cố
    expect(screen.queryByText(t('admin.monitoring.reports.allEventTypes'))).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('admin.monitoring.reports.advancedFilters')) }));
    expect(screen.getByText(t('admin.monitoring.reports.allEventTypes'))).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.reports.flagBackup') }));

    await userEvent.click(screen.getByRole('tab', { name: new RegExp(t('admin.monitoring.reports.tabs.fleet')) }));
    expect(screen.getByText('51B-9999')).toBeInTheDocument();

    // Sắp xếp theo cột Chi viện → 51B-9999 đứng trước 51A-1
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.reports.fleet.reinforcementCol') }));
    const unitRows = within(screen.getAllByRole('table')[1]).getAllByRole('row').slice(1);
    expect(unitRows[0]).toHaveTextContent('51B-9999');

    await userEvent.click(screen.getByText('51B-9999'));
    expect(screen.getByText(t('admin.monitoring.reports.unitFilterBadge', { plate: '51B-9999' }))).toBeInTheDocument();
    expect(screen.getByText('Cháy nhà xưởng')).toBeInTheDocument();
    expect(screen.queryByText('Tin trùng cháy xưởng')).not.toBeInTheDocument();
  });

  it('hiển thị ảnh thu nhỏ hiện trường trong danh sách sự cố và nút làm mới tải lại dữ liệu', async () => {
    loadRichSpy.mockResolvedValue({
      truncated: false,
      items: [record({ thumbnailUrl: 'https://cdn.example.com/scene-fire.jpg' })],
    });
    renderPage('/admin/reports?status=Completed');
    expect(await screen.findByText('Cháy kho')).toBeInTheDocument();
    const img = document.querySelector('table img');
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/scene-fire.jpg');

    const callsBefore = loadRichSpy.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.refresh') }));
    await waitFor(() => expect(loadRichSpy.mock.calls.length).toBeGreaterThan(callsBefore));
  });
});

describe('reportAnalytics', () => {
  it('tính đúng báo cáo trùng, tỷ lệ hoàn thành (không tính trùng) và Xử lý chính vs Chi viện theo đội xe', () => {
    const items: RichIncidentRecord[] = [
      record({
        id: 'c1',
        status: 'Completed',
        hasReinforcement: true,
        backupRequestCount: 2,
        backupFulfilledCount: 1,
        escalationCount: 1,
        autoDispatchState: 'Dispatched',
        wasAiOverridden: true,
        isOutOfServiceArea: true,
        unitDispatches: [
          {
            rescueUnitId: 'u1',
            plateNumber: '51A-001',
            unitType: 'FireTruck',
            stationId: 's1',
            stationName: 'Trạm A',
            dispatchedAt: '2026-10-01T01:02:00Z',
            arrivedAt: '2026-10-01T01:08:00Z',
            completedAt: '2026-10-01T01:40:00Z',
            isCompleted: true,
            isReinforcement: false,
            responseMinutes: 6,
          },
          {
            rescueUnitId: 'u2',
            plateNumber: '51B-002',
            unitType: 'Ambulance',
            stationId: 's2',
            stationName: 'Trạm B',
            dispatchedAt: '2026-10-01T01:06:00Z',
            arrivedAt: '2026-10-01T01:14:00Z',
            completedAt: '2026-10-01T01:40:00Z',
            isCompleted: true,
            isReinforcement: true,
            responseMinutes: 8,
          },
        ],
      }),
      record({ id: 'd1', status: 'Linked', isDuplicate: true, unitDispatches: [], units: [], unitIds: [] }),
      record({ id: 'd2', status: 'Cancelled', cancellationReason: 'Duplicate', isDuplicate: true, unitDispatches: [], units: [], unitIds: [] }),
      record({ id: 'f1', status: 'Cancelled', cancellationReason: 'FalseReport', unitDispatches: [], units: [], unitIds: [] }),
      record({ id: 'c-self', status: 'Cancelled', cancellationReason: 'CitizenCancelled', unitDispatches: [], units: [], unitIds: [] }),
    ];

    const summary = reportAnalytics.buildReportSummary(items);
    expect(summary.total).toBe(5);
    expect(summary.completed).toBe(1);
    expect(summary.duplicate).toBe(2);
    expect(summary.linkedPendingConfirm).toBe(1);
    expect(summary.duplicateConfirmed).toBe(1);
    expect(summary.cancelledNonDuplicate).toBe(2);
    // Loại trừ trùng, báo khống và người báo tự hủy → 1/1 = 100%
    expect(summary.completionRatePct).toBe(100);
    expect(summary.primaryDispatches).toBe(1);
    expect(summary.reinforcementDispatches).toBe(1);
    expect(summary.autoDispatchedCount).toBe(1);
    expect(summary.aiOverriddenCount).toBe(1);
    expect(summary.outOfServiceAreaCount).toBe(1);
    expect(summary.escalatedIncidentCount).toBe(1);

    const u1 = summary.byUnit?.find((u) => u.rescueUnitId === 'u1');
    const u2 = summary.byUnit?.find((u) => u.rescueUnitId === 'u2');
    expect(u1?.primaryHandled).toBe(1);
    expect(u1?.reinforcementHandled).toBe(0);
    expect(u2?.primaryHandled).toBe(0);
    expect(u2?.reinforcementHandled).toBe(1);
  });
});
