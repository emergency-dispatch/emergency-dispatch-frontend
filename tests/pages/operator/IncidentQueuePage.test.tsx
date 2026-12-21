import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IncidentQueuePage } from '@/pages/operator/IncidentQueuePage';
import { IncidentAuditTimeline } from '@/components/operator/incidents/IncidentAuditTimeline';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { incidentService } from '@/services/incidentService';
import { makeDispatchStore, mockStore } from '../../setup/dispatchStore';
import { makeIncident } from '../../setup/fixtures';
import { expectToast, t } from '../../setup/render';
import type { Incident } from '@/types/incident';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));
vi.mock('@/services/incidentService', () => ({
  incidentService: { getAuditTrail: vi.fn(), getSupplements: vi.fn(), getLinkedReports: vi.fn() },
}));
// Bước "Điều xe" có test riêng — ở đây chỉ kiểm tra trang chuyển sang đúng bước.
vi.mock('@/components/operator/incidents/QueueDispatchDrawer', () => ({
  QueueDispatchDrawer: (p: { incidentId: string; pendingCount: number; onClose: () => void; onNextCase: () => void; onOpenLiveMap: (id: string) => void }) => (
    <div data-testid="dispatch-step">
      dispatch:{p.incidentId} pending:{p.pendingCount}
      <button onClick={p.onClose}>dispatch-close</button>
      <button onClick={p.onNextCase}>next-case</button>
      <button onClick={() => p.onOpenLiveMap(p.incidentId)}>dispatch-live-map</button>
    </div>
  ),
}));
vi.mock('@/components/operator/incidents/AutoDispatchedDrawer', () => ({
  AutoDispatchedDrawer: (p: { incident: Incident }) => <div data-testid="auto-preview">preview:{p.incident.id}</div>,
}));

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname + JSON.stringify(loc.state ?? null)}</div>;
}

const QUEUE = '/dashboard/command-center/incidents';
/** Ca chờ duyệt như backend trả: đã có mã loại chi tiết (backend tự suy theo nhóm, §31). */
const pending = (o: Parameters<typeof makeIncident>[0] = {}) => makeIncident({ incidentTypeCode: 'FireExplosion', ...o });
const tree = () => (
  <MemoryRouter initialEntries={[QUEUE]}>
    <Routes>
      <Route path={QUEUE} element={<IncidentQueuePage />} />
      <Route path="*" element={<Probe />} />
    </Routes>
    <ToastHost />
  </MemoryRouter>
);
const setup = (incidents: Incident[], extra: Parameters<typeof makeDispatchStore>[0] = {}, state?: unknown) => {
  mockStore.current = makeDispatchStore({
    incidents,
    stations: [
      { id: 'st-1', name: 'Trạm 1', address: '', lat: 0, lng: 0, coverageRadiusKm: 5, vehicleIds: [] },
      { id: 'st-2', name: 'Trạm 2', address: '', lat: 0, lng: 0, coverageRadiusKm: 5, vehicleIds: [] },
    ],
    ...extra,
  });
  return render(
    <MemoryRouter initialEntries={[{ pathname: QUEUE, state }]}>
      <Routes>
        <Route path={QUEUE} element={<IncidentQueuePage />} />
        <Route path="*" element={<Probe />} />
      </Routes>
      <ToastHost />
    </MemoryRouter>,
  );
};

const drawerEl = () => screen.getByRole('complementary', { name: t('incidents.drawer.kicker') });
const openDrawer = async (title = 'Cháy kho hàng') => {
  await userEvent.click(screen.getByText(title));
  return drawerEl();
};
const approveBtn = (drawer: HTMLElement) => within(drawer).getByRole('button', { name: t('incidents.drawer.approve') });
const jamToggle = (drawer: HTMLElement) => within(drawer).getByRole('button', { name: new RegExp(t('incidents.traffic.confirmShort')) });

beforeEach(() => {
  vi.mocked(incidentService.getAuditTrail).mockResolvedValue({ items: [], totalCount: 0 } as never);
  vi.mocked(incidentService.getSupplements).mockResolvedValue([] as never);
  vi.mocked(incidentService.getLinkedReports).mockResolvedValue([] as never);
});

