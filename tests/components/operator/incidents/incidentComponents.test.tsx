import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { IncidentRow } from '@/components/operator/incidents/IncidentRow';
import { IncidentQueueList } from '@/components/operator/incidents/IncidentQueueList';
import { TrafficJamReview } from '@/components/operator/incidents/TrafficJamReview';
import { IncidentMediaGallery } from '@/components/operator/incidents/IncidentMediaGallery';
import { ReporterMedicalCard } from '@/components/operator/incidents/ReporterMedicalCard';
import { HandoverReasonBox } from '@/components/operator/incidents/AutoDispatchInfo';
import { makeIncident } from '../../../setup/fixtures';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));

beforeEach(() => {
  mockStore.current = makeDispatchStore();
});
import type { IncidentTrafficJam, ReporterMedicalProfile } from '@/types/incident';
import { formatDateTime } from '@/utils/incidentFormat';

const t = (key: string, opts?: Record<string, unknown>) => (i18n.t as unknown as (k: string, o?: object) => string)(key, opts);
const NOW = Date.parse('2026-10-01T10:00:00Z');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe('IncidentRow', () => {
  const renderRow = (overrides: Parameters<typeof makeIncident>[0] = {}, props: Partial<React.ComponentProps<typeof IncidentRow>> = {}) =>
    render(
      <IncidentRow
        incident={makeIncident({ createdAt: minutesAgo(12), ...overrides })}
        isNew={false}
        isSelected={false}
        isEscalated={false}
        now={NOW}
        currentOperatorId="op1"
        onClick={() => {}}
        {...props}
      />,
    );

  it('hiện tiêu đề, mã SC, khu vực, loại, thời gian chờ, cấp và % AI', () => {
    renderRow();
    const row = screen.getByRole('button');
    expect(row).toHaveTextContent('Cháy kho hàng');
    expect(screen.getByText('SC-261201-0001')).toHaveAttribute('title', t('incidents.code.label'));
    expect(row).toHaveTextContent('Khu Công nghệ cao');
    expect(row).toHaveTextContent(t('enums.category.fire'));
    expect(row).toHaveTextContent('12 phút');
    expect(row).toHaveTextContent(t('incidents.row.waiting'));
    expect(screen.getAllByText('Cấp 2 · Trung bình').length).toBeGreaterThan(0);
    expect(screen.getByText(t('incidents.badge.confidence', { score: 87 }))).toBeInTheDocument();
  });

  it('bấm → onClick; được chọn → aria-current; mới → hiệu ứng', async () => {
    const onClick = vi.fn();
    renderRow({}, { onClick, isSelected: true, isNew: true });
    await userEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByRole('button')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button')).toHaveClass('animate-queue-enter');
  });

  it('AI đang phân tích → không hiện cấp độ', () => {
    renderRow({ aiPending: true });
    expect(screen.getByText(t('incidents.row.aiAnalyzing'))).toBeInTheDocument();
    expect(screen.queryByText('Cấp 2 · Trung bình')).not.toBeInTheDocument();
  });

  it('chưa phân loại → không hiện % tin cậy', () => {
    renderRow({ aiUnclassified: true });
    expect(screen.getAllByText(t('incidents.badge.unclassified')).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('incidents.badge.confidence', { score: 87 }))).not.toBeInTheDocument();
  });

  it('leo thang, ngoài vùng, tag nguy cơ (ẩn tag hệ thống)', () => {
    renderRow({ isOutOfServiceArea: true, hazardTags: ['fire', 'needshumanreview'] }, { isEscalated: true });
    expect(screen.getByText(t('incidents.row.escalated'))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.row.outOfArea'))).toBeInTheDocument();
    expect(screen.getByText('#Fire')).toBeInTheDocument();
    expect(screen.queryByText(/needshumanreview/i)).not.toBeInTheDocument();
  });

  it.each([
    ['Suspected', 'incidents.row.trafficSuspected'],
    ['Disputed', 'incidents.row.trafficDisputed'],
    ['Confirmed', 'incidents.row.trafficConfirmed'],
  ] as const)('ùn tắc %s → chip', (status, key) => {
    renderRow({ trafficJam: { status, evidence: null, reviewed: false, verifiedAt: null, verifiedByUserId: null } });
    expect(screen.getByText(t(key))).toBeInTheDocument();
  });

  it('BR-07: có báo cáo trùng đang gộp → badge "+N người cùng báo"; không có → ẩn', () => {
    const { unmount } = renderRow({ linkedReportCount: 2 });
    expect(screen.getByText(t('incidents.row.linkedReports', { count: 2 }))).toBeInTheDocument();
    unmount();
    renderRow();
    expect(screen.queryByText(t('incidents.row.linkedReports', { count: 0 }))).not.toBeInTheDocument();
  });

  it('ùn tắc đã bác bỏ → không hiện chip', () => {
    renderRow({ trafficJam: { status: 'Dismissed', evidence: null, reviewed: true, verifiedAt: null, verifiedByUserId: null } });
    expect(screen.queryByText(t('incidents.row.trafficConfirmed'))).not.toBeInTheDocument();
  });

  it('§31: loại chi tiết lấy từ danh mục qua store (VD "Khác · Tràn dầu")', () => {
    mockStore.current = makeDispatchStore({ incidentKindLabel: () => 'Khác · Tràn dầu' });
    renderRow({ category: 'other', incidentTypeCode: 'OilSpill' });
    expect(screen.getByRole('button')).toHaveTextContent('Khác · Tràn dầu');
  });

  it('§31.E: lý do AI chuyển ca → chip vàng; lý do đã có chip riêng / đã ẩn (ngoài khu vực, dưới ngưỡng) thì không lặp', () => {
    const { unmount } = renderRow({ confidenceScore: 72 }, { handoverReason: 'confidenceNotMeasured', threshold: 90 });
    expect(screen.getByText(t('incidents.row.handover.confidenceNotMeasured'))).toBeInTheDocument();
    unmount();

    const below = renderRow({ confidenceScore: 72 }, { handoverReason: 'belowThreshold', threshold: 90 });
    expect(screen.queryByText(t('incidents.row.handover.belowThreshold', { confidence: 72, threshold: 90 }))).not.toBeInTheDocument();
    below.unmount();

    renderRow({ isOutOfServiceArea: true }, { handoverReason: 'outOfServiceArea' });
    expect(screen.getAllByText(t('incidents.row.outOfArea'))).toHaveLength(1);
  });

  // FE Operator không khóa nữa (26/11) nhưng vẫn hiện khóa đến từ bản cũ / app khác.
  it('khóa mềm của mình / người khác / đã hết hạn', () => {
    const lock = (operatorId: string, sec: number) => ({ operatorId, operatorName: 'Chị Lan', expiresAt: new Date(NOW + sec * 1000).toISOString() });
    const { unmount } = renderRow({ lock: lock('op1', 90) });
    expect(screen.getByRole('button')).toHaveTextContent(`${t('incidents.row.youHandling')} 1:30`);
    unmount();

    const second = renderRow({ lock: lock('op2', 30) });
    expect(screen.getByRole('button')).toHaveTextContent('Chị Lan 0:30');
    expect(screen.getByRole('button')).toHaveClass('opacity-60');
    second.unmount();

    renderRow({ lock: lock('op2', -5) });
    expect(screen.getByRole('button')).not.toHaveTextContent('Chị Lan');
  });

  // TC_AUTO_002: backend không lưu ngưỡng lúc AI chấm → không hiện chip "Dưới ngưỡng" trên dòng.
  it('ngưỡng đã hạ sau khi AI chấm → không hiện chip "Dưới ngưỡng" trên dòng', () => {
    renderRow({ confidenceScore: 99 }, { handoverReason: 'belowThreshold', threshold: 90 });
    expect(screen.queryByText(t('incidents.row.handover.belowThresholdChanged', { confidence: 99 }))).not.toBeInTheDocument();
    expect(screen.queryByText(t('incidents.row.handover.belowThreshold', { confidence: 99, threshold: 90 }))).not.toBeInTheDocument();
  });

  // TC_QUE_009 (BR-09 / §59): ca chờ duyệt bị hệ thống gắn cờ quá hạn → nhãn trên dòng; đã duyệt hoặc chưa gắn cờ → ẩn.
  it('BR-09: ca chờ duyệt quá hạn → nhãn "Quá hạn – cần rà soát"; đã duyệt / chưa gắn cờ → không hiện', () => {
    const flaggedAt = minutesAgo(5);
    const { unmount } = renderRow({ staleFlaggedAt: flaggedAt });
    expect(screen.getByText(t('liveMap.cases.stale'))).toHaveAttribute(
      'title',
      t('liveMap.cases.staleTitle', { time: formatDateTime(flaggedAt) }),
    );
    unmount();

    const approved = renderRow({ staleFlaggedAt: flaggedAt, status: 'approved' });
    expect(screen.queryByText(t('liveMap.cases.stale'))).not.toBeInTheDocument();
    approved.unmount();

    renderRow();
    expect(screen.queryByText(t('liveMap.cases.stale'))).not.toBeInTheDocument();
  });
});

