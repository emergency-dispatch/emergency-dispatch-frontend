import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseTrafficSection } from '@/components/operator/livemap/CaseTrafficSection';
import { AiWorkingMarkers } from '@/components/operator/livemap/AiWorkingMarkers';
import { IncidentCodeChip } from '@/components/operator/incidents/IncidentCodeChip';
import { useAiHandedBack } from '@/components/operator/incidents/aiHandedBack';
import { ToastHost } from '@/components/admin/common/ToastHost';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { FakeMap } from '../../../setup/mapboxGlMock';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { makeIncident } from '../../../setup/fixtures';
import { expectToast, t } from '../../../setup/render';
import type { TrafficJamReport } from '@/types/incident';

vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));

const jam = (o: Partial<TrafficJamReport> = {}): TrafficJamReport => ({
  id: 'j1',
  area: 'Đường D1',
  lat: 10.9,
  lng: 106.9,
  note: '',
  reportedAt: '',
  mediaUrl: null,
  status: 'active',
  congestionLevel: 'Severe',
  expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  responsibleStationId: 'st-1',
  responsibleStationName: 'Trạm 1',
  assignedUnitId: null,
  assignedUnitPlate: null,
  assignedAt: null,
  escalatedAt: null,
  ...o,
});

const renderSection = (incident = makeIncident({ status: 'approved' })) =>
  render(
    <AuthContext.Provider value={{ user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType}>
      <CaseTrafficSection incident={incident} />
    </AuthContext.Provider>,
  );

const confirmedJam = { status: 'Confirmed' as const, evidence: null, reviewed: true, verifiedAt: null, verifiedByUserId: 'op1' };

beforeEach(() => {
  vi.clearAllMocks();
  FakeMap.instances.length = 0;
  mockStore.current = makeDispatchStore();
});

describe('CaseTrafficSection (Chi tiết ca → Phân luồng ùn tắc)', () => {
  it('ca không ùn tắc, không có điểm gần → ẩn', () => {
    const { container } = renderSection();
    expect(container).toBeEmptyDOMElement();
  });

  it('điểm ùn tắc của ca nhận theo mã SC trong mô tả (điểm tạo lúc duyệt), dù ở xa', async () => {
    mockStore.current = makeDispatchStore({ trafficJams: [jam({ note: 'Ùn tắc tại sự cố SC-261201-0001 · Cháy kho hàng' })] });
    renderSection();
    const toggle = screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.caseSection.title')) });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent(t('liveMap.traffic.statusActive'));
    await userEvent.click(toggle);
    expect(screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.assign')) })).toBeInTheDocument();
  });

  it('điểm sát vị trí sự cố (≤ 60 m) → của ca; đã giao xe → tóm tắt biển số; giao xe qua store', async () => {
    const incident = makeIncident({ status: 'approved', code: '', lat: 10.84, lng: 106.8 });
    mockStore.current = makeDispatchStore({
      trafficJams: [jam({ id: 'far', lat: 10.85 }), jam({ id: 'near', lat: 10.8403, lng: 106.8 })],
      trafficAssignableUnits: [{ id: 'p1', plateNumber: '51P-001', unitType: 'PolicePatrol' } as never],
    });
    renderSection(incident);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.caseSection.title')) }));
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.assign')) }));
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.confirmAssign')) }));
    expect(mockStore.current.assignTrafficJam).toHaveBeenCalledWith('near', 'p1', undefined);
  });

  it('đã giao xe → dòng tóm tắt "Xe … đang giải tỏa"', () => {
    mockStore.current = makeDispatchStore({ trafficJams: [jam({ note: 'SC-261201-0001', status: 'assigned', assignedUnitPlate: '51P-001' })] });
    renderSection();
    expect(screen.getByText(t('liveMap.traffic.caseSection.summaryAssigned', { plate: '51P-001' }))).toBeInTheDocument();
  });

  it('ca xác nhận ùn tắc mà chưa có điểm → nút tạo; lỗi hiện dưới nút', async () => {
    vi.mocked(mockStore.current.createTrafficHotspotForIncident).mockResolvedValueOnce({ ok: false, message: 'Ngoài khu vực' });
    renderSection(makeIncident({ status: 'approved', trafficJam: confirmedJam }));
    const toggle = screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.caseSection.title')) });
    expect(toggle).toHaveTextContent(t('liveMap.traffic.caseSection.summaryNoPoint'));
    await userEvent.click(toggle);
    expect(screen.getByText(t('liveMap.traffic.caseSection.noPoint'))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.traffic.caseSection.create') }));
    expect(mockStore.current.createTrafficHotspotForIncident).toHaveBeenCalledWith('inc-1');
    expect(await screen.findByText('Ngoài khu vực')).toBeInTheDocument();
  });

  it('ca đã hoàn tất, chưa có điểm → không cho tạo', async () => {
    renderSection(makeIncident({ status: 'completed', trafficJam: confirmedJam }));
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('liveMap.traffic.caseSection.title')) }));
    expect(screen.getByText(t('liveMap.traffic.caseSection.closed'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('liveMap.traffic.caseSection.create') })).not.toBeInTheDocument();
  });
});

