import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompletionPage } from '@/pages/operator/CompletionPage';
import {
  completionMilestones,
  groupCompletion,
  hasPendingCompletion,
  isVideoUrl,
  progressOf,
} from '@/components/operator/completion/completionGroups';
import { incidentService } from '@/services/incidentService';
import { dispatchService } from '@/services/dispatchService';
import { makeDispatchStore, mockStore } from '../../setup/dispatchStore';
import { makeIncident } from '../../setup/fixtures';
import { renderWithRouter, t } from '../../setup/render';
import type { CompletionReportDto, DispatchAssignmentResponseDto } from '@/types/dispatch';
import type { IncidentResponseDto } from '@/types/incident';
import type { StationTeam } from '@/types/stationTeam';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({
  useTeamByVehicle: () => new Map(),
  useStationTeams: () => ({ staff: [], teams: [] }),
  useAssignmentTeam: () => () => null,
}));
vi.mock('@/services/incidentService', () => ({
  incidentService: { getCompletedIncidents: vi.fn(), getById: vi.fn(), getAuditTrail: vi.fn() },
}));
vi.mock('@/services/dispatchService', () => ({ dispatchService: { getAssignmentsByIncident: vi.fn() } }));

const report = (o: Partial<CompletionReportDto> = {}): CompletionReportDto => ({
  id: 'r1',
  stationTeamId: 't1',
  stationTeamName: 'Tổ Alpha',
  actionsSummary: 'Dập tắt đám cháy',
  victimsAssistedCount: 2,
  equipmentUsed: ['Bình CO2'],
  evidenceMediaUrls: ['https://cdn.test/a.jpg'],
  signatureUrl: 'https://cdn.test/sign.png',
  signerName: 'Nguyễn Tổ Trưởng',
  signedAt: '2026-12-01T03:40:00Z',
  submittedAt: '2026-12-01T03:41:00Z',
  ...o,
});

const assignment = (o: Partial<DispatchAssignmentResponseDto> = {}): DispatchAssignmentResponseDto => ({
  id: 'a1',
  incidentId: 'i1',
  incidentTitle: 'Cháy xưởng',
  incidentAddress: 'Q9',
  incidentLat: 0,
  incidentLng: 0,
  incidentSeverity: 'Level2',
  rescueUnitId: 'v1',
  rescueUnit: { id: 'v1', plateNumber: '51A-111.11', unitType: 'FireTruck', status: 'OnScene', currentLat: 0, currentLng: 0, stationId: 'st-1', stationName: 'Trạm 1' },
  stationTeamId: 't1',
  stationTeamName: 'Tổ Alpha',
  dispatchedAt: '2026-12-01T03:00:00Z',
  arrivedAt: '2026-12-01T03:10:00Z',
  status: 'OnScene',
  ...o,
});

const doneDto = (o: Partial<IncidentResponseDto> = {}): IncidentResponseDto =>
  ({
    id: 'd1',
    title: 'Va chạm xe tải',
    description: '',
    latitude: 10.84,
    longitude: 106.8,
    locationAddress: 'Xa lộ Hà Nội',
    status: 'Completed',
    severity: 'Level1',
    createdAt: '2026-11-30T01:00:00Z',
    updatedAt: '2026-11-30T02:00:00Z',
    mediaItems: [],
    ...o,
  }) as IncidentResponseDto;

const LocationProbe = () => {
  const loc = useLocation();
  return <output data-testid="loc">{loc.search}</output>;
};

const PAGE = '/dashboard/command-center/completion';