// TC_AUTO_002: khối "AI chuyển ca cho bạn" (modal tin báo mới, banner thẩm định).
describe('HandoverReasonBox', () => {
  it('dưới ngưỡng hiện tại → câu có ngưỡng + thanh; ngưỡng đã hạ sau khi AI chấm → câu "lúc AI chấm", không có thanh', () => {
    const { unmount } = render(
      <HandoverReasonBox incident={makeIncident({ confidenceScore: 72 })} reason="belowThreshold" threshold={90} />,
    );
    expect(screen.getByText(t('layout.incomingIncident.reasons.belowThreshold', { confidence: 72, threshold: 90 }))).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: t('incidents.autoDispatch.confidenceVsThreshold', { confidence: 72, threshold: 90 }) }),
    ).toBeInTheDocument();
    unmount();

    render(<HandoverReasonBox incident={makeIncident({ confidenceScore: 99 })} reason="belowThreshold" threshold={90} />);
    expect(
      screen.getByText(t('layout.incomingIncident.reasons.belowThresholdChanged', { confidence: 99, threshold: 90 })),
    ).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('IncidentQueueList', () => {
  const base = {
    highlightIds: new Set<string>(),
    escalatedIds: new Set<string>(),
    selectedId: null,
    currentOperatorId: 'op1',
    onSelect: () => {},
    tab: 'human' as const,
    onTabChange: () => {},
  };
  function LocationProbe() {
    const loc = useLocation();
    return <div data-testid="loc">{loc.pathname + JSON.stringify(loc.state ?? null)}</div>;
  }
  const renderList = (props: Partial<ComponentProps<typeof IncidentQueueList>> & { incidents: ComponentProps<typeof IncidentQueueList>['incidents'] }) => {
    // usePendingTriage đọc ca chờ duyệt từ store → đồng bộ với danh sách truyền vào.
    mockStore.current = makeDispatchStore({ incidents: props.incidents, autoDispatchSettings: props.autoDispatchSettings ?? null });
    return render(
      <MemoryRouter initialEntries={['/dashboard/command-center/incidents']}>
        <IncidentQueueList {...base} {...props} />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
  };

  it('đang tải', () => {
    renderList({ incidents: [], isLoading: true });
    expect(screen.getByText(t('incidents.queue.loading'))).toBeInTheDocument();
  });

  it('rỗng + lỗi tải; còn ca đang xử lý → mời sang Live Map', async () => {
    const onOpenLiveMap = vi.fn();
    renderList({ incidents: [], loadError: 'Mất kết nối', activeIncidentCount: 3, onOpenLiveMap });
    expect(screen.getByText(t('incidents.queue.empty'))).toBeInTheDocument();
    expect(screen.getByText('Mất kết nối')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('incidents.queue.emptyFollowUp', { count: 3 })) }));
    expect(onOpenLiveMap).toHaveBeenCalled();
  });

  it('không có ca leo thang → danh sách phẳng, chọn được; tự điều phối tắt → không có tab', async () => {
    const onSelect = vi.fn();
    renderList({ onSelect, incidents: [makeIncident({ id: 'a', title: 'A' }), makeIncident({ id: 'b', title: 'B' })] });
    expect(screen.getByText(t('incidents.queue.columnIncident'))).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('B'));
    expect(onSelect).toHaveBeenCalledWith('b');
  });

  it('tách nhóm leo thang lên đầu', () => {
    renderList({
      escalatedIds: new Set(['b']),
      incidents: [makeIncident({ id: 'a', title: 'A' }), makeIncident({ id: 'b', title: 'B' }), makeIncident({ id: 'c', title: 'C' })],
    });
    const escalated = screen.getByRole('region', { name: t('incidents.queue.escalatedSection') });
    const waiting = screen.getByRole('region', { name: t('incidents.queue.waitingSection') });
    expect(within(escalated).getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('B')]);
    expect(within(waiting).getAllByRole('button')).toHaveLength(2);
  });

  it('chỉ có ca leo thang → không có nhóm chờ', () => {
    renderList({ escalatedIds: new Set(['a']), incidents: [makeIncident({ id: 'a' })] });
    expect(screen.queryByRole('region', { name: t('incidents.queue.waitingSection') })).not.toBeInTheDocument();
  });

  it('§66: số ca backend chưa trả cộng vào số đếm và có dòng nhắc', () => {
    renderList({ incidents: [makeIncident({ id: 'a' })], hiddenCount: 4 });
    expect(screen.getByText(t('incidents.queue.hiddenMore', { count: 4 }))).toBeInTheDocument();
  });

  describe('AI tự điều phối bật → 3 tab', () => {
    const settings = { enabled: true, minConfidence: 0.9 };
    const incidents = [
      makeIncident({ id: 'ai', title: 'AI đang làm', aiPending: true }),
      makeIncident({ id: 'low', title: 'Dưới ngưỡng', confidenceScore: 70, confidenceMeasured: true }),
    ];

    it('tab "Cần bạn xử lý": chỉ ca AI chuyển lại, kèm lý do; số đếm từng tab', async () => {
      const onTabChange = vi.fn();
      renderList({ incidents, autoDispatchSettings: settings, onTabChange });
      const tabs = screen.getAllByRole('tab');
      expect(tabs.map((tab) => tab.textContent)).toEqual([
        `${t('incidents.queue.tabs.human')}1`,
        `${t('incidents.queue.tabs.ai')}1`,
        `${t('incidents.queue.tabs.dispatched')}0`,
      ]);
      expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText('Dưới ngưỡng')).toBeInTheDocument();
      expect(screen.queryByText('AI đang làm')).not.toBeInTheDocument();
      expect(screen.queryByText(t('incidents.row.handover.belowThreshold', { confidence: 70, threshold: 90 }))).not.toBeInTheDocument();
      await userEvent.click(tabs[1]);
      expect(onTabChange).toHaveBeenCalledWith('ai');
    });

    it('tab "AI đang phân tích": thẻ AI, nút "Mở ca" (không chặn AI)', async () => {
      const onSelect = vi.fn();
      renderList({ incidents, autoDispatchSettings: settings, tab: 'ai', onSelect });
      expect(screen.getByText(t('incidents.queue.aiTabHint'))).toBeInTheDocument();
      expect(screen.getByText('AI đang làm')).toBeInTheDocument();
      expect(screen.queryByText('Dưới ngưỡng')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: t('layout.aiLane.takeOver') }));
      expect(onSelect).toHaveBeenCalledWith('ai');
    });

    it('tab "AI đã điều phối": ca không còn tổ nào lên đầu, bấm → Live Map giao lại; ca còn tổ → xem nhanh', async () => {
      const onOpenAutoDispatched = vi.fn();
      renderList({
        incidents: [],
        autoDispatchSettings: settings,
        tab: 'dispatched',
        onOpenAutoDispatched,
        autoDispatchedIncidents: [
          makeIncident({ id: 'ok', title: 'Còn tổ', status: 'approved', assignedVehicleIds: ['v1'] }),
          makeIncident({ id: 'none', title: 'Hết tổ', status: 'approved', assignedVehicleIds: ['v2'], reportedVehicleIds: ['v2'] }),
        ],
      });
      expect(screen.getByText(t('incidents.queue.reassignHint', { count: 1 }))).toBeInTheDocument();
      const titles = screen.getAllByText(/Còn tổ|Hết tổ/).map((e) => e.textContent);
      expect(titles).toEqual(['Hết tổ', 'Còn tổ']);
      await userEvent.click(screen.getByText('Còn tổ'));
      expect(onOpenAutoDispatched).toHaveBeenCalledWith('ok');
      await userEvent.click(screen.getByText('Hết tổ'));
      expect(screen.getByTestId('loc')).toHaveTextContent('/dashboard/command-center/live-map{"focusIncidentId":"none"}');
    });

    it('tab người trống mà AI đang làm → lối sang tab AI', async () => {
      const onTabChange = vi.fn();
      renderList({ incidents: [incidents[0]], autoDispatchSettings: settings, onTabChange });
      expect(screen.getByText(t('incidents.queue.empty'))).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: new RegExp(t('incidents.queue.aiWorking', { count: 1 })) }));
      expect(onTabChange).toHaveBeenCalledWith('ai');
    });
  });
});