describe('IncidentQueuePage', () => {
  it('chưa gán trạm → hướng dẫn', () => {
    setup([], { stationNotAssigned: 'Bạn chưa được gán trạm' });
    expect(screen.getByText('Bạn chưa được gán trạm')).toBeInTheDocument();
  });

  it('chỉ hiện sự cố chờ duyệt; mở ca → drawer thẩm định, KHÔNG giữ khóa mềm (bỏ 26/11)', async () => {
    setup([pending({ id: 'a' }), pending({ id: 'b', title: 'Đã duyệt', status: 'approved' })]);
    expect(screen.queryByText('Đã duyệt')).not.toBeInTheDocument();
    await openDrawer();
    expect(mockStore.current.lockIncident).not.toHaveBeenCalled();
    expect(mockStore.current.setIncidentDrawerOpen).toHaveBeenLastCalledWith(true, 'right');
  });

  it('ca còn bị người khác giữ khóa (bản cũ / app khác) → chỉ xem', async () => {
    setup([pending({ lock: { operatorId: 'op2', operatorName: 'Chị Hoa', expiresAt: new Date(Date.now() + 60_000).toISOString() } })]);
    const drawer = await openDrawer();
    expect(approveBtn(drawer)).toBeDisabled();
    expect(within(drawer).getByText(t('incidents.drawer.decisionHint.lockedByOther', { name: 'Chị Hoa' }))).toBeInTheDocument();
  });

  it('mở từ thông báo (state.openIncidentId) → tự mở ca; openTab=linked → tab báo cáo trùng', async () => {
    setup([pending({ id: 'x1', title: 'Tin mới', linkedReportCount: 1 })], {}, { openIncidentId: 'x1', openTab: 'linked' });
    await waitFor(() => expect(drawerEl()).toBeInTheDocument());
    expect(within(drawerEl()).getByRole('tab', { name: t('incidents.drawer.tabLinked', { count: 1 }) })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(incidentService.getLinkedReports).toHaveBeenCalledWith('x1'));
  });

  it('duyệt giữ nguyên cấp AI → sang bước "Điều xe"', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(approveBtn(drawer));
    expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 2, undefined, undefined, undefined, undefined, false);
    expect(await screen.findByTestId('dispatch-step')).toHaveTextContent('dispatch:inc-1');
  });

  it('ghi đè cấp độ bắt buộc lý do ≥ 5 ký tự', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('radio', { name: new RegExp(t('enums.severity.level3')) }));
    expect(approveBtn(drawer)).toBeDisabled();
    await userEvent.type(within(drawer).getByPlaceholderText(t('incidents.drawer.overridePlaceholder')), 'Có người mắc kẹt');
    expect(approveBtn(drawer)).toBeEnabled();
    await userEvent.click(approveBtn(drawer));
    expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 3, 'Có người mắc kẹt', undefined, undefined, undefined, false);
  });

  it('đổi loại AI đề xuất cũng cần lý do, gửi kèm loại mới', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('enums.category.accident')), pressed: false }));
    expect(approveBtn(drawer)).toBeDisabled();
    await userEvent.type(within(drawer).getByPlaceholderText(t('incidents.drawer.overridePlaceholder')), 'Ảnh là va chạm xe');
    await userEvent.click(approveBtn(drawer));
    expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 2, 'Ảnh là va chạm xe', 'accident', undefined, 'TrafficAccident', false);
  });

  it('chưa có loại sự cố → bắt buộc chọn loại (không cần lý do)', async () => {
    setup([pending({ category: 'unknown', needsEventType: true, incidentTypeCode: null })]);
    const drawer = await openDrawer();
    expect(approveBtn(drawer)).toBeDisabled();
    expect(within(drawer).getByText(t('incidents.drawer.decisionHint.chooseType'))).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('enums.category.accident')), pressed: false }));
    await userEvent.click(approveBtn(drawer));
    expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 2, undefined, 'accident', undefined, 'TrafficAccident', false);
  });

  it('AI không phân loại được → chưa chọn cấp, chọn Cấp 1 vẫn cần lý do', async () => {
    setup([pending({ aiUnclassified: true, severity: 1 })]);
    const drawer = await openDrawer();
    expect(approveBtn(drawer)).toBeDisabled();
    await userEvent.click(within(drawer).getByRole('radio', { name: new RegExp(t('enums.severity.level1')) }));
    expect(approveBtn(drawer)).toBeDisabled();
    await userEvent.type(within(drawer).getByPlaceholderText(t('incidents.drawer.overridePlaceholder')), 'Đã gọi xác minh');
    expect(approveBtn(drawer)).toBeEnabled();
  });

  describe('ùn tắc (một nút "Có ùn tắc")', () => {
    const suspected = { status: 'Suspected' as const, evidence: 'Dồn ứ', reviewed: false, verifiedAt: null, verifiedByUserId: null };

    it('AI nghi ngờ, Operator không bấm → duyệt tự gửi Dismissed', async () => {
      setup([pending({ trafficJam: suspected })]);
      const drawer = await openDrawer();
      expect(jamToggle(drawer)).toHaveAttribute('aria-pressed', 'false');
      await userEvent.click(approveBtn(drawer));
      expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 2, undefined, undefined, 'Dismissed', undefined, false);
    });

    it('bấm "Có ùn tắc" → gửi Confirmed + tạo điểm ùn tắc (mặc định bật, bỏ tick được)', async () => {
      setup([pending({ trafficJam: suspected })]);
      const drawer = await openDrawer();
      await userEvent.click(jamToggle(drawer));
      const hotspot = within(drawer).getByRole('checkbox', { name: new RegExp(t('incidents.traffic.createHotspot')) });
      expect(hotspot).toBeChecked();
      await userEvent.click(approveBtn(drawer));
      expect(mockStore.current.approveIncident).toHaveBeenLastCalledWith('inc-1', 2, undefined, undefined, 'Confirmed', undefined, true);
    });

    it('bỏ tick tạo điểm ùn tắc → chỉ chốt Confirmed', async () => {
      setup([pending({ trafficJam: suspected })]);
      const drawer = await openDrawer();
      await userEvent.click(jamToggle(drawer));
      await userEvent.click(within(drawer).getByRole('checkbox', { name: new RegExp(t('incidents.traffic.createHotspot')) }));
      await userEvent.click(approveBtn(drawer));
      expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 2, undefined, undefined, 'Confirmed', undefined, false);
    });

    it('AI không thấy dấu hiệu → không gửi gì nếu Operator không bấm', async () => {
      setup([pending({ trafficJam: null })]);
      const drawer = await openDrawer();
      expect(jamToggle(drawer)).toBeInTheDocument();
      await userEvent.click(approveBtn(drawer));
      expect(mockStore.current.approveIncident).toHaveBeenCalledWith('inc-1', 2, undefined, undefined, undefined, undefined, false);
    });
  });

  it('hủy ca + chặn số', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: t('incidents.drawer.rejectTitle') }));
    await userEvent.click(within(drawer).getByRole('radio', { name: t('enums.cancellationReason.Duplicate') }));
    await userEvent.click(within(drawer).getByRole('checkbox'));
    await userEvent.selectOptions(within(drawer).getByRole('combobox'), '7d');
    await userEvent.click(within(drawer).getByRole('button', { name: t('incidents.drawer.confirmReject') }));
    expect(mockStore.current.rejectIncident).toHaveBeenCalledWith('inc-1', expect.stringContaining('trùng sự cố khác'), '7d', 'Duplicate');
  });

  it('hủy ca kèm ghi chú, không chặn số', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: t('incidents.drawer.rejectTitle') }));
    await userEvent.type(within(drawer).getByPlaceholderText(t('incidents.drawer.rejectNotePlaceholder')), '  Thử nghiệm  ');
    await userEvent.click(within(drawer).getByRole('button', { name: t('incidents.drawer.confirmReject') }));
    expect(mockStore.current.rejectIncident).toHaveBeenCalledWith('inc-1', 'Thử nghiệm', null, 'FalseReport');
    await waitFor(() => expect(screen.queryByRole('complementary', { name: t('incidents.drawer.kicker') })).not.toBeInTheDocument());
  });

  it('chuyển trạm: bỏ trạm đang phụ trách, cần lý do ≥ 5 ký tự', async () => {
    setup([pending({ responsibleStationId: 'st-1' })]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('incidents.drawer.transfer')) }));
    const select = within(drawer).getByRole('combobox');
    expect(within(select).queryByRole('option', { name: 'Trạm 1' })).not.toBeInTheDocument();
    await userEvent.selectOptions(select, 'st-2');
    const confirm = within(drawer).getByRole('button', { name: t('incidents.drawer.confirmTransfer') });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(drawer).getByPlaceholderText(t('incidents.drawer.transferPlaceholder')), 'Trạm 2 gần hơn');
    await userEvent.click(confirm);
    expect(mockStore.current.transferIncident).toHaveBeenCalledWith('inc-1', 'st-2', 'Trạm 2 gần hơn');
  });

  it('hiện số điện thoại (backend ghi vết)', async () => {
    setup([pending({ reporterPhone: '098***456' })]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('incidents.drawer.revealPhone')) }));
    expect(mockStore.current.revealReporterPhone).toHaveBeenCalledWith('inc-1');
    expect(await within(drawer).findByText('0981234567')).toBeInTheDocument();
  });

  it('lỗi thao tác → hiện trong drawer, drawer vẫn mở', async () => {
    setup([pending()]);
    vi.mocked(mockStore.current.approveIncident).mockResolvedValue({ ok: false, message: 'Đã có người duyệt' });
    const drawer = await openDrawer();
    await userEvent.click(approveBtn(drawer));
    expect(await within(drawer).findByText('Đã có người duyệt')).toBeInTheDocument();
    expect(screen.queryByTestId('dispatch-step')).not.toBeInTheDocument();
  });

  it('đóng khi đang nhập dở → hỏi "Rời ca"; "Tiếp tục nhập" ở lại; "Rời ca" đóng', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('radio', { name: new RegExp(t('enums.severity.level3')) }));
    await userEvent.type(within(drawer).getByPlaceholderText(t('incidents.drawer.overridePlaceholder')), 'Đang nhập');
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('liveMap.detail.back')) }));
    const confirm = screen.getByRole('alertdialog', { name: t('liveMap.triage.leaveTitle') });
    await userEvent.click(within(confirm).getByRole('button', { name: t('liveMap.triage.stay') }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(drawerEl()).toBeInTheDocument();
    await userEvent.click(within(drawerEl()).getByRole('button', { name: new RegExp(t('liveMap.detail.back')) }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t('liveMap.triage.leave') }));
    expect(screen.queryByRole('complementary', { name: t('incidents.drawer.kicker') })).not.toBeInTheDocument();
  });

  it('chưa nhập gì → đóng ngay, không hỏi', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('liveMap.detail.back')) }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: t('incidents.drawer.kicker') })).not.toBeInTheDocument();
  });

  it('ca rời khỏi hàng đợi khi đang mở (VD AI vừa tự điều phối) → đóng drawer + báo', async () => {
    const { rerender } = setup([pending()]);
    await openDrawer();
    mockStore.current = makeDispatchStore({ ...mockStore.current, incidents: [pending({ status: 'approved' })] });
    rerender(tree());
    // Báo đúng trạng thái mới của ca (đã duyệt), không còn câu chung chung.
    await expectToast(t('liveMap.triage.goneApproved', { code: 'SC-261201-0001' }));
    expect(screen.queryByRole('complementary', { name: t('incidents.drawer.kicker') })).not.toBeInTheDocument();
  });

  it('cảnh báo AI: AI lỗi; độ tin cậy thấp (đo thật), YOLO sơ bộ, bất đồng engine', async () => {
    setup([
      pending({ id: 'f', title: 'AI lỗi', aiFailed: true, aiVerdict: null }),
      pending({ id: 'l', title: 'Tin cậy thấp', confidenceScore: 30, confidenceMeasured: true, aiFlags: { preliminaryYolo: true, engineDisagreement: true } }),
    ]);
    let drawer = await openDrawer('AI lỗi');
    expect(within(drawer).getByText(t('incidents.drawer.aiFailedInline'))).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: new RegExp(t('liveMap.detail.back')) }));
    drawer = await openDrawer('Tin cậy thấp');
    expect(within(drawer).getByText(t('incidents.drawer.lowConfidenceTitle'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('incidents.drawer.preliminaryYoloTitle'))).toBeInTheDocument();
    expect(within(drawer).getByText(t('incidents.drawer.engineDisagreementTitle'))).toBeInTheDocument();
  });

  it('tab lịch sử xử lý', async () => {
    setup([pending()]);
    const drawer = await openDrawer();
    await userEvent.click(within(drawer).getByRole('tab', { name: t('incidents.drawer.tabHistory') }));
    expect(incidentService.getAuditTrail).toHaveBeenCalledWith('inc-1');
    expect(await within(drawer).findByText(t('incidents.audit.empty'))).toBeInTheDocument();
  });

  describe('bước "Điều xe" sau khi duyệt', () => {
    it('đóng → ở lại Hàng đợi kèm thông báo có lối sang Live Map', async () => {
      const { rerender } = setup([pending()]);
      await userEvent.click(approveBtn(await openDrawer()));
      await screen.findByTestId('dispatch-step');
      // Store cập nhật: ca đã duyệt, chưa có tổ ("Để sau").
      mockStore.current = makeDispatchStore({ ...mockStore.current, incidents: [pending({ status: 'approved' })] });
      rerender(tree());
      await userEvent.click(screen.getByText('dispatch-close'));
      const notice = screen.getByText(t('incidents.dispatchStep.notice.deferred', { title: 'Cháy kho hàng' })).closest('[role="status"]')!;
      await userEvent.click(within(notice as HTMLElement).getByRole('button', { name: new RegExp(t('incidents.dispatchStep.notice.view')) }));
      expect(screen.getByTestId('loc')).toHaveTextContent('/dashboard/command-center/live-map{"focusIncidentId":"inc-1"}');
    });

    it('"Ca tiếp theo" → mở ca chờ kế tiếp (ca leo thang trước)', async () => {
      setup([pending(), pending({ id: 'n1', title: 'Ca thường' }), pending({ id: 'n2', title: 'Ca leo thang' })], {
        escalatedIncidentIds: new Set(['n2']),
      });
      await userEvent.click(approveBtn(await openDrawer()));
      expect(await screen.findByTestId('dispatch-step')).toHaveTextContent('pending:3');
      await userEvent.click(screen.getByText('next-case'));
      expect(within(drawerEl()).getAllByText('Ca leo thang').length).toBeGreaterThan(0);
    });
  });
});

