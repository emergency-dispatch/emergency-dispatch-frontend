import React, { useEffect, useMemo, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import { MapMarker } from '../livemap/MapMarker';
import { createBaseMapStyle } from '../livemap/MapLayerToggle';
import {
  glowIncidentMarkerHtml,
  glowStationMarkerHtml,
  legendIncidentIconHtml,
  legendStationIconHtml,
  legendVehicleIconHtml,
  vehicle3dMarkerHtml,
} from '../livemap/glowMarkers';
import { MAPBOX_ACCESS_TOKEN } from '../../../services/mapboxService';
import type { IncidentCategory, SeverityLevel } from '../../../types/incident';
import type { DispatchVehicleType, VehicleStatus } from '../../../types/vehicle';
import { useTranslation } from '../../../i18n';

// Ghim tổ gợi ý dùng màu "Sẵn sàng" của Live Map: tổ được gợi ý luôn là xe đang sẵn sàng.
const SINGLE_POINT_ZOOM = 14;
const MAX_FIT_ZOOM = 15;
// Xe cách trạm dưới ngần này (độ ~ 150 m) coi như đang đậu tại trạm → xếp vào bãi dưới nhà trạm như Live Map.
const PARKED_THRESHOLD_DEG = 0.0015;
// Bãi xe dưới nhà trạm — cùng số đo với Live Map (LiveMapView `LOT_*`): 4 xe một hàng, cách 28px, hàng cách 44px,
// hàng đầu cách tâm trạm 40px.
const LOT_PER_ROW = 4;
const LOT_SPACING_PX = 28;
const LOT_ROW_SPACING_PX = 44;
const LOT_TOP_PX = 40;
// Nửa chiều dọc xe 3D (48px) — chừa thêm khi tính lề đáy cho bãi xe.
const VEHICLE_HALF_PX = 24;
// Nhiều tổ ngoài đường trùng một tọa độ → xếp ngang.
const STACK_SPACING_PX = 28;

export interface MiniMapCandidate {
  vehicleId: string;
  lat: number;
  lng: number;
  stationId: string;
  /** Thứ hạng trong danh sách gợi ý (1, 2, 3…) — thứ tự xếp trong bãi xe của trạm. */
  rank: number;
  /** Hình xe (cùng bộ icon Live Map); xe trạm khác không có trong store → nhóm cứu hộ chung. */
  type: DispatchVehicleType;
}

export interface MiniMapAssigned {
  vehicleId: string;
  lat: number;
  lng: number;
  type: DispatchVehicleType;
  status: VehicleStatus;
  stationId: string;
  heading: number;
}

export interface MiniMapStation {
  id: string;
  lat: number;
  lng: number;
}

interface DispatchMiniMapProps {
  incident: {
    lat: number;
    lng: number;
    category: IncidentCategory;
    severity: SeverityLevel;
    responsibleStationId?: string | null;
  };
  candidates: MiniMapCandidate[];
  assigned: MiniMapAssigned[];
  stations: MiniMapStation[];
  /** Tổ đang được rê chuột / chọn ở danh sách → ghim phóng to. */
  highlightedVehicleId: string | null;
  /** Bấm ghim tổ → tô sáng dòng tương ứng trong danh sách. */
  onSelectCandidate: (vehicleId: string) => void;
}

type LatLng = { lat: number; lng: number };
const isValid = (p: LatLng) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0);
const isNear = (a: LatLng, b: LatLng) =>
  Math.abs(a.lat - b.lat) < PARKED_THRESHOLD_DEG && Math.abs(a.lng - b.lng) < PARKED_THRESHOLD_DEG;

/** Icon chú thích, cùng bộ với Live Map (HTML do code tự sinh từ SVG trong assets). */
const LegendIcon: React.FC<{ html: string }> = ({ html }) => (
  <span className="shrink-0 inline-flex" aria-hidden dangerouslySetInnerHTML={{ __html: html }} />
);

/** Chỗ trong bãi theo thứ tự xe (giống `lotOffsets` của Live Map). */
function lotOffset(index: number, count: number): [number, number] {
  const columns = Math.min(LOT_PER_ROW, count);
  const col = index % LOT_PER_ROW;
  const row = Math.floor(index / LOT_PER_ROW);
  return [Math.round((col - (columns - 1) / 2) * LOT_SPACING_PX), LOT_TOP_PX + row * LOT_ROW_SPACING_PX];
}

/**
 * Bản đồ nhỏ ở bước "Điều xe" (Hàng đợi) — chỉ để nhìn sơ qua khoảng cách: nền bản đồ đường như Live Map, không tương tác,
 * tự thu phóng vừa hiện trường + trạm của các tổ gợi ý + xe đã giao. Tổ đậu tại trạm xếp hàng dưới nhà trạm.
 * Marker cùng bộ với Live Map (glowMarkers); tổ gợi ý giữ ghim số vì số là thứ hạng trong danh sách.
 */
