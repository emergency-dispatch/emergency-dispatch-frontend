import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DispatchIncidentList } from '@/components/operator/livemap/DispatchIncidentList';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { useTeamByVehicle } from '@/hooks/useStationTeams';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { makeIncident } from '../../../setup/fixtures';
import { t } from '../../../setup/render';
import type { FieldRequestDto } from '@/types/fieldRequest';
import type { Vehicle } from '@/types/vehicle';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/hooks/useStationTeams', () => ({ useTeamByVehicle: vi.fn() }));

const v = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v', plate: 'X', type: 'fire_truck', unitType: 'FireTruck', status: 'en_route', stationId: 'st-1', stationName: 'Trạm 1', incidentId: 'i1', assignmentId: 'as', etaMinutes: 4, lat: 0, lng: 0, ...o }) as Vehicle;

const props = () => ({
  selectedIncidentId: null as string | null,
  onSelectIncident: vi.fn(),
  panelError: null as string | null,
  onClearError: vi.fn(),
  onServeFieldRequest: vi.fn(),
  highlightFieldRequestId: null as string | null,
  onOpenLinked: vi.fn(),
});

function LocationProbe() {
  return <div data-testid="loc">{useLocation().pathname}</div>;
}

const tree = (p: ComponentProps<typeof DispatchIncidentList>, userId = 'op1') => (
    <AuthContext.Provider value={{ user: { id: userId, stationId: 'st-1' } } as unknown as AuthContextType}>
      <MemoryRouter initialEntries={['/dashboard/command-center/live-map']}>
        <DispatchIncidentList {...p} />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
);
const renderList = (p: ComponentProps<typeof DispatchIncidentList>, userId = 'op1') => render(tree(p, userId));

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
/** Thẻ ca = khối chứa tiêu đề (gồm cả dòng lý do + nút hành động). */
const card = (title: string) => screen.getByText(title).closest('.border-l-\\[3px\\]') as HTMLElement;
const section = (group: 'attention' | 'active' | 'completed') => screen.getByRole('region', { name: t(`liveMap.cases.groups.${group}`) });
/** Nút thu gọn / mở = tiêu đề nhóm (nút duy nhất có aria-expanded trong nhóm). */
const header = (group: 'attention' | 'active' | 'completed') =>
  within(section(group)).getAllByRole('button').find((b) => b.hasAttribute('aria-expanded')) as HTMLElement;
const newAttentionDot = () => screen.queryByRole('status', { name: t('liveMap.cases.newAttention') });

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(useTeamByVehicle).mockReturnValue(new Map());
  mockStore.current = makeDispatchStore({
    vehicles: [v({ id: 'v1', plate: '51A-1', etaMinutes: 6 }), v({ id: 'v2', plate: '51A-2', status: 'on_scene', etaMinutes: null })],
    incidents: [
      makeIncident({ id: 'i1', title: 'Cháy xưởng', status: 'approved', severity: 3, assignedVehicleIds: ['v1', 'v2'], isOutOfServiceArea: true }),
      makeIncident({ id: 'i2', title: 'Va chạm nhẹ', status: 'approved', severity: 1, category: 'accident' }),
      makeIncident({ id: 'i3', title: 'Đã xong', status: 'completed', assignedVehicleIds: ['v3'], reportedVehicleIds: ['v3'], completedAt: minutesAgo(2) }),
      makeIncident({ id: 'i4', title: 'Chờ duyệt', status: 'pending' }),
      makeIncident({ id: 'i5', title: 'Xong lâu rồi', status: 'completed', reportedVehicleIds: ['v9'], completedAt: minutesAgo(30) }),
    ],
  });
});

