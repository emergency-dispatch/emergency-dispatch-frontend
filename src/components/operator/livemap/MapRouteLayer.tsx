import { useEffect } from 'react';
import type mapboxgl from 'mapbox-gl';
import type { GeoJSONSource } from 'mapbox-gl';
import { routeColorFor } from '../../../data/liveMapMeta';
import type { DispatchRoute } from '../../../hooks/useDispatchRoutes';
import type { VehiclePlacement } from './LiveMapView';

const SOURCE_ID = 'dispatch-routes';
const LINE_LAYER_ID = 'dispatch-routes-line';
const CASING_LAYER_ID = 'dispatch-routes-casing';
// Tuyến ước lượng (máy chủ chỉ đường lỗi → chỉ là đoạn thẳng) vẽ nét đứt ở lớp riêng: line-dasharray không đổi theo feature.
const DASHED_LAYER_ID = 'dispatch-routes-dashed';

/**
 * Tọa độ đúng chỗ marker xe đang hiện. Xe đậu được dời theo pixel dưới ghim trạm → đổi pixel đó ra tọa độ ở mức
 * zoom hiện tại để đường đi bắt đầu từ chính chiếc xe, không phải từ mũi ghim trạm.
 */
function markerCoordinate(map: mapboxgl.Map, place: VehiclePlacement): [number, number] | null {
  if (!Number.isFinite(place.lng) || !Number.isFinite(place.lat)) return null;
  if (!place.offset || !Number.isFinite(place.offset[0]) || !Number.isFinite(place.offset[1])) {
    return [place.lng, place.lat];
  }
  try {
    const point = map.project([place.lng, place.lat]);
    const at = map.unproject([point.x + place.offset[0], point.y + place.offset[1]]);
    return Number.isFinite(at.lng) && Number.isFinite(at.lat) ? [at.lng, at.lat] : [place.lng, place.lat];
  } catch {
    return [place.lng, place.lat];
  }
}

// Nhiều tuyến đi chung một đoạn đường thì đè nhau → dời mỗi tuyến sang ngang thành các nét song song (line-offset, pixel).
const ROUTE_GAP_PX = 4.5;
// Nhiều tuyến: nét mảnh lại để bó song song không quá dày; viền trắng lót phía dưới tạo khe giữa các nét.
const WIDTH = { single: 4.5, singleSelected: 6, multi: 3.5, multiSelected: 5 };
const CASING_WIDTH = { single: 7, singleSelected: 9, multi: 6.5, multiSelected: 8 };

const lineWidth = (multi: boolean, selected: boolean) =>
  multi ? (selected ? WIDTH.multiSelected : WIDTH.multi) : selected ? WIDTH.singleSelected : WIDTH.single;
const casingWidth = (multi: boolean, selected: boolean) =>
  multi
    ? selected
      ? CASING_WIDTH.multiSelected
      : CASING_WIDTH.multi
    : selected
      ? CASING_WIDTH.singleSelected
      : CASING_WIDTH.single;

const toFeatureCollection = (
  map: mapboxgl.Map,
  routes: DispatchRoute[],
  placements: Map<string, VehiclePlacement>,
  selectedVehicleId: string | null,
  focusVehicleIds: ReadonlySet<string> | null
) => {
  // Thứ tự "làn" theo mã xe (ổn định giữa các lần tải lại); 1 tuyến thì không dời.
  const lanes = [...new Set(routes.map((r) => r.vehicleId))].sort();
  const multi = lanes.length > 1;
  return {
    type: 'FeatureCollection' as const,
    features: routes.flatMap((route) => {
      const place = placements.get(route.vehicleId);
      const cleanCoords = route.coordinates.filter(
        (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])
      );
      if (cleanCoords.length < 2) return [];
      // Chỉ nối từ marker xe khi marker nằm gần đầu tuyến (bù độ dời bãi đậu); tránh kẻ thẳng băng qua bản đồ nếu lệch tọa độ.
      const nearStart =
        place &&
        Math.abs(place.lng - cleanCoords[0][0]) <= 0.005 &&
        Math.abs(place.lat - cleanCoords[0][1]) <= 0.005;
      const startCoord = nearStart ? markerCoordinate(map, place) : null;
      const coordinates = startCoord ? [startCoord, ...cleanCoords] : cleanCoords;
      const isSelected = route.vehicleId === selectedVehicleId;
      // Chọn xe → mờ tuyến xe khác; chưa chọn xe mà đang mở một ca → mờ tuyến của ca khác.
      const dimmed = selectedVehicleId !== null ? !isSelected : !!focusVehicleIds && !focusVehicleIds.has(route.vehicleId);
      return [{
        type: 'Feature' as const,
        properties: {
          color: routeColorFor(route.vehicleId),
          selected: isSelected,
          dimmed,
          offset: multi ? (lanes.indexOf(route.vehicleId) - (lanes.length - 1) / 2) * ROUTE_GAP_PX : 0,
          width: lineWidth(multi, isSelected),
          casingWidth: casingWidth(multi, isSelected),
          // Xe đang chọn vẽ trên cùng.
          sortKey: isSelected ? 1 : 0,
          approximate: route.approximate,
        },
        geometry: { type: 'LineString' as const, coordinates },
      }];
    }),
  };
};

