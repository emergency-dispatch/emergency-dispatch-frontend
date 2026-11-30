import { useCallback } from 'react';
import { useDispatchStore } from '../../../context/DispatchContext';
import type { Incident } from '../../../types/incident';

export type AiHandedBackIncident = Pick<
  Incident,
  'id' | 'autoDispatch' | 'status' | 'assignedVehicleIds' | 'reportedVehicleIds'
>;

/**
 * Ca AI đã tự điều nhưng đã về tay Operator: không còn tổ nào đang làm (tổ không nhận lệnh → hệ thống tự rút / tổ từ chối),
 * chưa tổ nào nghiệm thu. Backend trả ca về Verified (hoặc giữ Escalated) và AI không điều lại (AutoDispatchService chấm một
 * lần) → Operator phải giao tổ khác. Dùng chung banner AI, nhãn danh sách và tab "AI đã điều phối".
 */
export function useAiHandedBack(): (incident: AiHandedBackIncident) => boolean {
  const { assignmentsByIncident } = useDispatchStore();
  return useCallback(
    (incident) =>
      incident.autoDispatch?.state === 'Dispatched' &&
      incident.status === 'approved' &&
      incident.reportedVehicleIds.length === 0 &&
      incident.assignedVehicleIds.length === 0 &&
      (assignmentsByIncident.get(incident.id) ?? []).some((a) => a.status === 'Rejected'),
    [assignmentsByIncident]
  );
}