beforeEach(() => {
  vi.clearAllMocks();
  mockStore.current = makeDispatchStore({
    incidents: [
      makeIncident({ id: 'i1', code: 'SC-261201-0001', title: 'Cháy xưởng', status: 'approved', createdAt: '2026-12-01T02:59:00Z' }),
      makeIncident({ id: 'i2', code: 'SC-261201-0002', title: 'Ngập đường', status: 'approved', createdAt: '2026-12-01T01:00:00Z' }),
    ],
    assignmentsByIncident: new Map([
      [
        'i1',
        [
          assignment(),
          assignment({ id: 'a2', rescueUnitId: 'v2', stationTeamId: 't2', stationTeamName: 'Tổ Bravo', status: 'Completed', completionReport: report({ id: 'r2', stationTeamId: 't2', stationTeamName: 'Tổ Bravo' }) }),
        ],
      ],
      ['i2', [assignment({ id: 'a3', incidentId: 'i2', status: 'EnRoute' })]],
    ]),
  });
  vi.mocked(dispatchService.getAssignmentsByIncident).mockImplementation(async (id) => ({
    success: true,
    message: '',
    data: mockStore.current.assignmentsByIncident.get(id) ?? [],
  }));
  vi.mocked(incidentService.getCompletedIncidents).mockResolvedValue({ items: [doneDto()], totalPages: 1, totalCount: 1 } as never);
  vi.mocked(incidentService.getAuditTrail).mockResolvedValue({ items: [], totalCount: 0 } as never);
});

describe('completionGroups – nhóm lượt điều phối theo tổ (§26.2)', () => {
  const team = { id: 't9', name: 'Tổ hiện tại' } as StationTeam;

  it('tổ chờ nghiệm thu trước (giao sớm trước), tổ đã nộp sau (ký gần nhất trước); bỏ lượt hủy / từ chối', () => {
    const groups = groupCompletion(
      [
        assignment({ id: 'p2', stationTeamId: 't3', stationTeamName: 'Tổ 3', dispatchedAt: '2026-12-01T03:05:00Z' }),
        assignment({ id: 'p1', dispatchedAt: '2026-12-01T03:00:00Z' }),
        assignment({ id: 's1', status: 'Completed', completionReport: report({ id: 'old', signedAt: '2026-12-01T03:20:00Z' }) }),
        assignment({ id: 's2', status: 'Completed', completionReport: report({ id: 'new', signedAt: '2026-12-01T03:50:00Z' }) }),
        assignment({ id: 'x', status: 'Rejected' }),
        assignment({ id: 'y', status: 'Cancelled' }),
      ],
      new Map(),
    );
    expect(groups.map((g) => g.key)).toEqual(['team:t1', 'team:t3', 'report:new', 'report:old']);
    expect(progressOf(groups)).toEqual({ done: 2, total: 4 });
  });

  it('xe chưa gán tổ → nhóm theo xe; lượt cũ không có tổ lấy tổ hiện tại của xe; tổ đã giải thể ghi rõ', () => {
    const groups = groupCompletion(
      [
        assignment({ id: 'a', rescueUnitId: 'v7', stationTeamId: null, stationTeamName: null }),
        assignment({ id: 'b', rescueUnitId: 'v8', stationTeamId: null, stationTeamName: null }),
        assignment({ id: 'c', stationTeamName: 'Tổ Cũ', stationTeamDeleted: true, status: 'Completed', completionReport: null }),
      ],
      new Map([['v8', team]]),
    );
    expect(groups[0]).toMatchObject({ key: 'unit:v7', teamName: null, state: 'pending' });
    expect(groups[1]).toMatchObject({ key: 'team:t9', teamName: 'Tổ hiện tại' });
    expect(groups[2]).toMatchObject({ key: 'done:c', state: 'submitted', report: null });
    expect(groups[2].teamName).toContain('Tổ Cũ');
  });

  it('hasPendingCompletion, completionMilestones, isVideoUrl', () => {
    expect(hasPendingCompletion([assignment({ status: 'Completed' })])).toBe(false);
    expect(hasPendingCompletion([assignment({ status: 'Dispatched' })])).toBe(true);
    expect(hasPendingCompletion(undefined)).toBe(false);
    expect(
      completionMilestones([
        assignment({ status: 'Completed', completedAt: '2026-12-01T03:40:00Z' }),
        assignment({ id: 'z', status: 'Completed', dispatchedAt: '2026-12-01T02:50:00Z', completedAt: '2026-12-01T03:45:00Z' }),
      ]),
    ).toEqual({
      dispatchedAt: '2026-12-01T02:50:00.000Z',
      arrivedAt: '2026-12-01T03:10:00.000Z',
      completedAt: '2026-12-01T03:45:00.000Z',
    });
    expect(completionMilestones([assignment()]).completedAt).toBeNull();
    expect(isVideoUrl('a.3gp#t=1')).toBe(true);
  });
});

