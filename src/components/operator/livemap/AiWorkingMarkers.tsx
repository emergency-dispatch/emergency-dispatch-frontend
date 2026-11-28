import React from 'react';
import type mapboxgl from 'mapbox-gl';
import { MapMarker } from './MapMarker';
import { glowAiWorkingMarkerHtml } from './glowMarkers';
import { TicketPanel } from '../AiLane';
import { aiProgressOf, useAiWorkingItems } from '../incidents/incomingTriage';

/** Trên sự cố đã duyệt (z 3), dưới xe đang chọn. */
const AI_MARKER_Z_INDEX = 4;

/**
 * §31.E: tin báo AI đang phân tích / điều phối, vẽ tại vị trí người báo (màu chàm; chưa rõ loại thì dấu "?") để Operator
 * thấy SOS mới nằm đâu so với xe / trạm trước khi AI xong. Chỉ để xem: popup giống bảng ở dải AI ("Xem ở Hàng đợi" /
 * "Mở ca"), thẩm định vẫn chỉ ở Hàng đợi. Tách khỏi LiveMapView vì đồng hồ chờ chạy mỗi giây — chỉ phần này vẽ lại.
 */
export const AiWorkingMarkers: React.FC<{ map: mapboxgl.Map }> = ({ map }) => {
  const { items, now } = useAiWorkingItems();
  return (
    <>
      {items.map((item) => {
        const { incident } = item;
        return (
          <MapMarker
            key={`ai-${incident.id}`}
            map={map}
            lat={incident.lat}
            lng={incident.lng}
            html={glowAiWorkingMarkerHtml(incident.category, aiProgressOf(item, now).phase)}
            zIndex={AI_MARKER_Z_INDEX}
            popupOffset={28}
          >
            <div className="w-[256px]">
              <TicketPanel item={item} now={now} embedded />
            </div>
          </MapMarker>
        );
      })}
    </>
  );
};