describe('TrafficJamReview', () => {
  const jam = (o: Partial<IncidentTrafficJam> = {}): IncidentTrafficJam => ({
    status: 'Suspected',
    evidence: 'Xe dồn ứ 200m',
    reviewed: false,
    verifiedAt: null,
    verifiedByUserId: null,
    ...o,
  });

  it('chưa thẩm định: hiện căn cứ và gợi ý, chọn quyết định', async () => {
    const onDecisionChange = vi.fn();
    render(<TrafficJamReview trafficJam={jam()} currentOperatorId="op1" decision={null} onDecisionChange={onDecisionChange} />);
    expect(screen.getByText('Xe dồn ứ 200m')).toBeInTheDocument();
    expect(screen.getByText(t('incidents.traffic.status.Suspected'))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.traffic.needsReview'))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.traffic.confirm') }));
    expect(onDecisionChange).toHaveBeenCalledWith('Confirmed');
  });

  it('bấm lại quyết định đang chọn → bỏ chọn; hiện thông báo lưu khi duyệt', async () => {
    const onDecisionChange = vi.fn();
    render(<TrafficJamReview trafficJam={jam()} currentOperatorId="op1" decision="Dismissed" onDecisionChange={onDecisionChange} />);
    const dismiss = screen.getByRole('button', { name: t('incidents.traffic.dismiss') });
    expect(dismiss).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(t('incidents.traffic.savedOnApprove', { decision: t('incidents.traffic.status.Dismissed') }))).toBeInTheDocument();
    await userEvent.click(dismiss);
    expect(onDecisionChange).toHaveBeenCalledWith(null);
  });

  it('Unverified → gợi ý riêng', () => {
    render(<TrafficJamReview trafficJam={jam({ status: 'Unverified' })} currentOperatorId="op1" decision={null} onDecisionChange={() => {}} />);
    expect(screen.getByText(t('incidents.traffic.unverifiedHint'))).toBeInTheDocument();
  });

  it('đã thẩm định: ai thẩm định, nút đúng trạng thái đang bật, chọn lại không có thông báo', () => {
    const verifiedAt = '2026-10-01T03:04:00Z';
    const { rerender } = render(
      <TrafficJamReview trafficJam={jam({ status: 'Confirmed', reviewed: true, verifiedAt, verifiedByUserId: 'op1' })} currentOperatorId="op1" decision={null} onDecisionChange={() => {}} />,
    );
    expect(screen.getByText(/./, { selector: 'p.text-\\[11px\\].text-slate-500' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('incidents.traffic.confirm') })).toHaveAttribute('aria-pressed', 'true');
    rerender(
      <TrafficJamReview trafficJam={jam({ status: 'Confirmed', reviewed: true, verifiedAt, verifiedByUserId: 'op1' })} currentOperatorId="op1" decision="Confirmed" onDecisionChange={() => {}} />,
    );
    expect(screen.queryByText(/savedOnApprove/)).not.toBeInTheDocument();
  });

  it('readOnly → ẩn nút', () => {
    render(<TrafficJamReview trafficJam={jam()} currentOperatorId="op1" decision={null} onDecisionChange={() => {}} readOnly />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('IncidentMediaGallery', () => {
  it('không có media', () => {
    render(<IncidentMediaGallery media={[]} title="X" />);
    expect(screen.getByText(t('incidents.media.none'))).toBeInTheDocument();
  });

  it('1 ảnh → chỉ có nút phóng to, không có nút chuyển / thumbnail', async () => {
    render(<IncidentMediaGallery media={[{ url: 'a.jpg', type: 'image' }]} title="X" />);
    expect(screen.getByRole('img')).toHaveAttribute('src', 'a.jpg');
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([t('incidents.media.zoom')]);
    await userEvent.click(screen.getByRole('button', { name: t('incidents.media.zoom') }));
    expect(screen.getAllByRole('img', { name: /X/ }).length).toBeGreaterThan(1);
  });

  it('nhiều media → chuyển vòng tròn và chọn thumbnail', async () => {
    const { container } = render(
      <IncidentMediaGallery
        media={[
          { url: 'a.jpg', type: 'image' },
          { url: 'b.mp4', type: 'video' },
          { url: 'c.jpg', type: 'image' },
        ]}
        title="Cháy"
      />,
    );
    expect(screen.getByAltText('Cháy (1/3)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('incidents.media.previous') }));
    expect(screen.getByAltText('Cháy (3/3)')).toHaveAttribute('src', 'c.jpg');
    await userEvent.click(screen.getByRole('button', { name: t('incidents.media.next') }));
    await userEvent.click(screen.getByRole('button', { name: t('incidents.media.next') }));
    expect(container.querySelector('video[controls]')).toHaveAttribute('src', 'b.mp4');
    await userEvent.click(screen.getByRole('button', { name: t('incidents.media.view', { index: 1 }) }));
    expect(screen.getByAltText('Cháy (1/3)')).toBeInTheDocument();
  });
});

describe('ReporterMedicalCard', () => {
  const profile = (o: Partial<ReporterMedicalProfile> = {}): ReporterMedicalProfile => ({
    bloodType: null,
    medicalNotes: null,
    chronicConditions: [],
    allergies: [],
    currentMedications: [],
    mobilityLimitations: [],
    preferredLanguage: null,
    dependentsNote: null,
    householdMembersCount: 0,
    emergencyContactName: null,
    emergencyContactPhone: null,
    emergencyContactRelationship: null,
    ...o,
  });

  it('không có hồ sơ và SMS → không hiện', () => {
    const { container } = render(<ReporterMedicalCard profile={null} smsLog={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('hồ sơ rỗng → thông báo trống', () => {
    render(<ReporterMedicalCard profile={profile({ bloodType: 'Unknown' })} smsLog={null} />);
    expect(screen.getByText(t('incidents.medical.empty'))).toBeInTheDocument();
  });

  it('hiện nhóm máu, danh sách, số người, liên hệ khẩn cấp, SMS', () => {
    render(
      <ReporterMedicalCard
        profile={profile({
          bloodType: 'AB_Negative',
          allergies: ['Penicillin', 'Tôm'],
          householdMembersCount: 4,
          emergencyContactName: 'Mẹ',
          emergencyContactRelationship: 'Mẹ ruột',
          emergencyContactPhone: '0909',
        })}
        smsLog="Đã gửi SMS cho Mẹ"
      />,
    );
    expect(screen.getByText('AB−')).toBeInTheDocument();
    expect(screen.getByText('Penicillin, Tôm')).toBeInTheDocument();
    expect(screen.getByText(t('incidents.medical.householdCount', { count: 4 }))).toBeInTheDocument();
    expect(screen.getByText(t('incidents.medical.ice'))).toBeInTheDocument();
    expect(screen.getByText('(Mẹ ruột)')).toBeInTheDocument();
    expect(screen.getByText('0909')).toBeInTheDocument();
    expect(screen.getByText('Đã gửi SMS cho Mẹ')).toBeInTheDocument();
    expect(screen.queryByText(t('incidents.medical.chronicConditions'))).not.toBeInTheDocument();
  });

  it('chỉ có SMS', () => {
    render(<ReporterMedicalCard profile={null} smsLog="SMS" />);
    expect(screen.getByText('SMS')).toBeInTheDocument();
    expect(screen.queryByText(t('incidents.medical.empty'))).not.toBeInTheDocument();
  });

  it('nhóm máu dương', () => {
    render(<ReporterMedicalCard profile={profile({ bloodType: 'O_Positive' })} smsLog={null} />);
    expect(screen.getByText('O+')).toBeInTheDocument();
  });
});