export const DispatchMiniMap: React.FC<DispatchMiniMapProps> = ({
  incident,
  candidates,
  assigned,
  stations,
  highlightedVehicleId,
  onSelectCandidate,
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<mapboxgl.Map | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !MAPBOX_ACCESS_TOKEN || !isValid(incident)) return;
    mapboxgl.accessToken = MAPBOX_ACCESS_TOKEN;
    const instance = new mapboxgl.Map({
      container,
      style: createBaseMapStyle('light'),
      center: [incident.lng, incident.lat],
      zoom: SINGLE_POINT_ZOOM,
      // Chỉ để xem: không kéo, không cuộn zoom, không xoay.
      interactive: false,
      attributionControl: false,
    });
    instance.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
    instance.on('error', (e) => console.warn('Dispatch mini map notice:', e?.error?.message || e));
    const resizeObserver = new ResizeObserver(() => instance.resize());
    resizeObserver.observe(container);
    setMap(instance);
    return () => {
      resizeObserver.disconnect();
      instance.remove();
      setMap(null);
    };
    // Bản đồ tạo một lần cho mỗi drawer; vị trí sự cố không đổi trong lúc điều xe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stationsById = useMemo(() => new Map(stations.filter(isValid).map((s) => [s.id, s])), [stations]);

  // Bãi xe của từng trạm (giống Live Map): tổ gợi ý theo thứ hạng, rồi tới xe đã giao còn đậu ở trạm. Tổ đang ngoài
  // đường → vị trí GPS (trùng tọa độ thì xếp ngang).
  const lots = useMemo(() => {
    const byStation = new Map<string, string[]>();
    const push = (stationId: string, id: string) => byStation.set(stationId, [...(byStation.get(stationId) ?? []), id]);
    [...candidates]
      .filter(isValid)
      .sort((a, b) => a.rank - b.rank)
      .forEach((c) => {
        const station = stationsById.get(c.stationId);
        if (station && isNear(station, c)) push(c.stationId, c.vehicleId);
      });
    assigned.filter(isValid).forEach((v) => {
      const station = stationsById.get(v.stationId);
      if (station && isNear(station, v)) push(v.stationId, v.vehicleId);
    });
    const offsets = new Map<string, [number, number]>();
    byStation.forEach((ids) => ids.forEach((id, index) => offsets.set(id, lotOffset(index, ids.length))));
    return offsets;
  }, [candidates, assigned, stationsById]);

  const placedCandidates = useMemo(() => {
    const valid = candidates.filter(isValid);
    const onRoad = new Map<string, string[]>();
    valid.forEach((c) => {
      if (lots.has(c.vehicleId)) return;
      const key = `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`;
      onRoad.set(key, [...(onRoad.get(key) ?? []), c.vehicleId]);
    });
    const roadOffset = new Map<string, [number, number]>();
    onRoad.forEach((ids) =>
      ids.forEach((id, k) => roadOffset.set(id, [Math.round((k - (ids.length - 1) / 2) * STACK_SPACING_PX), 0]))
    );
    return valid.map((c) => {
      const lot = lots.get(c.vehicleId);
      const station = lot ? stationsById.get(c.stationId) : undefined;
      return {
        ...c,
        anchor: station ? { lat: station.lat, lng: station.lng } : { lat: c.lat, lng: c.lng },
        offset: lot ?? roadOffset.get(c.vehicleId) ?? ([0, 0] as [number, number]),
      };
    });
  }, [candidates, lots, stationsById]);

  // Trạm cần vẽ: trạm của các tổ gợi ý + trạm phụ trách sự cố.
  const visibleStations = useMemo(() => {
    const ids = new Set(candidates.map((c) => c.stationId));
    if (incident.responsibleStationId) ids.add(incident.responsibleStationId);
    return [...ids].flatMap((id) => {
      const s = stationsById.get(id);
      return s ? [s] : [];
    });
  }, [candidates, incident.responsibleStationId, stationsById]);

  // Xe đã giao: còn đậu ở trạm → chỗ trong bãi, đầu xe hướng lên; đang ngoài đường → vị trí GPS, xoay theo hướng chạy.
  const placedAssigned = useMemo(
    () =>
      assigned.filter(isValid).map((v) => {
        const offset = lots.get(v.vehicleId);
        const station = offset ? stationsById.get(v.stationId) : undefined;
        return station ? { ...v, lat: station.lat, lng: station.lng, offset } : { ...v, offset: undefined };
      }),
    [assigned, lots, stationsById]
  );
  // Bãi xe nằm dưới / hai bên nhà trạm → chừa lề đáy + hai bên khi thu phóng.
  const lotDepth = Math.max(0, ...[...lots.values()].map(([, y]) => y + VEHICLE_HALF_PX));
  const lotReach = Math.max(0, ...[...lots.values()].map(([x]) => Math.abs(x) + VEHICLE_HALF_PX));

  // Trạm của xe đã giao cũng phải hiện (xe đứng cạnh trạm).
  const shownStations = useMemo(() => {
    const shown = new Map(visibleStations.map((s) => [s.id, s] as const));
    for (const v of placedAssigned) {
      const station = v.offset ? stationsById.get(v.stationId) : undefined;
      if (station) shown.set(station.id, station);
    }
    return [...shown.values()];
  }, [visibleStations, placedAssigned, stationsById]);

  // Khung nhìn bao trọn hiện trường + trạm + tổ + xe đã giao; chỉ tính lại khi tập điểm đổi.
  const points: LatLng[] = [...shownStations, ...placedCandidates.map((c) => c.anchor), ...placedAssigned];
  const boundsKey = points
    .map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`)
    .sort()
    .concat(`${lotDepth}:${lotReach}`)
    .join('|');
  useEffect(() => {
    if (!map) return;
    if (points.length === 0) {
      map.jumpTo({ center: [incident.lng, incident.lat], zoom: SINGLE_POINT_ZOOM });
      return;
    }
    const bounds = new mapboxgl.LngLatBounds([incident.lng, incident.lat], [incident.lng, incident.lat]);
    points.forEach((p) => bounds.extend([p.lng, p.lat]));
    // Đáy chừa chỗ cho bãi xe dưới nhà trạm, hai bên cho xe ngoài cùng của hàng.
    const side = Math.min(100, Math.max(40, lotReach + 8));
    map.fitBounds(bounds, {
      padding: { top: 40, bottom: Math.min(130, Math.max(40, lotDepth + 8)), left: side, right: side },
      maxZoom: MAX_FIT_ZOOM,
      duration: 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, boundsKey]);

  if (!MAPBOX_ACCESS_TOKEN || !isValid(incident)) return null;

  return (
    <figure className="space-y-2">
      <div
        ref={containerRef}
        role="img"
        aria-label={t('incidents.dispatchStep.miniMap.alt')}
        className="aspect-[7/4] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
      />
      {map && (
        <>
          {shownStations.map((s) => (
            <MapMarker
              key={`station-${s.id}`}
              map={map}
              lat={s.lat}
              lng={s.lng}
              html={glowStationMarkerHtml(s.id === incident.responsibleStationId)}
              zIndex={1}
            />
          ))}
          {placedAssigned.map((v) => (
            <MapMarker
              key={`assigned-${v.vehicleId}`}
              map={map}
              lat={v.lat}
              lng={v.lng}
              offset={v.offset}
              rotation={v.offset ? 0 : v.heading}
              rotationAlignment={v.offset ? 'viewport' : 'map'}
              html={vehicle3dMarkerHtml(v.type, v.status, false)}
              zIndex={2}
            />
          ))}
          {placedCandidates.map((c) => {
            const highlighted = c.vehicleId === highlightedVehicleId;
            return (
              <MapMarker
                key={`candidate-${c.vehicleId}`}
                map={map}
                lat={c.anchor.lat}
                lng={c.anchor.lng}
                offset={c.offset}
                html={vehicle3dMarkerHtml(c.type, 'available', highlighted)}
                zIndex={highlighted ? 5 : 3}
                onClick={() => onSelectCandidate(c.vehicleId)}
              />
            );
          })}
          <MapMarker
            map={map}
            lat={incident.lat}
            lng={incident.lng}
            html={glowIncidentMarkerHtml(incident.category, incident.severity, true)}
            zIndex={4}
          />
        </>
      )}
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <LegendIcon html={legendIncidentIconHtml(incident.category, 16)} />
          {t('incidents.dispatchStep.miniMap.incident')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <LegendIcon html={legendStationIconHtml(shownStations.some((s) => s.id === incident.responsibleStationId), 20)} />
          {t('incidents.dispatchStep.miniMap.station')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <LegendIcon html={legendVehicleIconHtml(placedCandidates[0]?.type ?? 'fire_truck', 22)} />
          {t('incidents.dispatchStep.miniMap.candidate')}
        </span>
        {placedAssigned.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <LegendIcon html={legendVehicleIconHtml(placedAssigned[0].type, 22)} />
            {t('incidents.dispatchStep.miniMap.assigned')}
          </span>
        )}
        <span className="ml-auto text-slate-400">{t('incidents.dispatchStep.miniMap.hint')}</span>
      </figcaption>
    </figure>
  );
};
