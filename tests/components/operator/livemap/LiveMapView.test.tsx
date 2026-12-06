import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveMapView } from '@/components/operator/livemap/LiveMapView';
import { MapLegend } from '@/components/operator/livemap/MapLegend';
import { MapLayerToggle, applyTileMode, baseLayerId, createBaseMapStyle } from '@/components/operator/livemap/MapLayerToggle';
import { circlePolygon } from '@/components/operator/livemap/MapServiceAreaLayer';
import { AuthContext, type AuthContextType } from '@/contexts/AuthContext';
import { useTeamByVehicle } from '@/hooks/useStationTeams';
import { makeDispatchStore, mockStore } from '../../../setup/dispatchStore';
import { FakeMap } from '../../../setup/mapboxGlMock';
import { makeIncident } from '../../../setup/fixtures';
import { t } from '../../../setup/render';
import { haversineDistanceKm } from '@/utils/serviceArea';
import type { Station, Vehicle } from '@/types/vehicle';
import type { StationTeam } from '@/types/stationTeam';

vi.mock('@/hooks/useStationTeams', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useStationTeams')>()),
  useTeamByVehicle: vi.fn(),
}));
vi.mock('@/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }));

const station = (o: Partial<Station>): Station => ({ id: 'st-1', name: 'Trạm 1', address: '', lat: 10.84, lng: 106.8, coverageRadiusKm: 5, vehicleIds: [], ...o });
const v = (o: Partial<Vehicle>): Vehicle =>
  ({ id: 'v', plate: 'X', type: 'fire_truck', unitType: 'FireTruck', status: 'available', unitStatus: 'Available', stationId: 'st-1', stationName: 'Trạm 1', incidentId: null, assignmentId: null, lat: 10.85, lng: 106.81, heading: 0, etaMinutes: null, hasLiveGps: false, lastUpdated: '', ...o }) as Vehicle;

const team = (id: string, vehicleIds: string[], o: Partial<StationTeam> = {}): StationTeam => ({ id, stationId: 'st-1', name: id, vehicleIds, vehiclePlates: [], members: [], functions: ['FireTruck'], canBeAssigned: true, ...o });
// Tổ theo xe: chỉ xe của tổ sẵn sàng mới đậu trong bãi trạm → mỗi xe Sẵn sàng của trạm mình có một tổ giao được.
const teamMap = (teams: StationTeam[]) => new Map(teams.flatMap((tm) => tm.vehicleIds.map((id) => [id, tm] as const)));
const READY_TEAMS = [team('t-parked', ['parked']), team('t-away', ['away']), team('t-far', ['far'])];

const baseProps = () => {
  const vehicles = [
    v({ id: 'moving', plate: '51A-1', status: 'en_route', incidentId: 'i1', hasLiveGps: true, etaMinutes: 3 }),
    // Xe Sẵn sàng đúng tại trạm → đậu trong bãi.
    v({ id: 'parked', plate: '51A-2', lat: 10.84, lng: 106.8 }),
    v({ id: 'acc', plate: '51A-3', status: 'accepted', incidentId: 'i1' }),
    // Xe trạm khác đang làm ca của trạm khác → không vẽ.
    v({ id: 'foreign', plate: '99H-1', status: 'en_route', incidentId: 'ix', stationId: 'st-2' }),
    // Xe trạm khác đi hỗ trợ ca của trạm mình → vẽ.
    v({ id: 'support', plate: '99H-2', status: 'en_route', incidentId: 'i1', stationId: 'st-2' }),
  ];
  const incidents = [makeIncident({ id: 'i1', status: 'approved', lat: 10.86, lng: 106.82 })];
  return {
    vehicles,
    selectedVehicleId: null as string | null,
    onSelectVehicle: vi.fn(),
    dispatchIncidents: incidents,
    selectedIncidentId: null as string | null,
    onSelectIncident: vi.fn(),
    stations: [station({}), station({ id: 'st-2', name: 'Trạm 2', lat: 10.9 })],
    trafficJams: [
      {
        id: 'j1',
        area: 'Ngã tư',
        lat: 10.87,
        lng: 106.83,
        note: 'Kẹt',
        reportedAt: '',
        mediaUrl: null,
        status: 'active' as const,
        congestionLevel: 'Severe' as const,
        expiresAt: '',
        responsibleStationId: 'st-1',
        responsibleStationName: 'Trạm 1',
        assignedUnitId: null,
        assignedUnitPlate: null,
        assignedAt: null,
        escalatedAt: null,
      },
    ],
    onResolveTrafficJam: vi.fn(),
    routes: [],
    vehiclesById: new Map(vehicles.map((x) => [x.id, x])),
    incidentsById: new Map(incidents.map((x) => [x.id, x])),
    serviceArea: { enabled: true, name: 'SHTP', centerLat: 10.84, centerLng: 106.8, radiusKm: 4.5 },
    pickLocation: null,
    nearbyIncidents: [],
  };
};

const renderMap = (props = baseProps()) =>
  render(
    <AuthContext.Provider value={{ user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType}>
      <LiveMapView {...(props as React.ComponentProps<typeof LiveMapView>)} />
    </AuthContext.Provider>,
  );

const lastMap = () => FakeMap.instances.slice(-1)[0]!;
const markers = () => [...lastMap().container.children].filter((el) => el.tagName === 'DIV');

beforeEach(() => {
  FakeMap.instances.length = 0;
  vi.mocked(useTeamByVehicle).mockReturnValue(teamMap(READY_TEAMS));
  // Store chứa sự cố của trạm mình (xe trạm khác chỉ vẽ khi đi hỗ trợ ca trong store).
  // (VehicleMarkers đọc trạm từ store để cảnh báo GPS lệch.)
  mockStore.current = makeDispatchStore({ incidents: baseProps().dispatchIncidents, stations: baseProps().stations });
});

describe('LiveMapView', () => {
  it('tạo bản đồ: trạm + ùn tắc + xe nhiệm vụ trạm mình / xe hỗ trợ ca mình + xe Sẵn sàng trong bãi + sự cố', () => {
    renderMap();
    expect(FakeMap.instances).toHaveLength(1);
    // 2 trạm + 1 ùn tắc + 4 xe (moving, acc, support, parked trong bãi ở zoom 14) + 1 sự cố; xe 'foreign' không vẽ.
    expect(markers()).toHaveLength(8);
    expect(lastMap().sources.size).toBeGreaterThan(0);
  });

  it('phóng xa (< zoom 12) → ẩn xe trong bãi, thay bằng nhãn "Sẵn sàng / tổng" dưới nhà trạm', () => {
    renderMap();
    const map = lastMap();
    map.zoom = 10;
    act(() => map.fire('zoom'));
    // 2 trạm + 1 ùn tắc + 3 xe nhiệm vụ + 1 sự cố + 1 nhãn bãi.
    expect(markers()).toHaveLength(8);
    expect(map.container.innerHTML).toContain(t('liveMap.map.lotLabel', { available: 1, total: 3 }));
  });

  it('xe Sẵn sàng lệch khỏi trạm (> 0,2 km) vẫn vẽ khi phóng xa; lệch > 10 km thêm dấu "!"', () => {
    const props = baseProps();
    const away = v({ id: 'away', plate: '51A-8', lat: 10.85, lng: 106.81 }); // ~1,5 km
    const far = v({ id: 'far', plate: '51A-9', lat: 11.0, lng: 106.8 }); // ~18 km
    const vehicles = [...props.vehicles, away, far];
    renderMap({ ...props, vehicles, vehiclesById: new Map(vehicles.map((x) => [x.id, x])) });
    const map = lastMap();
    map.zoom = 10;
    act(() => map.fire('zoom'));
    // 8 như trên + 2 xe lệch.
    expect(markers()).toHaveLength(10);
    expect(markers().filter((m) => m.innerHTML.includes('>!</span>'))).toHaveLength(1);
  });

  it('bãi trạm chỉ vẽ xe của tổ sẵn sàng: bỏ xe chưa có tổ (tổ vừa bị xóa), tổ không giao được, tổ đang bận xe khác', () => {
    const props = baseProps();
    const atStation = { lat: 10.84, lng: 106.8 };
    const vehicles = [
      ...props.vehicles,
      v({ id: 'noteam', plate: '51A-4', ...atStation }),
      v({ id: 'blocked', plate: '51A-5', ...atStation }),
      v({ id: 'busy2', plate: '51A-6', ...atStation }),
    ];
    vi.mocked(useTeamByVehicle).mockReturnValue(
      teamMap([
        ...READY_TEAMS,
        team('t-blocked', ['blocked'], { canBeAssigned: false }),
        // Tổ có xe 'moving' đang đi làm nhiệm vụ → xe còn lại của tổ vẫn Sẵn sàng ở backend nhưng tổ đang bận.
        team('t-busy', ['moving', 'busy2']),
      ])
    );
    renderMap({ ...props, vehicles, vehiclesById: new Map(vehicles.map((x) => [x.id, x])) });
    // Như ca đầu (8): chỉ 'parked' đậu trong bãi, ba xe mới không vẽ.
    expect(markers()).toHaveLength(8);
    const map = lastMap();
    map.zoom = 10;
    act(() => map.fire('zoom'));
    // Nhãn bãi: 1 xe của tổ sẵn sàng / 6 xe trạm mình.
    expect(map.container.innerHTML).toContain(t('liveMap.map.lotLabel', { available: 1, total: 6 }));
  });

  it('bấm marker sự cố → chọn sự cố', async () => {
    vi.useFakeTimers();
    const props = baseProps();
    renderMap(props);
    // Marker sự cố được thêm sau trạm / ùn tắc / xe → phần tử cuối.
    fireEvent.click(markers().slice(-1)[0]!);
    // onClick chạy sau setTimeout(0) (MapMarker); không runAllTimers vì có interval của useNow.
    await act(async () => {
      vi.advanceTimersByTime(10);
    });
    vi.useRealTimers();
    expect(props.onSelectIncident).toHaveBeenCalledWith('i1');
  });

  it('nút chỉ đường cần chọn xe; mở Google Maps tới sự cố', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { rerender } = renderMap();
    expect(screen.getByRole('button', { name: t('liveMap.map.directions') })).toBeDisabled();
    const props = { ...baseProps(), selectedVehicleId: 'moving' };
    rerender(
      <AuthContext.Provider value={{ user: { id: 'op1', stationId: 'st-1' } } as unknown as AuthContextType}>
        <LiveMapView {...(props as React.ComponentProps<typeof LiveMapView>)} />
      </AuthContext.Provider>,
    );
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.map.directions') }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining('destination=10.86,106.82'), '_blank', 'noopener,noreferrer');
    expect(lastMap().flyTo).toHaveBeenCalled();
  });

  it('không còn nút / lớp vòng bán kính trạm (backend chọn trạm theo quãng đường bộ); 2D/3D, định vị', async () => {
    renderMap();
    expect(screen.queryByRole('button', { name: t('liveMap.map.hideCoverage') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('liveMap.map.showCoverage') })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: t('liveMap.layers.view2d') }));
    expect(lastMap().easeTo).toHaveBeenCalledWith({ pitch: 0, duration: 600 });
    expect(screen.getByRole('button', { name: t('liveMap.layers.view3d') })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(screen.getByRole('button', { name: t('liveMap.map.recenter') }));
    expect(lastMap().fitBounds).toHaveBeenCalled();
  });

  it('chế độ chọn vị trí: bấm bản đồ → onPick', () => {
    const onPick = vi.fn();
    renderMap({ ...baseProps(), pickLocation: { position: null, onPick, flyKey: 0 } } as never);
    expect(screen.getByText(t('liveMap.create.pickHint'))).toBeInTheDocument();
    act(() => lastMap().fire('click', { lngLat: { lat: 10.845, lng: 106.805 }, originalEvent: { target: document.body } }));
    expect(onPick).toHaveBeenCalledWith({ lat: 10.845, lng: 106.805 });
  });

  it('unmount → xóa bản đồ', () => {
    const { unmount } = renderMap();
    const map = lastMap();
    unmount();
    expect(map.remove).toHaveBeenCalled();
  });
});

