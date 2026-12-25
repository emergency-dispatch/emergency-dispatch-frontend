import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompletionReportsPage from '@/pages/admin/CompletionReportsPage';
import { completionReportAdminService } from '@/services/admin/completionReportAdminService';
import { stationAdminService } from '@/services/admin/stationAdminService';
import { typeCatalogService } from '@/services/typeCatalogService';
import { isVideoUrl, reportTeamLabel, reportTiming } from '@/components/admin/completion/completionMeta';
import { page, renderWithRouter, t } from '../../setup/render';
import type { CompletionReportHistoryItemDto } from '@/types/report';

vi.mock('@/services/admin/completionReportAdminService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/admin/completionReportAdminService')>();
  return { ...actual, completionReportAdminService: { list: vi.fn(), listTeams: vi.fn() } };
});
vi.mock('@/services/admin/stationAdminService', () => ({ stationAdminService: { list: vi.fn() } }));
vi.mock('@/services/typeCatalogService', () => ({ typeCatalogService: { listUnitTypes: vi.fn() } }));

const svc = vi.mocked(completionReportAdminService);

const report = (o: Partial<CompletionReportHistoryItemDto> = {}): CompletionReportHistoryItemDto => ({
  id: 'r1',
  stationTeamId: 'tm1',
  stationTeamName: 'Tổ 1',
  stationTeamDeleted: false,
  actionsSummary: 'Dập tắt đám cháy, sơ cứu 2 người',
  victimsAssistedCount: 2,
  equipmentUsed: ['Bình CO2', 'Cáng'],
  evidenceMediaUrls: ['https://cdn.test/a.jpg', 'https://cdn.test/b.mp4'],
  handoverEntity: 'Bệnh viện Thủ Đức',
  handoverContactName: 'BS Lan',
  handoverContactPhone: '0901234567',
  handoverNotes: null,
  signatureUrl: 'https://cdn.test/sign.png',
  signerName: 'Nguyễn Tổ Trưởng',
  signedAt: '2026-11-30T03:40:00Z',
  submittedByUserId: 'u1',
  submittedAt: '2026-11-30T03:45:00Z',
  incidentId: 'i1',
  incidentCode: 'SC-261130-0001',
  incidentTitle: 'Cháy kho hàng',
  incidentAddress: 'Lê Văn Việt, TP Thủ Đức',
  incidentStatus: 'Completed',
  incidentSeverity: 'Level2',
  incidentClosedAt: '2026-11-30T03:50:00Z',
  stationId: 's1',
  stationName: 'Trạm Thủ Đức',
  submittedByName: 'Trần Nhân Viên',
  units: [
    {
      assignmentId: 'a1',
      rescueUnitId: 'u1',
      plateNumber: '51A-111.11',
      unitType: 'FireTruck',
      dispatchedAt: '2026-11-30T03:00:00Z',
      arrivedAt: '2026-11-30T03:10:00Z',
      completedAt: '2026-11-30T03:40:00Z',
    },
  ],
  ...o,
});

const LocationProbe = () => {
  const loc = useLocation();
  return <output data-testid="location">{`${loc.pathname}${loc.search}`}</output>;
};

beforeEach(() => {
  vi.clearAllMocks();
  svc.list.mockResolvedValue(
    page([
      report(),
      report({ id: 'r2', stationTeamName: 'Tổ 2', stationTeamDeleted: true, signerName: 'Lê Ký', submittedByName: 'Lê Ký' }),
      report({ id: 'r3', incidentId: 'i2', incidentCode: 'SC-261130-0002', incidentTitle: 'Va chạm xe máy', handoverEntity: null }),
    ]) as never,
  );
  svc.listTeams.mockResolvedValue([{ id: 'tm1', name: 'Tổ 1' }]);
  vi.mocked(stationAdminService.list).mockResolvedValue(page([{ id: 's1', name: 'Trạm Thủ Đức' }]) as never);
  vi.mocked(typeCatalogService.listUnitTypes).mockResolvedValue([]);
});