describe('CompletionPage – Nghiệm thu theo tổ (Operator)', () => {
  it('tab Chờ nghiệm thu: ca còn tổ chưa nộp, chờ lâu nhất trước; số trên tab; chưa chọn → gợi ý', async () => {
    renderWithRouter(<CompletionPage />, PAGE);
    const tab = screen.getByRole('tab', { name: new RegExp(t('incidents.completion.tabs.pending')) });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveTextContent('2');
    const titles = screen.getAllByText(/Cháy xưởng|Ngập đường/).map((el) => el.textContent);
    expect(titles[0]).toBe('Ngập đường');
    expect(screen.getByText(t('incidents.completion.selectHint'))).toBeInTheDocument();
    expect(incidentService.getCompletedIncidents).not.toHaveBeenCalled();
  });

  it('chọn ca → ?incident=, tải lượt điều phối, tab theo tổ (chờ / đã nghiệm thu), đánh dấu đã xem', async () => {
    renderWithRouter(
      <>
        <CompletionPage />
        <LocationProbe />
      </>,
      PAGE,
    );
    await userEvent.click(screen.getByText('Cháy xưởng'));
    expect(screen.getByTestId('loc')).toHaveTextContent('incident=i1');
    await waitFor(() => expect(dispatchService.getAssignmentsByIncident).toHaveBeenCalledWith('i1'));
    expect(mockStore.current.markCompletionSeen).toHaveBeenCalledWith('i1');
    expect(await screen.findByText(t('incidents.completion.detail.progressDone', { done: 1, total: 2 }))).toBeInTheDocument();
    const teamTabs = screen.getAllByRole('tab').filter((el) => el.getAttribute('aria-controls') === 'completion-team-panel');
    const titles = teamTabs.map((el) => el.getAttribute('title'));
    expect(titles).toHaveLength(2);
    expect(titles).toEqual(
      expect.arrayContaining([
        `Tổ Alpha · ${t('incidents.completion.team.pendingBadge')}`,
        `Tổ Bravo · ${t('incidents.completion.team.submittedBadge')}`,
      ]),
    );
    const tabOf = (name: string) => teamTabs.find((el) => el.getAttribute('title')!.startsWith(name))!;
    await userEvent.click(tabOf('Tổ Alpha'));
    expect(screen.getByText(t('incidents.completion.team.pendingHint'))).toBeInTheDocument();
    await userEvent.click(tabOf('Tổ Bravo'));
    expect(screen.getByText('Dập tắt đám cháy')).toBeInTheDocument();
    // Esc đóng chi tiết
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('loc')).not.toHaveTextContent('incident=');
  });

  it('tìm kiếm theo mã / tên (bỏ dấu); không khớp → câu trống', async () => {
    renderWithRouter(<CompletionPage />, PAGE);
    await userEvent.type(screen.getByPlaceholderText(t('incidents.completion.searchPlaceholder')), 'ngap');
    await waitFor(() => expect(screen.queryByText('Cháy xưởng')).not.toBeInTheDocument());
    expect(screen.getByText('Ngập đường')).toBeInTheDocument();
    await userEvent.clear(screen.getByPlaceholderText(t('incidents.completion.searchPlaceholder')));
    await userEvent.type(screen.getByPlaceholderText(t('incidents.completion.searchPlaceholder')), 'zzz');
    expect(await screen.findByText(t('incidents.completion.emptySearch'))).toBeInTheDocument();
  });

  it('tab Đã hoàn tất: tải API theo khoảng 7 ngày, đổi khoảng → tải lại; lỗi → Thử lại', async () => {
    renderWithRouter(<CompletionPage />, `${PAGE}?tab=done`);
    expect(await screen.findByText('Va chạm xe tải')).toBeInTheDocument();
    const first = vi.mocked(incidentService.getCompletedIncidents).mock.calls[0][0];
    expect(first).toMatchObject({ pageIndex: 1, pageSize: 20, searchTerm: '' });
    expect(Date.now() - Date.parse(first.fromDate!)).toBeGreaterThan(6.9 * 86400_000);

    vi.mocked(incidentService.getCompletedIncidents).mockRejectedValueOnce(new Error('Mất kết nối'));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: t('incidents.completion.range.label') }), 'all');
    expect(await screen.findByText('Mất kết nối')).toBeInTheDocument();
    expect(vi.mocked(incidentService.getCompletedIncidents).mock.calls.slice(-1)[0][0].fromDate).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.completion.retry') }));
    expect(await screen.findByText('Va chạm xe tải')).toBeInTheDocument();
  });

  it('?incident= không có trong hai danh sách → tải riêng; không tìm thấy → báo + nút về danh sách', async () => {
    vi.mocked(incidentService.getById).mockResolvedValue({ success: false, message: '', data: null } as never);
    vi.mocked(dispatchService.getAssignmentsByIncident).mockResolvedValue({ success: true, message: '', data: [] });
    renderWithRouter(
      <>
        <CompletionPage />
        <LocationProbe />
      </>,
      `${PAGE}?incident=zz`,
    );
    expect(await screen.findByText(t('incidents.completion.notFound'))).toBeInTheDocument();
    expect(incidentService.getById).toHaveBeenCalledWith('zz');
    await userEvent.click(screen.getByRole('button', { name: t('incidents.completion.back') }));
    expect(screen.getByTestId('loc')).toHaveTextContent('');
  });

  it('ca hoàn tất tải riêng theo link: hiện chi tiết; lượt điều phối tải lỗi → nút Tải lại', async () => {
    vi.mocked(incidentService.getById).mockResolvedValue({ success: true, message: '', data: doneDto({ id: 'd9', title: 'Cháy nhà kho' }) } as never);
    vi.mocked(dispatchService.getAssignmentsByIncident)
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValue({ success: true, message: '', data: [assignment({ incidentId: 'd9', status: 'Completed', completionReport: report() })] });
    renderWithRouter(<CompletionPage />, `${PAGE}?incident=d9`);
    expect(await screen.findByText('Cháy nhà kho')).toBeInTheDocument();
    const reload = await screen.findByRole('button', { name: t('incidents.completion.detail.reload') });
    await userEvent.click(reload);
    // Một tổ → không có dòng tổng / tab, hiện thẳng biên bản của tổ
    expect(await screen.findByText('Dập tắt đám cháy')).toBeInTheDocument();
    expect(screen.getAllByText(t('incidents.completion.detail.statusCompleted')).length).toBeGreaterThan(1);
  });

  it('Operator chưa gán trạm → màn hướng dẫn', () => {
    mockStore.current = makeDispatchStore({ stationNotAssigned: 'Tài khoản chưa được gán trạm' });
    renderWithRouter(<CompletionPage />, PAGE);
    expect(screen.getByText('Tài khoản chưa được gán trạm')).toBeInTheDocument();
  });
});

describe('CompletionList – chuyển tab', () => {
  it('đang xem ca chờ nghiệm thu mà chuyển sang "Đã hoàn tất" → bỏ chọn ca', async () => {
    renderWithRouter(
      <>
        <CompletionPage />
        <LocationProbe />
      </>,
      `${PAGE}?incident=i1`,
    );
    await screen.findByText(t('incidents.completion.detail.progressDone', { done: 1, total: 2 }));
    await userEvent.click(screen.getByRole('tab', { name: new RegExp(t('incidents.completion.tabs.done')) }));
    const loc = screen.getByTestId('loc');
    expect(loc).toHaveTextContent('tab=done');
    expect(loc).not.toHaveTextContent('incident=');
    expect(within(document.body).getByText('Va chạm xe tải')).toBeInTheDocument();
  });
});