describe('IncidentAuditTimeline', () => {
  it('mới nhất trước; ẩn mô tả của mốc Created; vai trò; ùn tắc', async () => {
    vi.mocked(incidentService.getAuditTrail).mockResolvedValue({
      items: [
        { id: '1', incidentId: 'i', action: 'Created', description: 'Tiếp nhận SOS', actorName: 'Dân A', actorRole: 'Citizen', timestamp: '2026-10-01T01:00:00Z' },
        { id: '2', incidentId: 'i', action: 'Verified', description: 'Xác minh Cấp 3', actorName: 'Op', actorRole: 'Operator', timestamp: '2026-10-01T01:05:00Z' },
        { id: '3', incidentId: 'i', action: 'StatusChanged', newStateJson: '{"trafficJamStatus":"Confirmed"}', actorRole: 'Robot', timestamp: '2026-10-01T01:06:00Z' },
        { id: '4', incidentId: 'i', action: 'Weird' as never, timestamp: '2026-10-01T00:59:00Z' },
      ],
      totalCount: 10,
    } as never);
    render(<IncidentAuditTimeline incidentId="i" />);
    const items = await screen.findAllByRole('listitem');
    expect(items[0]).toHaveTextContent(t('incidents.audit.trafficJamConfirmed'));
    expect(items[0]).toHaveTextContent('Robot');
    expect(items[1]).toHaveTextContent(t('incidents.audit.actions.Verified'));
    expect(items[1]).toHaveTextContent(t('incidents.audit.roles.Operator'));
    expect(screen.queryByText('Tiếp nhận SOS')).not.toBeInTheDocument();
    expect(items[3]).toHaveTextContent(t('incidents.audit.unknownAction'));
    expect(screen.getByText(new RegExp(t('incidents.audit.count', { count: 10 })))).toBeInTheDocument();
  });

  it('§52 actorRole System → "Hệ thống"', async () => {
    vi.mocked(incidentService.getAuditTrail).mockResolvedValue({
      items: [{ id: '1', incidentId: 'i', action: 'StaleFlagged', actorRole: 'System', timestamp: '2026-10-01T01:00:00Z' }],
      totalCount: 1,
    } as never);
    render(<IncidentAuditTimeline incidentId="i" />);
    const [item] = await screen.findAllByRole('listitem');
    expect(item).toHaveTextContent(t('incidents.audit.roles.System'));
  });

  it('lỗi tải → thông báo; tải lại', async () => {
    vi.mocked(incidentService.getAuditTrail).mockRejectedValueOnce(new Error('Không có quyền')).mockResolvedValueOnce({ items: [], totalCount: 0 } as never);
    render(<IncidentAuditTimeline incidentId="i" />);
    expect(await screen.findByText('Không có quyền')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.audit.reload') }));
    expect(await screen.findByText(t('incidents.audit.empty'))).toBeInTheDocument();
  });
});