describe('completionMeta', () => {
  it('reportTeamLabel: tổ đã giải thể / xe chưa gán tổ', () => {
    expect(reportTeamLabel({ stationTeamName: 'Tổ 1', stationTeamDeleted: false })).toBe('Tổ 1');
    expect(reportTeamLabel({ stationTeamName: 'Tổ 1', stationTeamDeleted: true })).toBe(
      t('admin.monitoring.completion.teamDisbanded', { name: 'Tổ 1' }),
    );
    expect(reportTeamLabel({ stationTeamName: null })).toBe(t('admin.monitoring.completion.noTeam'));
  });

  it('reportTiming: tới nơi = tới sớm nhất − điều sớm nhất; ở hiện trường tới lúc hoàn tất (thiếu thì lúc nộp)', () => {
    expect(reportTiming(report())).toEqual({ travelMinutes: 10, onSceneMinutes: 30 });
    const noComplete = report({
      units: [{ ...report().units[0], completedAt: null }],
      submittedAt: '2026-11-30T03:55:00Z',
    });
    expect(reportTiming(noComplete).onSceneMinutes).toBe(45);
    expect(reportTiming(report({ units: [{ ...report().units[0], arrivedAt: null }] }))).toEqual({
      travelMinutes: null,
      onSceneMinutes: null,
    });
    expect(isVideoUrl('https://x/y.MP4?v=1')).toBe(true);
    expect(isVideoUrl('https://x/y.jpg')).toBe(false);
  });
});