describe('AiWorkingMarkers (§31.E)', () => {
  it('chỉ vẽ ca AI đang phân tích / điều phối khi tự điều phối bật; ca cần người không vẽ', () => {
    mockStore.current = makeDispatchStore({
      autoDispatchSettings: { enabled: true, minConfidence: 0.9 },
      incidents: [
        makeIncident({ id: 'ai', aiPending: true, lat: 10.85, lng: 106.81 }),
        makeIncident({ id: 'low', confidenceScore: 40, confidenceMeasured: true }),
        makeIncident({ id: 'done', status: 'approved' }),
      ],
    });
    const map = new FakeMap({ container: document.createElement('div') });
    const { rerender } = render(
      <MemoryRouter>
        <AiWorkingMarkers map={map as never} />
      </MemoryRouter>,
    );
    expect(map.container.children).toHaveLength(1);
    // Tắt tự điều phối → mọi ca chờ do người xử lý, không còn marker AI.
    mockStore.current = makeDispatchStore({ ...mockStore.current, autoDispatchSettings: { enabled: false, minConfidence: 0.9 } });
    rerender(
      <MemoryRouter>
        <AiWorkingMarkers map={map as never} />
      </MemoryRouter>,
    );
    expect(map.container.children).toHaveLength(0);
  });
});

describe('IncidentCodeChip', () => {
  it('không có mã (backend cũ) → không hiện', () => {
    const { container } = render(<IncidentCodeChip code="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('bấm → sao chép mã (clipboard), toast, không lan ra thẻ cha', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    const onParent = vi.fn();
    render(
      <>
        <div onClick={onParent}>
          <IncidentCodeChip code="SC-261201-0001" />
        </div>
        <ToastHost />
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: new RegExp('SC-261201-0001') }));
    expect(writeText).toHaveBeenCalledWith('SC-261201-0001');
    expect(onParent).not.toHaveBeenCalled();
    await expectToast(t('incidents.code.copied', { code: 'SC-261201-0001' }));
    expect(screen.getByRole('button', { name: new RegExp('SC-261201-0001') })).toHaveAttribute('title', t('incidents.code.copiedShort'));
  });

  it('trang http + IP LAN (không có clipboard API) → dùng execCommand("copy")', async () => {
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    render(<IncidentCodeChip code="SC-1" />);
    await userEvent.click(screen.getByRole('button'));
    expect(execCommand).toHaveBeenCalledWith('copy');
  });
});

describe('useAiHandedBack', () => {
  it('ca AI đã điều, không còn tổ nào (tổ từ chối / không nhận lệnh) → về tay Operator', () => {
    mockStore.current = makeDispatchStore({
      assignmentsByIncident: new Map([
        ['back', [{ id: 'a1', status: 'Rejected' } as never]],
        ['cancelled', [{ id: 'a2', status: 'Cancelled' } as never]],
      ]),
    });
    const { result } = renderHook(() => useAiHandedBack());
    const base = { status: 'approved' as const, assignedVehicleIds: [], reportedVehicleIds: [], autoDispatch: { state: 'Dispatched' as const, note: null, suspectedDuplicateOfId: null, partial: false } };
    expect(result.current({ id: 'back', ...base })).toBe(true);
    // Operator tự thu hồi (Cancelled) — không phải AI giao hụt.
    expect(result.current({ id: 'cancelled', ...base })).toBe(false);
    // Còn tổ đang làm / không phải ca AI điều / đã hoàn tất → không.
    expect(result.current({ id: 'back', ...base, assignedVehicleIds: ['v1'] })).toBe(false);
    expect(result.current({ id: 'back', ...base, autoDispatch: null })).toBe(false);
    expect(result.current({ id: 'back', ...base, status: 'completed' })).toBe(false);
  });
});
