import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OverviewPage from '@/pages/admin/OverviewPage';
import { LONG_MAINTENANCE_DAYS, overviewAdminService, type AdminOverview } from '@/services/admin/overviewAdminService';
import { OPEN_INCIDENT_STATUSES, openIncidentAdminService } from '@/services/admin/openIncidentAdminService';
import { renderWithRouter, t } from '../../setup/render';

vi.mock('@/services/admin/overviewAdminService', async (orig) => ({
  ...(await orig<typeof import('@/services/admin/overviewAdminService')>()),
  overviewAdminService: { getOverview: vi.fn() },
}));
vi.mock('@/services/admin/openIncidentAdminService', async (orig) => ({
  ...(await orig<typeof import('@/services/admin/openIncidentAdminService')>()),
  openIncidentAdminService: { list: vi.fn(), cancel: vi.fn() },
}));

const svc = vi.mocked(overviewAdminService);

const overview = (o: Partial<AdminOverview['actionItems']> = {}): AdminOverview => ({
  generatedAt: new Date().toISOString(),
  vehicleCounts: { Available: 11, on_mission: 4, CoolDown: 2, Maintenance: 3, OutOfService: 1 },
  activeStationCount: 6,
  accountCounts: { Operator: 7, RescueStaff: 42 } as AdminOverview['accountCounts'],
  citizenCount: 1234,
  equipment: { total: 58, maintenance: 2 },
  incidents: { active: 9, pending: 3, verified: 1, dispatched: 4, escalated: 1 },
  recentIncidents: [
    { id: 'i1', title: 'Cháy xưởng E2', severity: 'Level3', status: 'Dispatched', locationAddress: 'Lô E2a', createdAt: new Date().toISOString() },
  ],
  actionItems: { stationsWithoutAvailableVehicle: [], longMaintenanceVehicles: [], outOfServiceVehicles: [], ...o },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(openIncidentAdminService.list).mockResolvedValue([]);
});

describe('OverviewPage', () => {
  it('thẻ số liệu có link lọc sẵn', async () => {
    svc.getOverview.mockResolvedValue(overview());
    renderWithRouter(<OverviewPage />);
    expect(await screen.findByText('1234')).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.overview.onMission')).closest('a')).toHaveAttribute('href', '/admin/vehicles?status=on_mission');
    expect(screen.getByText('42').closest('a')).toHaveAttribute('href', '/admin/accounts?role=RescueStaff');
    expect(screen.getByText(t('admin.monitoring.overview.activeStations')).closest('a')).toHaveAttribute('href', '/admin/stations');
    expect(screen.getByText('1234').closest('a')).toHaveAttribute('href', '/admin/citizens');
    // §25: thiết bị mọi trạm + số đang bảo trì.
    const equipment = screen.getByText(t('admin.monitoring.overview.equipment')).closest('a')!;
    expect(equipment).toHaveAttribute('href', '/admin/equipment');
    expect(equipment).toHaveTextContent('58');
    expect(equipment).toHaveTextContent(t('admin.monitoring.overview.equipmentMaintenance', { count: 2 }));
    // Sự cố gần đây → xem diễn biến trong Nhật ký.
    expect(screen.getByText('Cháy xưởng E2').closest('a')).toHaveAttribute('href', '/admin/audit-trail?incident=i1');
    expect(screen.getByText(t('admin.monitoring.overview.nothingToDo'))).toBeInTheDocument();
  });

  it('sự cố đang mở theo nhóm; bấm ô → danh sách sự cố đúng trạng thái', async () => {
    svc.getOverview.mockResolvedValue(overview());
    renderWithRouter(<OverviewPage />);
    const total = (await screen.findByText(t('admin.monitoring.overview.openTotal'))).closest('button')!;
    expect(total).toHaveTextContent('9');
    const escalated = screen.getByText(t('admin.monitoring.overview.incidentEscalated')).closest('button')!;
    expect(escalated).toHaveTextContent('1');
    await userEvent.click(escalated);
    await waitFor(() => expect(openIncidentAdminService.list).toHaveBeenCalledWith(['Escalated']));
    await userEvent.click(screen.getByText(t('admin.monitoring.overview.incidentPending')).closest('button')!);
    await waitFor(() => expect(openIncidentAdminService.list).toHaveBeenLastCalledWith(['Pending', 'AiProcessing', 'AiProcessed']));
    await userEvent.click(total);
    await waitFor(() => expect(openIncidentAdminService.list).toHaveBeenLastCalledWith(OPEN_INCIDENT_STATUSES));
  });

  it('không tải được thiết bị → "—" (không chặn cả trang)', async () => {
    svc.getOverview.mockResolvedValue({ ...overview(), equipment: null, recentIncidents: [] });
    renderWithRouter(<OverviewPage />);
    const equipment = (await screen.findByText(t('admin.monitoring.overview.equipment'))).closest('a')!;
    expect(equipment).toHaveTextContent('—');
    expect(screen.getByText(t('admin.monitoring.overview.noRecentIncidents'))).toBeInTheDocument();
  });

  it('việc cần xử lý', async () => {
    svc.getOverview.mockResolvedValue(
      overview({
        stationsWithoutAvailableVehicle: [
          { id: 's1', name: 'Trạm A', vehicleCount: 0 },
          { id: 's2', name: 'Trạm B', vehicleCount: 3 },
        ],
        longMaintenanceVehicles: [{ id: 'v1', plate: '51A-1', stationName: 'Trạm A', maintenanceSince: '2026-09-01T00:00:00Z', days: 5 }],
        outOfServiceVehicles: [
          { id: 'v2', plate: '51A-2', stationName: 'Trạm Cũ' },
          { id: 'v3', plate: '51A 3', stationName: '' },
        ],
      }),
    );
    renderWithRouter(<OverviewPage />);
    expect(await screen.findByText(t('admin.monitoring.overview.noAvailableVehicle'))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.overview.stationNoVehicles'))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.overview.stationNoneAvailable', { count: 3 }))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.overview.longMaintenance', { days: LONG_MAINTENANCE_DAYS }))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.overview.previousStation', { station: 'Trạm Cũ' }))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.overview.previousStationDeleted'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('admin.monitoring.overview.open', { name: '51A 3' }) })).toHaveAttribute(
      'href',
      '/admin/vehicles?search=51A%203',
    );
    expect(screen.queryByText(t('admin.monitoring.overview.nothingToDo'))).not.toBeInTheDocument();
  });

  it('lỗi tải và làm mới', async () => {
    svc.getOverview.mockRejectedValueOnce(new Error('Không tải được')).mockResolvedValueOnce(overview());
    renderWithRouter(<OverviewPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được');
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.refresh') }));
    await waitFor(() => expect(screen.getByText('1234')).toBeInTheDocument());
    expect(svc.getOverview).toHaveBeenCalledTimes(2);
  });
});