describe('CompletionReportsPage – báo cáo nghiệm thu (Admin, §36)', () => {
  it('mỗi dòng một biên bản: tổ (đã giải thể), xe, kết quả, thời gian, người ký; tổng số báo cáo', async () => {
    renderWithRouter(<CompletionReportsPage />);
    await screen.findAllByText('Cháy kho hàng');
    expect(svc.list).toHaveBeenCalledWith(
      { fromDate: undefined, toDate: undefined, stationId: undefined, teamId: undefined, incidentId: undefined, search: undefined },
      { pageIndex: 1, pageSize: 20 },
    );
    expect(screen.getByText(t('admin.monitoring.completion.total', { count: 3 }))).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.completion.teamDisbanded', { name: 'Tổ 2' }))).toBeInTheDocument();
    const first = screen.getAllByText('Cháy kho hàng')[0].closest('tr')!;
    expect(within(first).getByText(t('admin.monitoring.completion.table.handover', { to: 'Bệnh viện Thủ Đức' }), { exact: false })).toBeInTheDocument();
    expect(within(first).getByText(t('admin.monitoring.completion.table.victims', { count: 2 }), { exact: false })).toBeInTheDocument();
    expect(within(first).getByText('Trần Nhân Viên')).toBeInTheDocument();
    // Ảnh hiện trường thu nhỏ hiển thị trực tiếp trên dòng biên bản
    expect(first.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/a.jpg');
    // Hai biên bản cùng sự cố → nhãn "2 tổ"
    expect(within(first).getByRole('button', { name: t('admin.monitoring.completion.table.teams', { count: 2 }) })).toBeInTheDocument();
  });

  it('bấm "2 tổ" → lọc theo sự cố (chip mã SC, bỏ lọc được)', async () => {
    renderWithRouter(<CompletionReportsPage />);
    await screen.findAllByText('Cháy kho hàng');
    await userEvent.click(screen.getAllByRole('button', { name: t('admin.monitoring.completion.table.teams', { count: 2 }) })[0]);
    await waitFor(() => expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ incidentId: 'i1' }), expect.anything()));
    expect(screen.getByText(t('admin.monitoring.completion.incidentFilter', { code: 'SC-261130-0001' }))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('admin.monitoring.completion.clearIncident') }));
    await waitFor(() => expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ incidentId: undefined }), expect.anything()));
  });

  it('?incident=&code= từ drawer Báo cáo sự cố; ô Tổ chỉ mở khi đã chọn trạm; xóa bộ lọc', async () => {
    renderWithRouter(<CompletionReportsPage />, '/admin/completion-reports?incident=i9&code=SC-261130-0009');
    await screen.findByText(t('admin.monitoring.completion.incidentFilter', { code: 'SC-261130-0009' }));
    expect(svc.list).toHaveBeenCalledWith(expect.objectContaining({ incidentId: 'i9' }), expect.anything());

    const [station, team] = screen.getAllByRole('combobox');
    expect(team).toBeDisabled();
    await screen.findByRole('option', { name: 'Trạm Thủ Đức' });
    await userEvent.selectOptions(station, 's1');
    await waitFor(() => expect(team).toBeEnabled());
    expect(svc.listTeams).toHaveBeenCalledWith('s1');
    await screen.findByRole('option', { name: 'Tổ 1' });
    await userEvent.selectOptions(team, 'tm1');
    await waitFor(() =>
      expect(svc.list).toHaveBeenLastCalledWith(expect.objectContaining({ stationId: 's1', teamId: 'tm1' }), expect.anything()),
    );
    await userEvent.click(screen.getByRole('button', { name: t('admin.common.clearFilters') }));
    await waitFor(() =>
      expect(svc.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ stationId: undefined, teamId: undefined, incidentId: undefined }),
        expect.anything(),
      ),
    );
  });

  it('lỗi tải → Notice; danh sách trống', async () => {
    svc.list.mockRejectedValueOnce(new Error('Lỗi máy chủ'));
    renderWithRouter(<CompletionReportsPage />);
    expect(await screen.findByText('Lỗi máy chủ')).toBeInTheDocument();
    expect(screen.getByText(t('admin.monitoring.completion.table.empty'))).toBeInTheDocument();
  });

  it('drawer chi tiết: xe + mốc giờ, ảnh / video, bàn giao, chữ ký; mở sự cố / nhật ký; Esc đóng', async () => {
    renderWithRouter(
      <>
        <CompletionReportsPage />
        <LocationProbe />
      </>,
    );
    await screen.findAllByText('Cháy kho hàng');
    await userEvent.click(screen.getAllByText('Cháy kho hàng')[0].closest('tr')!);
    const drawer = screen.getByRole('dialog', { name: t('admin.monitoring.completion.drawer.title') });
    expect(within(drawer).getByText('51A-111.11')).toBeInTheDocument();
    expect(within(drawer).getByText('Bình CO2')).toBeInTheDocument();
    expect(drawer.querySelector('video')).toHaveAttribute('src', 'https://cdn.test/b.mp4');
    expect(within(drawer).getByText('BS Lan · 0901234567')).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.completion.drawer.readOnly'))).toBeInTheDocument();
    // Ảnh chữ ký lỗi → khung "đã xác nhận" thay thế
    fireEvent.error(within(drawer).getByAltText(t('admin.monitoring.completion.drawer.signature')));
    expect(within(drawer).queryByAltText(t('admin.monitoring.completion.drawer.signature'))).not.toBeInTheDocument();

    await userEvent.click(within(drawer).getByRole('button', { name: t('admin.monitoring.completion.drawer.viewAudit') }));
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/audit-trail?incident=SC-261130-0001');
    await userEvent.click(within(drawer).getByRole('button', { name: t('admin.monitoring.completion.drawer.viewIncident') }));
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/reports?search=SC-261130-0001');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('biên bản không có ảnh / chữ ký / thiết bị → chữ thay thế; chọn dòng bằng phím Enter', async () => {
    svc.list.mockResolvedValue(
      page([
        report({
          evidenceMediaUrls: [],
          signatureUrl: null,
          signerName: null,
          equipmentUsed: [],
          handoverEntity: null,
          handoverContactName: null,
          handoverContactPhone: null,
          stationTeamName: null,
        }),
      ]) as never,
    );
    renderWithRouter(<CompletionReportsPage />);
    const cell = await screen.findByText('Cháy kho hàng');
    (cell.closest('tr') as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(t('admin.monitoring.completion.drawer.noEvidence'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.completion.drawer.noSignature'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.completion.drawer.noEquipment'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('admin.monitoring.completion.noTeam'))).toBeInTheDocument();
    expect(
      within(drawer).getByText(
        t('admin.monitoring.completion.drawer.signedBy', { name: t('admin.monitoring.completion.drawer.unknownSigner') }),
        { exact: false },
      ),
    ).toBeInTheDocument();
  });
});

describe('completionReportAdminService', () => {
  it('khoảng ngày ngược → lỗi trước khi gọi API', async () => {
    const actual = await vi.importActual<typeof import('@/services/admin/completionReportAdminService')>(
      '@/services/admin/completionReportAdminService',
    );
    await expect(actual.completionReportAdminService.list({ fromDate: '2026-12-02', toDate: '2026-12-01' })).rejects.toThrow(
      t('admin.common.invalidDateRange'),
    );
  });
});