describe('MapLayerToggle / MapLegend / helpers', () => {
  it('đổi lớp nền', async () => {
    const onChange = vi.fn();
    render(<MapLayerToggle mode="satellite" onChange={onChange} />);
    const group = screen.getByRole('group', { name: t('liveMap.layers.toggle') });
    const buttons = group.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    await userEvent.click(buttons[1]);
    expect(onChange).toHaveBeenCalledWith('dark');
  });

  it('createBaseMapStyle / applyTileMode', () => {
    const style = createBaseMapStyle('dark');
    expect(style.layers.find((l) => l.id === baseLayerId('dark'))!.layout).toEqual({ visibility: 'visible' });
    expect(style.layers.find((l) => l.id === baseLayerId('light'))!.layout).toEqual({ visibility: 'none' });
    const map = { setLayoutProperty: vi.fn() };
    applyTileMode(map as never, 'light');
    expect(map.setLayoutProperty).toHaveBeenCalledWith('base-light', 'visibility', 'visible');
    expect(map.setLayoutProperty).toHaveBeenCalledWith('base-dark', 'visibility', 'none');
  });

  it('circlePolygon: các điểm cách tâm đúng bán kính, khép kín', () => {
    const pts = circlePolygon(10.84, 106.8, 4.5);
    expect(pts[0]).toEqual(pts.slice(-1)[0]);
    for (const [lng, lat] of pts) expect(haversineDistanceKm(10.84, 106.8, lat, lng)).toBeCloseTo(4.5, 2);
  });

  it('chú thích mở / thu gọn (nhớ lựa chọn)', async () => {
    mockStore.current = makeDispatchStore({ serviceArea: { enabled: true, name: 'SHTP', centerLat: 10.84, centerLng: 106.8, radiusKm: 4.5 } });
    render(<MapLegend />);
    expect(screen.getByText(t('liveMap.legend.serviceAreaRadius', { km: 4.5 }))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('liveMap.legend.collapse') }));
    expect(localStorage.getItem('resq.liveMap.legendCollapsed')).toBe('1');
    await userEvent.click(screen.getByText(t('liveMap.legend.open')));
    expect(screen.getByRole('button', { name: t('liveMap.legend.collapse') })).toBeInTheDocument();
  });

  it('chú thích khu vực theo đúng dạng đang vẽ: đa giác / vòng tròn / tắt thì ẩn', () => {
    const polygon = JSON.stringify({
      type: 'Polygon',
      coordinates: [[[106.79, 10.83], [106.81, 10.83], [106.81, 10.85], [106.79, 10.85], [106.79, 10.83]]],
    });
    mockStore.current = makeDispatchStore({
      serviceArea: { enabled: true, name: 'SHTP', centerLat: 0, centerLng: 0, radiusKm: 0, boundaryGeoJson: polygon } as never,
    });
    const { unmount } = render(<MapLegend />);
    // Mặc định mở (localStorage được xóa sau mỗi test).
    expect(screen.getByRole('button', { name: t('liveMap.legend.collapse') })).toBeInTheDocument();
    expect(screen.getByText(t('liveMap.legend.serviceArea'))).toBeInTheDocument();
    unmount();
    mockStore.current = makeDispatchStore({ serviceArea: { enabled: false, name: '', centerLat: 0, centerLng: 0, radiusKm: 4 } });
    render(<MapLegend />);
    expect(screen.queryByText(t('liveMap.legend.serviceArea'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('liveMap.legend.serviceAreaRadius', { km: 4 }))).not.toBeInTheDocument();
  });
});