describe('DispatchIncidentList – Theo dõi ca', () => {
  it('chỉ ca đã duyệt / vừa hoàn tất, chia 3 nhóm; ca hoàn tất quá 10 phút tự ẩn', () => {
    renderList(props());
    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(regions).toEqual([t('liveMap.cases.groups.attention'), t('liveMap.cases.groups.active'), t('liveMap.cases.groups.completed')]);
    expect(within(section('attention')).getByText('Va chạm nhẹ')).toBeInTheDocument();
    expect(within(section('active')).getByText('Cháy xưởng')).toBeInTheDocument();
    expect(within(section('completed')).getByText('Đã xong')).toBeInTheDocument();
    expect(screen.queryByText('Chờ duyệt')).not.toBeInTheDocument();
    expect(screen.queryByText('Xong lâu rồi')).not.toBeInTheDocument();
  });

  it('ca hoàn tất lâu nhưng đang được chọn → vẫn hiện', () => {
    renderList({ ...props(), selectedIncidentId: 'i5' });
    expect(screen.getByText('Xong lâu rồi')).toBeInTheDocument();
  });

  it('ca đang diễn ra: xe đi đầu (ETA nhỏ nhất) + số tổ / giới hạn; chip ngoài khu vực, mã SC', () => {
    renderList(props());
    const c = card('Cháy xưởng');
    expect(c).toHaveTextContent(t('enums.vehicleStatus.en_route'));
    expect(c).toHaveTextContent(t('liveMap.incidentList.eta', { count: 6 }));
    // Cấp 3 chưa có kế hoạch → tối đa 5 tổ (BR-14).
    expect(c).toHaveTextContent(t('liveMap.cases.vehicleCount', { active: 2, max: 5 }));
    expect(c).toHaveTextContent(t('liveMap.incidentList.outOfArea'));
    expect(c).toHaveTextContent('SC-261201-0001');
    expect(card('Đã xong')).toHaveTextContent(t('liveMap.incidentList.closed', { count: 1 }));
  });

  it('đã duyệt chưa có tổ → "Giao tổ" mở ca; bấm thẻ cũng mở ca', async () => {
    const p = props();
    renderList(p);
    const c = card('Va chạm nhẹ');
    expect(c).toHaveTextContent(t('liveMap.cases.reason.noVehicle'));
    await userEvent.click(within(c).getByRole('button', { name: t('liveMap.cases.cta.dispatch') }));
    expect(p.onSelectIncident).toHaveBeenCalledWith('i2');
    await userEvent.click(screen.getByText('Cháy xưởng'));
    expect(p.onSelectIncident).toHaveBeenLastCalledWith('i1');
  });

  it('đội từ chối / không phản hồi → lý do + "Giao lại"', () => {
    mockStore.current = makeDispatchStore({
      incidents: [
        makeIncident({ id: 'r1', title: 'Bị từ chối', status: 'approved', assignedVehicleIds: ['v1'], responseNotices: [{ id: 'n1', vehicleId: 'v1', plate: '51A-1', kind: 'rejected', reason: '', at: '' }] }),
        makeIncident({ id: 'r2', title: 'Không nhận lệnh', status: 'approved', assignedVehicleIds: ['v2'], responseNotices: [{ id: 'n2', vehicleId: 'v2', plate: '51A-2', kind: 'timeout', reason: '', at: '' }] }),
      ] as never,
    });
    renderList(props());
    expect(card('Bị từ chối')).toHaveTextContent(t('liveMap.cases.reason.rejected', { plate: '51A-1' }));
    expect(card('Không nhận lệnh')).toHaveTextContent(t('liveMap.cases.reason.timeout', { plate: '51A-2' }));
    expect(within(card('Bị từ chối')).getByRole('button', { name: t('liveMap.cases.cta.reassign') })).toBeInTheDocument();
  });

  it('leo thang cấp 2 → lý do leo thang; ca leo thang xếp trước trong nhóm', () => {
    mockStore.current = makeDispatchStore({
      vehicles: [v({ id: 'v1' }), v({ id: 'v2' })],
      incidents: [
        makeIncident({ id: 'a', title: 'Cấp 3 thường', status: 'approved', severity: 3, assignedVehicleIds: ['v1'] }),
        makeIncident({ id: 'b', title: 'Cấp 1 leo thang', status: 'approved', severity: 1, assignedVehicleIds: ['v2'] }),
      ],
      escalatedIncidentIds: new Set(['a', 'b']),
      escalationTiers: new Map([['b', 2]]),
    });
    renderList(props());
    expect(card('Cấp 1 leo thang')).toHaveTextContent(t('liveMap.incidentList.escalatedTier2'));
    expect(card('Cấp 3 thường')).toHaveTextContent(t('liveMap.incidentList.escalated'));
    // Cùng leo thang → cấp cao trước.
    const titles = within(section('attention')).getAllByText(/Cấp 3 thường|Cấp 1 leo thang/).map((e) => e.textContent);
    expect(titles).toEqual(['Cấp 3 thường', 'Cấp 1 leo thang']);
  });

  it('BR-07: còn báo cáo trùng chưa xác nhận → "Xem trùng" mở hộp báo cáo trùng', async () => {
    mockStore.current = makeDispatchStore({
      vehicles: [v({ id: 'v1' })],
      incidents: [makeIncident({ id: 'l1', title: 'Có SOS trùng', status: 'approved', assignedVehicleIds: ['v1'], linkedReportCount: 2 })],
    });
    const p = props();
    renderList(p);
    const c = card('Có SOS trùng');
    expect(c).toHaveTextContent(t('liveMap.cases.reason.linkedPending', { count: 2 }));
    await userEvent.click(within(c).getByRole('button', { name: t('liveMap.cases.cta.reviewLinked') }));
    expect(p.onOpenLinked).toHaveBeenCalledWith('l1');
  });

  it('§21.2: đội xin chi viện → "Đáp ứng" mở chế độ đáp ứng yêu cầu', async () => {
    const backup = { id: 'fr1', incidentId: 'f1', type: 'Backup', status: 'Open', quantity: 1, createdAt: minutesAgo(1) } as FieldRequestDto;
    mockStore.current = makeDispatchStore({
      vehicles: [v({ id: 'v1' })],
      incidents: [makeIncident({ id: 'f1', title: 'Cần chi viện', status: 'approved', assignedVehicleIds: ['v1'] })],
      fieldRequests: [backup],
    });
    const p = props();
    renderList(p);
    const c = card('Cần chi viện');
    expect(c).toHaveTextContent(t('liveMap.cases.reason.fieldRequest', { count: 1 }));
    await userEvent.click(within(c).getByRole('button', { name: t('liveMap.cases.cta.serve') }));
    expect(p.onServeFieldRequest).toHaveBeenCalledWith(backup);
  });

  it('chưa đủ tổ theo kế hoạch (§32) → "Còn thiếu …"; trạm hết tổ loại đó → nút trung tính', () => {
    mockStore.current = makeDispatchStore({
      vehicles: [v({ id: 'v1', unitType: 'FireTruck' })],
      incidents: [makeIncident({ id: 'p1', title: 'Thiếu tổ', status: 'approved', severity: 2, assignedVehicleIds: ['v1'] })],
      vehicleLimitFor: () => ({
        max: 2,
        planLevel: 'Level2',
        planUnits: [
          { unitTypeCode: 'FireTruck', unitTypeName: 'Xe chữa cháy', quantity: 1, priority: 1 },
          { unitTypeCode: 'Ambulance', unitTypeName: 'Xe cứu thương', quantity: 1, priority: 2 },
        ],
      }) as never,
      assignmentsByIncident: new Map([['p1', [{ rescueUnitId: 'v1', status: 'EnRoute', rescueUnit: { unitType: 'FireTruck' } } as never]]]),
    });
    renderList(props());
    const units = t('liveMap.plan.teams', { count: 1, type: t('enums.unitType.Ambulance') });
    const c = card('Thiếu tổ');
    expect(c).toHaveTextContent(t('liveMap.cases.reason.planShortNoTeam', { units }));
    expect(within(c).getByRole('button', { name: t('liveMap.cases.cta.open') })).not.toHaveClass('bg-red-600');
  });

  it('"Xem ở Nghiệm thu" → trang Nghiệm thu', async () => {
    renderList(props());
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.cases.viewCompletion') }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/dashboard/command-center/completion');
  });

  it('lỗi panel (đóng được) + lỗi tải danh sách', async () => {
    mockStore.current = makeDispatchStore({ incidentsError: 'Mất kết nối máy chủ' });
    const p = props();
    renderList({ ...p, panelError: 'Không giao được tổ' });
    expect(screen.getByText('Không giao được tổ')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.incidentList.dismissError') }));
    expect(p.onClearError).toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Mất kết nối máy chủ');
    expect(screen.queryByText(t('liveMap.incidentList.empty'))).not.toBeInTheDocument();
  });

  it('bấm tiêu đề nhóm → thu gọn (ẩn thẻ, giữ số ca), bấm lại mở; nhớ trong phiên theo tài khoản', async () => {
    const first = renderList(props());
    await userEvent.click(header('active'));
    expect(header('active')).toHaveAttribute('aria-expanded', 'false');
    expect(header('active')).toHaveTextContent(`${t('liveMap.cases.groups.active')}1`);
    expect(screen.queryByText('Cháy xưởng')).not.toBeInTheDocument();
    // Nhóm khác không bị ảnh hưởng.
    expect(screen.getByText('Va chạm nhẹ')).toBeInTheDocument();
    first.unmount();

    // Tải lại (cùng tài khoản) → vẫn thu gọn; tài khoản khác trên cùng tab → mở đủ.
    const again = renderList(props());
    expect(header('active')).toHaveAttribute('aria-expanded', 'false');
    again.unmount();
    const other = renderList(props(), 'op2');
    expect(header('active')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Cháy xưởng')).toBeInTheDocument();
    other.unmount();

    renderList(props());
    await userEvent.click(header('active'));
    expect(header('active')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Cháy xưởng')).toBeInTheDocument();
  });

  it('"Cần xử lý" đang thu gọn mà có ca mới rơi vào → chấm "Có ca mới cần xử lý"; mở nhóm thì hết', async () => {
    const p = props();
    const { rerender } = renderList(p);
    await userEvent.click(header('attention'));
    // Ca đã có lúc thu gọn → không báo.
    expect(newAttentionDot()).not.toBeInTheDocument();

    mockStore.current = {
      ...mockStore.current,
      incidents: [...mockStore.current.incidents, makeIncident({ id: 'n1', title: 'Ca mới chưa có tổ', status: 'approved', severity: 2 })],
    };
    rerender(tree(p));
    expect(newAttentionDot()).toBeInTheDocument();
    expect(screen.queryByText('Ca mới chưa có tổ')).not.toBeInTheDocument();

    await userEvent.click(header('attention'));
    expect(newAttentionDot()).not.toBeInTheDocument();
    expect(screen.getByText('Ca mới chưa có tổ')).toBeInTheDocument();
  });

  it('chọn ca nằm trong nhóm đang thu gọn → nhóm tự mở; vẫn thu gọn lại được', async () => {
    const { rerender } = renderList(props());
    await userEvent.click(header('active'));
    expect(screen.queryByText('Cháy xưởng')).not.toBeInTheDocument();

    // VD chọn marker trên bản đồ / bấm banner leo thang.
    const selected = { ...props(), selectedIncidentId: 'i1' };
    rerender(tree(selected));
    expect(header('active')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Cháy xưởng')).toBeInTheDocument();

    await userEvent.click(header('active'));
    rerender(tree(selected));
    expect(header('active')).toHaveAttribute('aria-expanded', 'false');
  });

  it('đang tải / danh sách trống', () => {
    mockStore.current = makeDispatchStore({ incidentsLoading: true });
    const { unmount } = renderList(props());
    expect(screen.getByText(t('liveMap.cases.loading'))).toBeInTheDocument();
    unmount();
    mockStore.current = makeDispatchStore();
    renderList(props());
    expect(screen.getByText(t('liveMap.incidentList.empty'))).toBeInTheDocument();
  });
});