interface MapRouteLayerProps {
  map: mapboxgl.Map;
  routes: DispatchRoute[];
  /** Vị trí marker xe — để đường bắt đầu đúng tại chiếc xe được giao. */
  placements: Map<string, VehiclePlacement>;
  selectedVehicleId: string | null;
  /** Xe của ca đang mở (Theo dõi ca → Chi tiết ca); null = không mở ca nào. */
  focusVehicleIds?: ReadonlySet<string> | null;
}

/**
 * Lộ trình xe → hiện trường, vẽ bằng lớp GeoJSON nằm dưới các marker (marker là phần tử DOM).
 * Mỗi xe một màu cố định (`routeColorFor`; trạng thái xe đã có chấm màu trên marker); xe đang chọn tô đậm, tuyến không thuộc
 * xe / ca đang chọn làm mờ. Bản đồ đổi lớp nền chỉ bật/tắt layer nên lớp này giữ nguyên.
 */
export const MapRouteLayer: React.FC<MapRouteLayerProps> = ({
  map,
  routes,
  placements,
  selectedVehicleId,
  focusVehicleIds = null,
}) => {
  useEffect(() => {
    const ensureLayers = () => {
      if (map.getSource(SOURCE_ID)) return;
      map.addSource(SOURCE_ID, { type: 'geojson', data: toFeatureCollection(map, [], placements, null, null) });
      map.addLayer({
        id: CASING_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'sortKey'] },
        filter: ['!', ['get', 'approximate']],
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['get', 'casingWidth'],
          'line-offset': ['get', 'offset'],
          'line-opacity': 0.9,
        },
      });
      map.addLayer({
        id: LINE_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'sortKey'] },
        filter: ['!', ['get', 'approximate']],
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['get', 'width'],
          'line-offset': ['get', 'offset'],
          'line-opacity': ['case', ['get', 'selected'], 1, ['get', 'dimmed'], 0.4, 0.9],
        },
      });
      map.addLayer({
        id: DASHED_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'butt', 'line-sort-key': ['get', 'sortKey'] },
        filter: ['==', ['get', 'approximate'], true],
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['-', ['get', 'width'], 1],
          'line-offset': ['get', 'offset'],
          'line-opacity': ['case', ['get', 'selected'], 1, ['get', 'dimmed'], 0.4, 0.85],
          'line-dasharray': [2, 1.5],
        },
      });
    };

    const update = () => {
      ensureLayers();
      (map.getSource(SOURCE_ID) as GeoJSONSource).setData(toFeatureCollection(map, routes, placements, selectedVehicleId, focusVehicleIds));
    };
    // Độ dời pixel của xe đậu đổi ra tọa độ khác nhau theo mức zoom / góc xoay → tính lại điểm đầu khi các giá trị này đổi.
    const refreshStart = () => {
      if (map.getSource(SOURCE_ID)) update();
    };

    // isStyleLoaded() còn false trong lúc tile đang tải (kể cả sau sự kiện 'load') → đợi 'idle' (luôn bắn lại),
    // không đợi 'load' (chỉ bắn một lần, lỡ rồi thì đường đi không được vẽ tới lần làm mới sau).
    if (map.isStyleLoaded()) update();
    else map.once('idle', update);
    map.on('zoom', refreshStart);
    map.on('rotate', refreshStart);
    map.on('pitch', refreshStart);
    return () => {
      map.off('idle', update);
      map.off('zoom', refreshStart);
      map.off('rotate', refreshStart);
      map.off('pitch', refreshStart);
    };
  }, [map, routes, placements, selectedVehicleId, focusVehicleIds]);

  // Gỡ lớp khi rời Live Map (bản đồ bị hủy thì lớp cũng mất theo).
  useEffect(
    () => () => {
      try {
        if (map.getLayer(DASHED_LAYER_ID)) map.removeLayer(DASHED_LAYER_ID);
        if (map.getLayer(LINE_LAYER_ID)) map.removeLayer(LINE_LAYER_ID);
        if (map.getLayer(CASING_LAYER_ID)) map.removeLayer(CASING_LAYER_ID);
        if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
      } catch {
        // Bản đồ đã bị hủy (map.remove()) trước khi lớp này dọn dẹp — không còn gì để gỡ.
      }
    },
    [map]
  );

  return null;
};
