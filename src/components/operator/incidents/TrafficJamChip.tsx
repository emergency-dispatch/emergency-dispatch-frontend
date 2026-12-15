import React from 'react';
import { TrafficCone } from 'lucide-react';
import { TRAFFIC_JAM_STATUS_CLASS } from '../../../data/incidentMock';
import type { Incident } from '../../../types/incident';
import { useTranslation } from '../../../i18n';
import { legendTrafficJamIconHtml } from '../livemap/glowMarkers';

/** Chỉ báo ùn tắc khi cần Operator thẩm định (nghi ngờ / bất đồng) hoặc đã xác nhận; bác bỏ / chưa xác minh không hiện. */
export const TrafficJamChip: React.FC<{ incident: Incident }> = ({ incident }) => {
  const { t } = useTranslation();
  const status = incident.trafficJam?.status;
  const chip =
    status === 'Suspected'
      ? { label: t('incidents.row.trafficSuspected'), title: t('incidents.row.trafficNeedsReview') }
      : status === 'Disputed'
        ? { label: t('incidents.row.trafficDisputed'), title: t('incidents.row.trafficNeedsReview') }
        : status === 'Confirmed'
          ? { label: t('incidents.row.trafficConfirmed'), title: t('incidents.row.trafficConfirmedTitle') }
          : null;
  if (!chip || !status) return null;
  // Đã xác nhận: icon ùn tắc của bản đồ (thu nhỏ) trong viên thuốc nền cam nhạt — chip đỏ cũ trông như nhãn "Cháy nổ" cạnh bên;
  // bo tròn hẳn để khác chip vuông "Nghi ùn tắc" (hổ phách).
  if (status === 'Confirmed') {
    return (
      <span
        title={chip.title}
        className="inline-flex items-center gap-1 rounded-full bg-orange-50 ring-1 ring-orange-200 pl-0.5 pr-2 py-0.5 text-[10px] font-bold text-orange-800 shrink-0"
      >
        <span
          aria-hidden
          className="inline-block shrink-0"
          dangerouslySetInnerHTML={{ __html: legendTrafficJamIconHtml('active', 16) }}
        />
        {chip.label}
      </span>
    );
  }
  return (
    <span
      title={chip.title}
      className={`inline-flex items-center gap-1 px-1.5 py-px rounded border text-[10px] font-bold shrink-0 ${TRAFFIC_JAM_STATUS_CLASS[status]}`}
    >
      <TrafficCone className="w-3 h-3" />
      {chip.label}
    </span>
  );
};
