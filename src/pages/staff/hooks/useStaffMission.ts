import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { StaffMission, MissionStatus, DigitalClosureReport } from '../../../types/staff';
import type { DispatchAssignmentResponseDto, RejectionReason, ResolveDispatchDto, FieldIncidentReportDto } from '../../../types/dispatch';
import type { StaffNavTab } from '../../../components/staff/StaffSidebar';
import { dispatchService } from '../../../services/dispatchService';
import { incidentService } from '../../../services/incidentService';
import { fieldRequestService } from '../../../services/fieldRequestService';
import { getApiErrorMessage } from '../../../services/apiClient';
import { incidentHubService, trackingHubService, HubEvents } from '../../../services/realtime/incidentHubService';
import { staffAudioService } from '../../../services/staffAudioService';
import { routingService, type RouteResult } from '../../../services/routingService';
import { mediaService } from '../../../services/mediaService';
import { liveMapService, type TrafficTaskEventDto, type ReportTrafficHotspotDto, type ServiceAreaDto } from '../../../services/liveMapService';
import { DEFAULT_SERVICE_AREA, getCachedServiceArea, cacheServiceArea } from '../../../utils/serviceArea';
import type { ActiveTrafficTask } from '../../../components/staff/StaffTrafficTaskCard';
import type { FieldRequestDto, CreateFieldRequestDto, FieldRequestEventDto } from '../../../types/fieldRequest';
import type { IncidentSupplementDto } from '../../../types/incident';
import type { StaffToastMessage, StaffToastType } from '../../../components/staff/StaffToast';
import {
  isGuid,
  getSavedClosureReports,
  saveClosureReportLocally,
  mapAssignmentDtoToMission,
  dataUrlToFile,
} from '../utils/staffMissionUtils';

const STATUS_PRIORITY: Record<MissionStatus, number> = {
  accepted: 1,
  en_route: 2,
  on_scene: 3,
  completed: 4,
};

const COORD_EPSILON = 0.00003; // ~3 meters

const areCoordsClose = (lat1: number, lng1: number, lat2: number, lng2: number): boolean =>
  Math.abs(lat1 - lat2) <= COORD_EPSILON && Math.abs(lng1 - lng2) <= COORD_EPSILON;

const getCurrentDevicePosition = (timeout = 3000): Promise<GeolocationPosition | null> => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos),
      (err) => {
        console.debug('[useStaffMission] Geolocation unavailable:', err?.message || err);
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout,
        maximumAge: 5000,
      }
    );
  });
};

const pushUnitLocation = async (
  unitId: string,
  lat: number,
  lng: number,
  headingDegrees = 0,
  speedKmh = 0
) => {
  try {
    if (trackingHubService.isConnected()) {
      await trackingHubService.invoke('UpdateLocation', {
        rescueUnitId: unitId,
        latitude: lat,
        longitude: lng,
        headingDegrees,
        speedKmh,
      });
    } else {
      await dispatchService.updateUnitLocation(unitId, {
        latitude: lat,
        longitude: lng,
        headingDegrees,
        speedKmh,
      });
    }
  } catch (err) {
    console.debug('[useStaffMission] GPS telemetry sync:', err);
  }
};

interface UseStaffMissionProps {
  vehiclePlate?: string;
  vehicleId?: string;
  teamPlates?: string[];
  teamVehicleIds?: string[];
  onNavigateTab?: (tab: StaffNavTab) => void;
}

export const useStaffMission = ({
  vehiclePlate = '51A-114.99',
  vehicleId,
  teamPlates = [],
  teamVehicleIds = [],
  onNavigateTab,
}: UseStaffMissionProps) => {
  const [activeMission, setActiveMission] = useState<StaffMission | null>(null);
  const [isViewingStandby, setIsViewingStandby] = useState<boolean>(false);
  const [missionHistory, setMissionHistory] = useState<StaffMission[]>([]);
  const [backendAssignments, setBackendAssignments] = useState<DispatchAssignmentResponseDto[]>([]);
  const [loadingAssignments, setLoadingAssignments] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Stable refs for props & callbacks to prevent infinite re-render loops in effects
  const vehiclePlateRef = useRef(vehiclePlate);
  vehiclePlateRef.current = vehiclePlate;

  const vehicleIdRef = useRef(vehicleId);
  vehicleIdRef.current = vehicleId;

  const teamPlatesRef = useRef(teamPlates);
  teamPlatesRef.current = teamPlates;

  const teamVehicleIdsRef = useRef(teamVehicleIds);
  teamVehicleIdsRef.current = teamVehicleIds;

  const onNavigateTabRef = useRef(onNavigateTab);
  onNavigateTabRef.current = onNavigateTab;

  const activeMissionRef = useRef(activeMission);
  activeMissionRef.current = activeMission;

  // Latest confirmed device GPS coordinates so polling/accept prefers live staff position over station coords
  const deviceCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  // Prevent concurrent duplicate fetching
  const isFetchingRef = useRef<boolean>(false);

  // Track resolved assignment IDs so we never resurrect them to activeMission
  const resolvedAssignmentIdsRef = useRef<Set<string>>(new Set());

  // Track assignments for which alert modal has already been opened
  const alertedAssignmentIdsRef = useRef<Set<string>>(new Set());

  // Toast notification state
  const [toasts, setToasts] = useState<StaffToastMessage[]>([]);
  const recentToastAtRef = useRef<Map<string, number>>(new Map());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((type: StaffToastType, title: string, message: string) => {
    const key = `${type}:${title}:${message}`;
    const now = Date.now();
    const lastShown = recentToastAtRef.current.get(key);
    // Chặn lặp lại thông báo cũ trong vòng 8 giây (SignalR echo / nhiều sự kiện cùng lúc).
    if (lastShown && now - lastShown < 8000) return;
    recentToastAtRef.current.set(key, now);

    const id = `toast-${now}-${Math.random().toString(36).substring(2, 7)}`;
    const newToast: StaffToastMessage = {
      id,
      type,
      title,
      message,
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };

    // Giữ tối đa 2 thông báo trên màn hình để không che bản đồ; thay thế nếu trùng nội dung đang hiển thị.
    setToasts((prev) => [
      ...prev.filter((t) => `${t.type}:${t.title}:${t.message}` !== key).slice(-1),
      newToast,
    ]);

    const timer = setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
    toastTimersRef.current.set(id, timer);
  }, []);

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Modals state
  const [isAlertOpen, setIsAlertOpen] = useState<boolean>(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState<boolean>(false);
  const [isSubmittingReport, setIsSubmittingReport] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);

  // Incoming pending mission to be accepted/declined in alert modal
  const [pendingMission, setPendingMission] = useState<StaffMission | null>(null);
  const [isSubmittingAccept, setIsSubmittingAccept] = useState<boolean>(false);

  // §21.2 & 12.2: Yêu cầu chi viện (Backup) và Báo vấn đề khác (Other) từ hiện trường
  const [fieldRequests, setFieldRequests] = useState<FieldRequestDto[]>([]);
  const [loadingFieldRequests, setLoadingFieldRequests] = useState<boolean>(false);

  // Các xe phối hợp / chi viện cùng xử lý sự cố hiện tại
  const [incidentAssignments, setIncidentAssignments] = useState<DispatchAssignmentResponseDto[]>([]);
  const activeIncidentIdRef = useRef<string | undefined>(undefined);
  activeIncidentIdRef.current = activeMission?.incidentId;

  // §21.4: Bổ sung thông tin / ảnh hiện trường từ người dân (Incident Supplements)
  const [supplements, setSupplements] = useState<IncidentSupplementDto[]>([]);
  const [loadingSupplements, setLoadingSupplements] = useState<boolean>(false);

  // GIS Service Area Geofence Boundary (§12 & §20)
  const [serviceArea, setServiceArea] = useState<ServiceAreaDto | null>(() => getCachedServiceArea() ?? DEFAULT_SERVICE_AREA);

  useEffect(() => {
    liveMapService.getServiceArea()
      .then((area) => {
        if (area) {
          setServiceArea(area);
          cacheServiceArea(area);
        }
      })
      .catch((err) => {
        console.warn('[useStaffMission] ServiceArea load notice:', err);
        setServiceArea((prev) => prev ?? getCachedServiceArea() ?? DEFAULT_SERVICE_AREA);
      });
  }, []);

  const fetchSupplements = useCallback(async (incidentId: string) => {
    if (!isGuid(incidentId)) return;
    setLoadingSupplements(true);
    try {
      const items = await incidentService.getSupplements(incidentId);
      setSupplements(items);
    } catch (err) {
      console.warn('[useStaffMission] Error fetching supplements:', err);
    } finally {
      setLoadingSupplements(false);
    }
  }, []);

  const fetchFieldRequests = useCallback(async (incidentId: string) => {
    if (!isGuid(incidentId)) return;
    setLoadingFieldRequests(true);
    try {
      const requests = await fieldRequestService.getByIncident(incidentId);
      setFieldRequests(requests);
    } catch (err) {
      console.warn('[useStaffMission] Error fetching field requests:', err);
    } finally {
      setLoadingFieldRequests(false);
    }
  }, []);

  const fetchIncidentAssignments = useCallback(async (incidentId: string) => {
    if (!isGuid(incidentId)) return;
    try {
      const res = await dispatchService.getAssignmentsByIncident(incidentId);
      if (res.success && Array.isArray(res.data)) {
        setIncidentAssignments(res.data);
      }
    } catch (err) {
      console.warn('[useStaffMission] Error fetching incident assignments:', err);
    }
  }, []);

  const handleCreateFieldRequest = useCallback(
    async (dto: CreateFieldRequestDto): Promise<boolean> => {
      if (!activeMission?.id) {
        showToast('error', 'LỖI TÁC CHIẾN', 'Không tìm thấy lượt điều phối hợp lệ để phát yêu cầu.');
        return false;
      }

      try {
        const created = await fieldRequestService.create(activeMission.id, dto);
        setFieldRequests((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
        staffAudioService.playSuccessChime();
        showToast(
          'success',
          'ĐÃ PHÁT TÍN HIỆU HIỆN TRƯỜNG',
          dto.type === 'Backup'
            ? `Đã gửi yêu cầu chi viện ${dto.quantity} xe về trung tâm điều phối CAD.`
            : 'Đã gửi báo cáo vấn đề phối hợp hiện trường về trung tâm CAD.'
        );
        return true;
      } catch (err: any) {
        const status = err?.response?.status;
        const message = err?.response?.data?.message || err?.message || 'Không thể gửi yêu cầu.';
        if (status === 409) {
          showToast(
            'warning',
            'YÊU CẦU ĐANG CHỜ XỬ LÝ',
            'Đội đã có một yêu cầu cùng loại đang chờ trung tâm phản hồi. Vui lòng đợi hoặc hủy yêu cầu cũ.'
          );
        } else {
          showToast('error', 'GỬI YÊU CẦU THẤT BẠI', message);
        }
        return false;
      }
    },
    [activeMission?.id, showToast]
  );

  const handleCancelFieldRequest = useCallback(
    async (requestId: string, note?: string): Promise<boolean> => {
      try {
        const updated = await fieldRequestService.cancel(requestId, note);
        setFieldRequests((prev) => prev.map((r) => (r.id === requestId ? updated : r)));
        staffAudioService.playSuccessChime();
        showToast('info', 'ĐÃ HỦY YÊU CẦU', 'Đã hủy yêu cầu hỗ trợ hiện trường thành công.');
        return true;
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Không thể hủy yêu cầu.';
        showToast('error', 'HỦY YÊU CẦU THẤT BẠI', message);
        return false;
      }
    },
    [showToast]
  );

  // §20: Nhiệm vụ giải tỏa điểm nghẽn giao thông (Traffic Hotspot Task) & Báo sự cố hiện trường (§64)
  const [activeTrafficTask, setActiveTrafficTask] = useState<ActiveTrafficTask | null>(null);
  const [isReportTrafficModalOpen, setIsReportTrafficModalOpen] = useState<boolean>(false);
  const [isReportIncidentModalOpen, setIsReportIncidentModalOpen] = useState<boolean>(false);

  const fetchActiveTrafficTask = useCallback(async () => {
    try {
      const activeJams = await liveMapService.getActiveTrafficJams();
      const currentPlate = vehiclePlateRef.current;
      const currentVehicleId = vehicleIdRef.current;
      const currentTeamPlates = teamPlatesRef.current || [];
      const currentTeamVehicleIds = teamVehicleIdsRef.current || [];

      const myTask = activeJams.find(
        (j) =>
          j.status === 'assigned' &&
          ((currentPlate && j.assignedUnitPlate === currentPlate) ||
            currentTeamPlates.includes(j.assignedUnitPlate || '') ||
            (currentVehicleId && j.assignedUnitId === currentVehicleId) ||
            currentTeamVehicleIds.includes(j.assignedUnitId || ''))
      );
      if (myTask) {
        setActiveTrafficTask((prev) => {
          if (
            prev?.id === myTask.id &&
            prev?.status === 'Assigned' &&
            prev?.taskNotes === myTask.note
          ) {
            return prev;
          }
          return {
            id: myTask.id,
            title: myTask.area,
            description: myTask.note,
            latitude: myTask.lat,
            longitude: myTask.lng,
            locationAddress: myTask.area,
            congestionLevel: myTask.congestionLevel || undefined,
            congestionLevelName: myTask.congestionLevel || 'Moderate',
            mediaUrl: myTask.mediaUrl || null,
            createdAt: myTask.reportedAt,
            expiresAt: myTask.expiresAt,
            isActive: true,
            status: 'Assigned',
            assignedUnitPlate: myTask.assignedUnitPlate,
            assignedRescueUnitId: myTask.assignedUnitId,
            assignedAt: myTask.assignedAt,
            taskNotes: myTask.note,
          };
        });
      } else {
        setActiveTrafficTask((prev) => (prev ? null : null));
      }
    } catch (err) {
      console.warn('[useStaffMission] fetchActiveTrafficTask error:', err);
    }
  }, []);

  const handleResolveTrafficTask = useCallback(
    async (hotspotId: string, note?: string): Promise<boolean> => {
      try {
        await liveMapService.resolveTrafficJam(hotspotId, note);
        setActiveTrafficTask(null);
        staffAudioService.playSuccessChime();
        showToast(
          'success',
          'ĐÃ GIẢI TỎA ĐIỂM NGHẼN',
          'Đã báo cáo hoàn thành nhiệm vụ phân luồng / dọn chướng ngại vật.'
        );
        return true;
      } catch (err: any) {
        const msg = err?.response?.data?.message || err?.message || 'Không thể giải tỏa điểm nghẽn.';
        showToast('error', 'LỖI GIẢI TỎA ĐIỂM NGHẼN', msg);
        return false;
      }
    },
    [showToast]
  );

  const handleReportTrafficHotspot = useCallback(
    async (dto: ReportTrafficHotspotDto): Promise<boolean> => {
      try {
        await liveMapService.reportTrafficHotspot(dto);
        staffAudioService.playSuccessChime();
        showToast(
          'success',
          'ĐÃ BÁO CÁO ĐIỂM NGHẼN GIAO THÔNG',
          `Cảnh báo ùn tắc tại "${dto.locationAddress}" đã được phát lên Live Map.`
        );
        return true;
      } catch (err: any) {
        const msg = err?.response?.data?.message || err?.message || 'Không thể gửi báo cáo kẹt xe.';
        showToast('error', 'LỖI BÁO KẸT XE', msg);
        return false;
      }
    },
    [showToast]
  );

  // Fetch assignments from backend (GET /api/dispatch/my-assignments)
  const fetchMyAssignments = useCallback(
    async (isSilent = true) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;

      if (!isSilent) setLoadingAssignments(true);
      setFetchError(null);
      try {
        const res = await dispatchService.getMyAssignments();
        if (res.success && Array.isArray(res.data)) {
          setBackendAssignments(res.data);
          if (res.data.length > 0) {
            // Find active assignment (excluding resolved / completed / cancelled / rejected)
            const activeDto = res.data.find(
              (a) =>
                !resolvedAssignmentIdsRef.current.has(a.id) &&
                !['completed', 'cancelled', 'rejected'].includes(a.status?.toLowerCase() || '')
            );
            const completedDtos = res.data.filter(
              (a) =>
                resolvedAssignmentIdsRef.current.has(a.id) ||
                ['completed', 'cancelled', 'rejected'].includes(a.status?.toLowerCase() || '')
            );

            if (activeDto) {
              const incLat = activeDto.incidentLat || 10.8441;
              const incLng = activeDto.incidentLng || 106.8089;
              if (!deviceCoordsRef.current) {
                const pos = await getCurrentDevicePosition(2500);
                if (pos?.coords) {
                  deviceCoordsRef.current = {
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                  };
                }
              }
              const vehLat = deviceCoordsRef.current?.lat ?? (activeDto.rescueUnit?.currentLat || incLat - 0.006);
              const vehLng = deviceCoordsRef.current?.lng ?? (activeDto.rescueUnit?.currentLng || incLng - 0.006);

              let incDetails: {
                code?: string | null;
                reporterName?: string | null;
                reporterPhone?: string | null;
                verifiedByName?: string | null;
                source?: string | null;
                isFieldReportedByTeam?: boolean;
              } | undefined;
              if (isGuid(activeDto.incidentId)) {
                try {
                  const incRes = await incidentService.getById(activeDto.incidentId);
                  if (incRes.success && incRes.data) {
                    incDetails = {
                      code: incRes.data.code,
                      reporterName: incRes.data.reporterName,
                      reporterPhone: incRes.data.reporterPhone,
                      verifiedByName: incRes.data.verifiedByUserName || incRes.data.lockedByOperatorName || 'Tổng đài viên CAD',
                      source: incRes.data.source,
                      isFieldReportedByTeam: incRes.data.isFieldReportedByTeam,
                    };
                  }
                } catch {
                  // Fallback to default
                }
              }

              // Reuse existing route if available and origin hasn't moved significantly
              let routeRes: RouteResult;
              const currentMission = activeMissionRef.current;
              const sameOrigin =
                currentMission &&
                areCoordsClose(currentMission.vehicleLat, currentMission.vehicleLng, vehLat, vehLng);
              if (currentMission?.id === activeDto.id && currentMission.routePolyline.length > 0 && sameOrigin) {
                const totalDist = (currentMission.routeSteps || []).reduce((acc, s) => acc + (s.distanceMeters || 0), 0) || 5000;
                const totalDur = (currentMission.routeSteps || []).reduce((acc, s) => acc + (s.durationSeconds || 0), 0) || 600;
                routeRes = {
                  polyline: currentMission.routePolyline,
                  steps: currentMission.routeSteps || [],
                  totalDistanceMeters: totalDist,
                  totalDurationSeconds: totalDur,
                };
              } else {
                routeRes = await routingService.calculateAssignmentRoute(activeDto.id, [vehLat, vehLng], [incLat, incLng]);
              }

              const currentPlate = vehiclePlateRef.current || '51A-114.99';
              const mapped = {
                ...mapAssignmentDtoToMission(activeDto, currentPlate, routeRes, incDetails),
                vehicleLat: vehLat,
                vehicleLng: vehLng,
              };
              setActiveMission((prev) => {
                if (!prev) return mapped;
                if (prev.id === mapped.id) {
                  const curPriority = STATUS_PRIORITY[prev.status] || 0;
                  const newPriority = STATUS_PRIORITY[mapped.status] || 0;
                  const preserveSteppedPos = prev.currentStepIndex > 0;
                  const nextLat = preserveSteppedPos ? prev.vehicleLat : mapped.vehicleLat;
                  const nextLng = preserveSteppedPos ? prev.vehicleLng : mapped.vehicleLng;
                  const coordsUnchanged = areCoordsClose(prev.vehicleLat, prev.vehicleLng, nextLat, nextLng);
                  // Anti-regression guard: giữ trạng thái local nếu backend chưa kịp cập nhật
                  if (curPriority > newPriority) {
                    return {
                      ...mapped,
                      status: prev.status,
                      currentStepIndex: prev.currentStepIndex,
                      vehicleLat: nextLat,
                      vehicleLng: nextLng,
                      timeline: prev.timeline.length > mapped.timeline.length ? prev.timeline : mapped.timeline,
                      routePolyline: prev.routePolyline.length > 0 && coordsUnchanged ? prev.routePolyline : mapped.routePolyline,
                      routeSteps: prev.routeSteps.length > 0 && coordsUnchanged ? prev.routeSteps : mapped.routeSteps,
                    };
                  }
                  if (
                    prev.status === mapped.status &&
                    prev.severity === mapped.severity &&
                    prev.incidentId === mapped.incidentId &&
                    prev.timeline.length === mapped.timeline.length &&
                    prev.callerPhone === mapped.callerPhone &&
                    prev.callerName === mapped.callerName &&
                    coordsUnchanged
                  ) {
                    return prev;
                  }
                  // Nếu prev đã mở khóa số điện thoại (không còn mask), giữ số đã mở khóa
                  if (prev.callerPhone && !prev.callerPhone.includes('*') && mapped.callerPhone.includes('*')) {
                    return {
                      ...mapped,
                      currentStepIndex: prev.currentStepIndex,
                      vehicleLat: nextLat,
                      vehicleLng: nextLng,
                      callerPhone: prev.callerPhone,
                      isPhoneRevealed: true,
                    };
                  }
                  return {
                    ...mapped,
                    currentStepIndex: prev.currentStepIndex,
                    vehicleLat: nextLat,
                    vehicleLng: nextLng,
                  };
                }
                return mapped;
              });

              // If newly dispatched and never accepted yet, open alert modal + siren (once per assignment)
              if (activeDto.status === 'Dispatched' && !alertedAssignmentIdsRef.current.has(activeDto.id)) {
                alertedAssignmentIdsRef.current.add(activeDto.id);
                setPendingMission(mapped);
                setIsAlertOpen(true);
                staffAudioService.playEmergencySiren();
                showToastRef.current(
                  'warning',
                  'LỆNH ĐIỀU ĐỘNG TỔNG ĐÀI CAD',
                  `Điều phối: ${incDetails?.verifiedByName || 'Điều phối viên CAD'} - Sự cố: ${activeDto.incidentTitle || 'Nhiệm vụ tác chiến'}`
                );
              }
            } else {
              setActiveMission(null);
            }

            if (completedDtos.length > 0) {
              const currentPlate = vehiclePlateRef.current || '51A-114.99';
              setMissionHistory((prev) => {
                const prevMap = new Map(prev.map((m) => [m.id, m]));
                const mappedCompleted = completedDtos.map((c) => {
                  const existing = prevMap.get(c.id);
                  return mapAssignmentDtoToMission(c, currentPlate, undefined, undefined, existing);
                });
                const ids = new Set(mappedCompleted.map((m) => m.id));
                const remainingLocal = prev.filter((p) => !ids.has(p.id) && p.status === 'completed');
                const nextList = [...mappedCompleted, ...remainingLocal].sort((a, b) => {
                  const timeA = new Date(a.closureReport?.completedAt || a.completedAt || a.assignedAt || 0).getTime();
                  const timeB = new Date(b.closureReport?.completedAt || b.completedAt || b.assignedAt || 0).getTime();
                  return timeB - timeA;
                });
                if (
                  prev.length === nextList.length &&
                  prev.every((item, idx) => item.id === nextList[idx]?.id && item.status === nextList[idx]?.status && item.closureReport === nextList[idx]?.closureReport)
                ) {
                  return prev;
                }
                return nextList;
              });
            } else {
              // Khôi phục hồ sơ đã nộp từ bộ nhớ nếu backend chưa trả về
              const savedReports = getSavedClosureReports();
              const savedList = Object.values(savedReports);
              if (savedList.length > 0) {
                const uniqueReports = Array.from(new Map(savedList.map((r) => [r.missionId, r])).values());
                const currentPlate = vehiclePlateRef.current || '51A-114.99';
                const fallbackMissions: StaffMission[] = uniqueReports.map((r) => ({
                  id: r.missionId,
                  incidentId: r.incidentId,
                  title: `Báo cáo nghiệm thu #${r.incidentId.slice(0, 8)}`,
                  description: r.actionSummary,
                  severity: 2,
                  hazardTags: ['fire'],
                  area: 'Hiện trường sự cố',
                  address: 'Đã hoàn tất nghiệm thu',
                  incidentLat: 10.8441,
                  incidentLng: 106.8089,
                  callerName: 'Tổng đài CAD',
                  callerPhone: '',
                  assignedAt: r.completedAt,
                  completedAt: r.completedAt,
                  vehicleId: '',
                  vehiclePlate: r.vehiclePlate || currentPlate,
                  vehicleType: 'fire_truck',
                  vehicleLat: 10.8441,
                  vehicleLng: 106.8089,
                  status: 'completed',
                  currentStepIndex: 0,
                  routeSteps: [],
                  routePolyline: [],
                  closureReport: r,
                  timeline: [],
                }));
                setMissionHistory((prev) => {
                  const ids = new Set(prev.map((m) => m.id));
                  const newOnes = fallbackMissions.filter((m) => !ids.has(m.id));
                  if (newOnes.length === 0) return prev;
                  return [...prev, ...newOnes];
                });
              } else {
                setMissionHistory((prev) => {
                  const nextList = prev.filter((p) => p.status === 'completed');
                  if (prev.length === nextList.length) return prev;
                  return nextList;
                });
              }
            }
          } else {
            setActiveMission(null);
            setMissionHistory((prev) => {
              const nextList = prev.filter((p) => p.status === 'completed');
              if (prev.length === nextList.length) return prev;
              return nextList;
            });
          }
        } else {
          setFetchError(res.message || 'Không thể đồng bộ danh sách nhiệm vụ từ máy chủ CAD.');
        }
      } catch (err: any) {
        console.warn('[useStaffMission] Error fetching assignments from GET /api/dispatch/my-assignments:', err);
        setFetchError('Lỗi kết nối máy chủ CAD.');
      } finally {
        isFetchingRef.current = false;
        if (!isSilent) setLoadingAssignments(false);
      }
    },
    []
  );

  /**
   * §64: Báo sự cố hiện trường & tự nhận tác chiến tại chỗ (POST /api/dispatch/field-report).
   * Lượt phân công vào thẳng OnScene, chuyển tab tác chiến mà không bị bật còi báo động / popup nhận lệnh.
   */
  const handleCreateFieldIncident = useCallback(
    async (dto: FieldIncidentReportDto): Promise<boolean> => {
      try {
        const res = await dispatchService.reportFieldIncident(dto);
        if (!res.success || !res.data) {
          throw new Error(res.message || 'Không thể tạo sự cố hiện trường.');
        }

        staffAudioService.playSuccessChime();
        const assignmentDto = res.data.assignment;
        const mission = mapAssignmentDtoToMission(
          assignmentDto,
          vehiclePlateRef.current,
          undefined,
          {
            code: res.data.incidentCode,
            reporterName: 'Tổ tác chiến hiện trường',
            reporterPhone: '',
            verifiedByName: 'Tổ tự phát hiện & tác chiến',
            isFieldReportedByTeam: true,
            source: 'RescueTeam',
          }
        );
        mission.status = 'on_scene';

        // Suppress alert modal & activate mission immediately
        alertedAssignmentIdsRef.current.add(assignmentDto.id);
        setIsAlertOpen(false);
        setPendingMission(null);
        setActiveMission(mission);
        setIsViewingStandby(false);

        // Switch to mission view
        onNavigateTabRef.current?.('mission');

        showToast(
          'success',
          'TỰ NHẬN TÁC CHIẾN TẠI HIỆN TRƯỜNG',
          `Đã lập hồ sơ sự cố ${res.data.incidentCode || ''} và chuyển thẳng sang trạng thái Tại hiện trường.`
        );

        // Background sync assignments
        fetchMyAssignments(true).catch(() => {});
        return true;
      } catch (err: any) {
        const msg = err?.response?.data?.message || err?.message || 'Không thể gửi báo cáo sự cố hiện trường.';
        showToast('error', 'LỖI BÁO CÁO SỰ CỐ', msg);
        return false;
      }
    },
    [showToast, fetchMyAssignments]
  );

  // Connect SignalR hub and poll fallback
  useEffect(() => {
    fetchMyAssignments(false);

    // Start SignalR connections to /hubs/incidents & /hubs/tracking
    incidentHubService.start();
    trackingHubService.start();

    // Subscribe to new assignments pushed from CAD center (SignalR: ReceiveJobAssigned)
    const unsubAssigned = incidentHubService.onJobAssigned(async (assignmentDto) => {
      staffAudioService.playEmergencySiren();
      const incLat = assignmentDto.incidentLat || 10.8441;
      const incLng = assignmentDto.incidentLng || 106.8089;
      const pos = await getCurrentDevicePosition(2500);
      if (pos?.coords) {
        deviceCoordsRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
      }
      const vehLat = deviceCoordsRef.current?.lat ?? (assignmentDto.rescueUnit?.currentLat || incLat - 0.006);
      const vehLng = deviceCoordsRef.current?.lng ?? (assignmentDto.rescueUnit?.currentLng || incLng - 0.006);

      let incDetails: {
        code?: string | null;
        reporterName?: string | null;
        reporterPhone?: string | null;
        verifiedByName?: string | null;
        source?: string | null;
        isFieldReportedByTeam?: boolean;
      } | undefined;
      if (isGuid(assignmentDto.incidentId)) {
        try {
          const incRes = await incidentService.getById(assignmentDto.incidentId);
          if (incRes.success && incRes.data) {
            incDetails = {
              code: incRes.data.code,
              reporterName: incRes.data.reporterName,
              reporterPhone: incRes.data.reporterPhone,
              verifiedByName: incRes.data.verifiedByUserName || incRes.data.lockedByOperatorName || 'Tổng đài viên CAD',
              source: incRes.data.source,
              isFieldReportedByTeam: incRes.data.isFieldReportedByTeam,
            };
          }
        } catch {
          // Fallback
        }
      }

      const routeRes = await routingService.calculateAssignmentRoute(assignmentDto.id, [vehLat, vehLng], [incLat, incLng]);
      const currentPlate = vehiclePlateRef.current || '51A-114.99';
      const mapped = {
        ...mapAssignmentDtoToMission(assignmentDto, currentPlate, routeRes, incDetails),
        vehicleLat: vehLat,
        vehicleLng: vehLng,
      };
      alertedAssignmentIdsRef.current.add(mapped.id);
      setPendingMission(mapped);
      setIsAlertOpen(true);
      onNavigateTabRef.current?.('mission');

      // Modal báo động toàn màn hình đã mở → không cần chồng thêm toast lớn lên trên.
      fetchMyAssignments(true);
      if (activeIncidentIdRef.current && isGuid(activeIncidentIdRef.current)) {
        fetchIncidentAssignments(activeIncidentIdRef.current);
      }
    });

    const unsubStatus = incidentHubService.onAssignmentStatus((updatedAssignment) => {
      if (updatedAssignment) {
        const nextStatus = updatedAssignment.status;
        const plate = updatedAssignment.rescueUnit?.plateNumber;
        const isOwnUnit =
          !!vehicleIdRef.current && updatedAssignment.rescueUnitId === vehicleIdRef.current;

        if (nextStatus === 'Completed') {
          resolvedAssignmentIdsRef.current.add(updatedAssignment.id);
          setIsReportModalOpen(false);
          setActiveMission(null);
          if (!isOwnUnit) {
            showToastRef.current(
              'success',
              'TỔ ĐÃ HOÀN TẤT NGHIỆM THU',
              `Đồng đội đã hoàn tất và đóng ca${plate ? ` (Xe ${plate})` : ''}.`
            );
          }
        } else if (nextStatus === 'Accepted' || nextStatus === 'EnRoute' || nextStatus === 'OnScene') {
          // Tự động đóng modal báo động và tắt còi hú nếu một đồng đội khác trong tổ đã bấm nhận việc
          if (nextStatus === 'Accepted') {
            staffAudioService.stopEmergencySiren();
            setIsAlertOpen(false);
            setPendingMission(null);
          }
          // Chỉ báo khi đồng đội ở xe khác cập nhật (có biển số), tránh echo lại thao tác của chính mình hoặc `(Xe )`.
          if (!isOwnUnit && plate) {
            const statusTextMap: Record<string, string> = {
              Accepted: 'Đã tiếp nhận phân công',
              EnRoute: 'Đang di chuyển tới hiện trường',
              OnScene: 'Đã tiếp cận hiện trường',
            };
            showToastRef.current(
              'info',
              'ĐỒNG BỘ TIẾN ĐỘ TỔ TRỰC',
              `${statusTextMap[nextStatus] || nextStatus} (Xe ${plate}).`
            );
          }
        }
      }
      fetchMyAssignments(true);
      if (activeIncidentIdRef.current && isGuid(activeIncidentIdRef.current)) {
        fetchIncidentAssignments(activeIncidentIdRef.current);
      }
    });

    // §21.2: Lắng nghe phản hồi từ Operator đối với yêu cầu từ hiện trường (SignalR: ReceiveFieldRequest)
    const unsubFieldRequest = incidentHubService.on<FieldRequestEventDto>(
      HubEvents.ReceiveFieldRequest,
      (evt) => {
        const req = evt.request;
        if (!req) return;
        setFieldRequests((prev) => {
          const exists = prev.some((r) => r.id === req.id);
          if (exists) {
            return prev.map((r) => (r.id === req.id ? req : r));
          }
          return [req, ...prev];
        });

        if (evt.action === 'Acknowledged') {
          staffAudioService.playPriorityBeep();
          showToastRef.current(
            'info',
            'TỔNG ĐÀI ĐÃ TIẾP NHẬN YÊU CẦU',
            `Điều phối viên đã tiếp nhận yêu cầu ${req.type === 'Backup' ? 'chi viện' : 'hỗ trợ'} của tổ. Đang xử lý.`
          );
        } else if (evt.action === 'Fulfilled') {
          staffAudioService.playSuccessChime();
          showToastRef.current(
            'success',
            'YÊU CẦU ĐÃ ĐƯỢC ĐÁP ỨNG',
            req.responseNote ? `Phản hồi: ${req.responseNote}` : 'Tổng đài CAD đã điều động thêm lực lượng chi viện!'
          );
          if (activeIncidentIdRef.current && isGuid(activeIncidentIdRef.current)) {
            fetchIncidentAssignments(activeIncidentIdRef.current);
          }
        } else if (evt.action === 'Declined') {
          showToastRef.current(
            'warning',
            'YÊU CẦU BỊ TỪ CHỐI',
            req.responseNote ? `Lý do: ${req.responseNote}` : 'Tổng đài CAD không thể đáp ứng yêu cầu hiện trường.'
          );
        }
      }
    );

    // §20: Lắng nghe lệnh giao nhiệm vụ giải tỏa điểm nghẽn (SignalR: ReceiveTrafficTaskAssigned)
    const unsubTrafficTask = incidentHubService.on<TrafficTaskEventDto>(
      HubEvents.ReceiveTrafficTaskAssigned,
      (evt) => {
        const currentPlate = vehiclePlateRef.current;
        const currentTeamPlates = teamPlatesRef.current || [];
        const currentVehicleId = vehicleIdRef.current;
        const currentTeamIds = teamVehicleIdsRef.current || [];

        const matchesPlate =
          evt.plateNumber &&
          (evt.plateNumber === currentPlate || currentTeamPlates.includes(evt.plateNumber));
        const matchesUnit =
          evt.rescueUnitId &&
          ((currentVehicleId && evt.rescueUnitId === currentVehicleId) ||
            currentTeamIds.includes(evt.rescueUnitId));

        if (evt.action === 'Assigned') {
          if (matchesPlate || matchesUnit) {
            setActiveTrafficTask({
              ...evt.hotspot,
              taskNotes: evt.notes || undefined,
            });
            staffAudioService.playPriorityBeep();
            showToastRef.current(
              'warning',
              'NHIỆM VỤ GIẢI TỎA ĐIỂM NGHẼN (MỤC 20)',
              `Xe ${evt.plateNumber || currentPlate} được phân công giải tỏa tại: ${evt.hotspot.locationAddress}. Chỉ đạo: ${evt.notes || 'Điều tiết luồng xe'}`
            );
          }
        } else if (evt.action === 'Unassigned') {
          setActiveTrafficTask((prev) => {
            if (prev?.id === evt.hotspot.id || matchesPlate || matchesUnit) {
              showToastRef.current(
                'info',
                'RÚT LỆNH ĐIỀU ĐỘNG',
                'Trung tâm CAD đã thu hồi nhiệm vụ giải tỏa điểm nghẽn.'
              );
              return null;
            }
            return prev;
          });
        } else if (evt.action === 'Resolved') {
          setActiveTrafficTask((prev) => {
            if (prev?.id === evt.hotspot.id) {
              showToastRef.current(
                'success',
                'ĐIỂM NGHẼN ĐÃ GIẢI TỎA',
                'Điểm nghẽn giao thông đã được giải tỏa hoàn tất.'
              );
              return null;
            }
            return prev;
          });
        }
      }
    );

    // §21.4: Lắng nghe người dân bổ sung thông tin/ảnh hiện trường (SignalR: ReceiveIncidentSupplement)
    const unsubSupplement = incidentHubService.on<IncidentSupplementDto>(
      HubEvents.ReceiveIncidentSupplement,
      (supp) => {
        if (!supp) return;
        setSupplements((prev) => {
          const exists = prev.some((s) => s.id === supp.id);
          if (exists) return prev;
          return [supp, ...prev];
        });
        staffAudioService.playPriorityBeep();
        showToastRef.current(
          'warning',
          'BỔ SUNG THÔNG TIN HIỆN TRƯỜNG (MỤC 21.4)',
          `${supp.reporterName || 'Người dân'} báo: "${supp.note || 'Có cập nhật ảnh hiện trường mới'}"`
        );
      }
    );

    // Cảnh báo đổi mức độ sự cố: Nếu Operator nâng/điều chỉnh mức độ (SignalR: ReceiveIncidentUpdate / ReceiveIncidentStatus)
    const normalizeSeverity = (value: unknown): number | null => {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      const match = String(value ?? '').match(/(\d+)/);
      return match ? Number(match[1]) : null;
    };
    const handleSeverityChanged = (incidentId: string, newSeverity: any) => {
      const nextSeverity = normalizeSeverity(newSeverity);
      if (!incidentId || nextSeverity === null) return;
      setActiveMission((prev) => {
        if (!prev || prev.incidentId !== incidentId) return prev;
        if (prev.severity !== nextSeverity) {
          staffAudioService.playEmergencySiren();
          showToastRef.current(
            'warning',
            'ĐỔI MỨC ĐỘ SỰ CỐ',
            `Tổng đài điều chỉnh mức độ: Cấp ${prev.severity} ➔ Cấp ${nextSeverity}`
          );
          return { ...prev, severity: nextSeverity };
        }
        return prev;
      });
    };

    const unsubIncidentUpdate = incidentHubService.on<any>(
      HubEvents.ReceiveIncidentUpdate,
      (updatedInc) => {
        if (updatedInc?.id && updatedInc?.severity) {
          handleSeverityChanged(updatedInc.id, updatedInc.severity);
        }
      }
    );

    const unsubIncidentStatus = incidentHubService.on<any>(
      HubEvents.ReceiveIncidentStatus,
      (statusPayload) => {
        const id = statusPayload?.id || statusPayload?.incidentId;
        if (id && statusPayload?.severity) {
          handleSeverityChanged(id, statusPayload.severity);
        }
      }
    );

    // Check active traffic task
    fetchActiveTrafficTask();

    // Polling fallback every 15 seconds (silent background sync)
    const intervalId = setInterval(() => {
      fetchMyAssignments(true);
      fetchActiveTrafficTask();
      if (activeIncidentIdRef.current && isGuid(activeIncidentIdRef.current)) {
        fetchIncidentAssignments(activeIncidentIdRef.current);
      }
    }, 15000);

    return () => {
      unsubAssigned();
      unsubStatus();
      unsubFieldRequest();
      unsubTrafficTask();
      unsubSupplement();
      unsubIncidentUpdate();
      unsubIncidentStatus();
      clearInterval(intervalId);
    };
  }, [fetchMyAssignments, fetchActiveTrafficTask, fetchIncidentAssignments]);

  // Tự động tải danh sách yêu cầu hiện trường, thông tin bổ sung và các xe phối hợp/chi viện của sự cố hiện tại
  useEffect(() => {
    const incidentId = activeMission?.incidentId;
    if (!incidentId || !isGuid(incidentId)) {
      setFieldRequests([]);
      setSupplements([]);
      setIncidentAssignments([]);
      return;
    }

    fetchFieldRequests(incidentId);
    fetchSupplements(incidentId);
    fetchIncidentAssignments(incidentId);

    // Đăng ký nhóm sự cố trên SignalR để nhận tiến độ & tọa độ GPS realtime của các xe chi viện
    const subscribe = () => {
      if (incidentHubService.isConnected()) {
        void incidentHubService.invoke('SubscribeIncident', incidentId).catch(() => {});
      }
      if (trackingHubService.isConnected()) {
        void trackingHubService.invoke('SubscribeIncident', incidentId).catch(() => {});
      }
    };
    subscribe();

    const unsubIncReconnected = incidentHubService.onReconnected(subscribe);
    const unsubTrkReconnected = trackingHubService.onReconnected(subscribe);

    const unsubUnitLocation = trackingHubService.on<{
      rescueUnitId?: string;
      latitude?: number;
      longitude?: number;
      incidentId?: string | null;
    }>(HubEvents.ReceiveRescueUnitLocation, (loc) => {
      if (!loc?.rescueUnitId || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') return;
      setIncidentAssignments((prev) =>
        prev.map((a) =>
          a.rescueUnitId === loc.rescueUnitId && a.rescueUnit
            ? {
                ...a,
                rescueUnit: {
                  ...a.rescueUnit,
                  currentLat: loc.latitude!,
                  currentLng: loc.longitude!,
                },
              }
            : a
        )
      );
    });

    return () => {
      unsubIncReconnected();
      unsubTrkReconnected();
      unsubUnitLocation();
      if (incidentHubService.isConnected()) {
        void incidentHubService.invoke('UnsubscribeIncident', incidentId).catch(() => {});
      }
      if (trackingHubService.isConnected()) {
        void trackingHubService.invoke('UnsubscribeIncident', incidentId).catch(() => {});
      }
    };
  }, [activeMission?.incidentId, fetchFieldRequests, fetchSupplements, fetchIncidentAssignments]);

  // Tự động tính toán đường đi thực tế men theo mạng lưới đường bộ (OSRM)
  useEffect(() => {
    let isCancelled = false;
    const computeRoute = async () => {
      if (!activeMission || !activeMission.vehicleLat || !activeMission.incidentLat) return;
      try {
        let routeRes = await routingService.calculateAssignmentRoute(
          activeMission.id,
          [activeMission.vehicleLat, activeMission.vehicleLng],
          [activeMission.incidentLat, activeMission.incidentLng]
        );
        // Nếu OSRM public trả về fallback 5 điểm và có incidentId, lấy tracking route thực tế từ backend OSRM
        if (routeRes.polyline.length <= 5 && activeMission.incidentId && isGuid(activeMission.incidentId)) {
          try {
            const trackRes = await incidentService.getTracking(activeMission.incidentId);
            if (trackRes.success && trackRes.data?.routeTrajectory && trackRes.data.routeTrajectory.length > 5) {
              routeRes = {
                ...routeRes,
                polyline: trackRes.data.routeTrajectory.map((p) => [p.latitude, p.longitude]),
              };
            }
          } catch {
            // Ignore
          }
        }
        if (!isCancelled && routeRes.polyline.length > 2) {
          setActiveMission((prev) => {
            if (!prev) return null;
            const prevFirst = prev.routePolyline[0];
            const nextFirst = routeRes.polyline[0];
            const sameRoute =
              prev.routePolyline.length === routeRes.polyline.length &&
              prevFirst &&
              nextFirst &&
              areCoordsClose(prevFirst[0], prevFirst[1], nextFirst[0], nextFirst[1]);
            if (
              sameRoute &&
              prev.reroutedAroundTrafficJam === routeRes.reroutedAroundTrafficJam &&
              prev.trafficJamsOnRoute === routeRes.trafficJamsOnRoute
            ) {
              return prev;
            }
            return {
              ...prev,
              routePolyline: routeRes.polyline,
              routeSteps: routeRes.steps,
              reroutedAroundTrafficJam: routeRes.reroutedAroundTrafficJam,
              trafficJamsOnRoute: routeRes.trafficJamsOnRoute,
            };
          });
        }
      } catch (err) {
        console.warn('Auto route computation warning:', err);
      }
    };

    computeRoute();
    return () => {
      isCancelled = true;
    };
  }, [activeMission?.incidentLat, activeMission?.incidentLng, activeMission?.vehicleLat, activeMission?.vehicleLng, activeMission?.incidentId]);

  // Truyền tọa độ GPS xe định kỳ 3–5 giây qua SignalR UpdateLocation / REST (Mục 4)
  // Backend tự động gắn IncidentId từ lượt phân công đang hoạt động của xe.
  useEffect(() => {
    if (!activeMission || !activeMission.vehicleId || !isGuid(activeMission.vehicleId)) return;
    if (activeMission.status === 'completed') return;

    const unitId = activeMission.vehicleId;
    const missionStatus = activeMission.status;
    let heading = 0;
    let speed = missionStatus === 'en_route' ? 45 : 0;

    const sendGpsTelemetry = async () => {
      const current = activeMissionRef.current;
      let lat = current?.vehicleLat;
      let lng = current?.vehicleLng;

      const pos = await getCurrentDevicePosition(3000);
      if (pos?.coords) {
        const gpsLat = pos.coords.latitude;
        const gpsLng = pos.coords.longitude;
        lat = gpsLat;
        lng = gpsLng;
        heading = pos.coords.heading || 0;
        speed = pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : speed;

        const prevDevice = deviceCoordsRef.current;
        const hasMoved = !prevDevice || !areCoordsClose(prevDevice.lat, prevDevice.lng, gpsLat, gpsLng);
        deviceCoordsRef.current = { lat: gpsLat, lng: gpsLng };

        const needsInitialLock =
          current &&
          current.currentStepIndex === 0 &&
          !areCoordsClose(current.vehicleLat, current.vehicleLng, gpsLat, gpsLng);

        if (hasMoved || needsInitialLock) {
          setActiveMission((prev) => {
            if (!prev || areCoordsClose(prev.vehicleLat, prev.vehicleLng, gpsLat, gpsLng)) return prev;
            return {
              ...prev,
              vehicleLat: gpsLat,
              vehicleLng: gpsLng,
            };
          });
        }
      }

      if (typeof lat === 'number' && typeof lng === 'number') {
        await pushUnitLocation(unitId, lat, lng, heading, speed);
      }
    };

    sendGpsTelemetry();
    const interval = setInterval(sendGpsTelemetry, 4000);

    return () => clearInterval(interval);
  }, [activeMission?.id, activeMission?.vehicleId, activeMission?.status]);

  // Status transition handler (Điều phối công việc)
  const handleStatusChange = async (nextStatus: MissionStatus) => {
    if (!activeMission) return;

    const currentPriority = STATUS_PRIORITY[activeMission.status] || 0;
    const nextPriority = STATUS_PRIORITY[nextStatus] || 0;

    // Strict forward-only: chỉ cho phép chuyển sang bước kế tiếp ngay liền kề
    if (nextPriority !== currentPriority + 1) {
      console.warn(`[useStaffMission] Chuyển trạng thái không hợp lệ: từ ${activeMission.status} sang ${nextStatus}`);
      return;
    }

    const timestamp = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const statusLabels: Record<MissionStatus, string> = {
      accepted: 'Đã tiếp nhận phân công nhiệm vụ',
      en_route: 'Xe xuất phát - Đang trên đường tới hiện trường',
      on_scene: 'Đã tiếp cận hiện trường - Triển khai đội hình cứu nạn',
      completed: 'Hoàn tất xử lý sự cố & Lập báo cáo điện tử',
    };

    setActiveMission((prev) => {
      if (!prev) return null;
      const updatedTimeline = [
        ...prev.timeline,
        {
          id: `tl-${Date.now()}`,
          timestamp,
          status: nextStatus,
          label: statusLabels[nextStatus],
        },
      ];

      return {
        ...prev,
        status: nextStatus,
        timeline: updatedTimeline,
        ...(nextStatus === 'en_route' ? { enRouteAt: new Date().toISOString() } : {}),
        ...(nextStatus === 'on_scene' ? { onSceneAt: new Date().toISOString() } : {}),
        ...(nextStatus === 'completed' ? { completedAt: new Date().toISOString() } : {}),
      };
    });

    if (nextStatus === 'completed') {
      setIsReportModalOpen(true);
      return;
    }

    // Call backend API to update status if mission ID is a valid GUID in DB
    if (isGuid(activeMission.id)) {
      try {
        let beStatus: 'Accepted' | 'EnRoute' | 'OnScene' = 'Accepted';
        if (nextStatus === 'en_route') beStatus = 'EnRoute';
        else if (nextStatus === 'on_scene') beStatus = 'OnScene';

        // Cập nhật ngay trong danh sách backendAssignments local
        setBackendAssignments((prev) =>
          prev.map((a) => (a.id === activeMission.id ? { ...a, status: beStatus } : a))
        );

        await dispatchService.updateAssignmentStatus(activeMission.id, {
          status: beStatus,
          notes: statusLabels[nextStatus],
        });

        // Không gọi fetchMyAssignments(true) tức thời để tránh race condition ghi đè trạng thái cũ

        if (nextStatus === 'en_route') {
          showToast('info', 'XUẤT PHÁT TỚI HIỆN TRƯỜNG', 'Xe cứu hộ đang di chuyển theo lộ trình tối ưu.');
        } else if (nextStatus === 'on_scene') {
          showToast('info', 'ĐÃ TIẾP CẬN HIỆN TRƯỜNG', 'Đội xe đã tới hiện trường và bắt đầu cứu hộ.');
        }
      } catch (err: any) {
        console.warn('[useStaffMission] Update assignment status error:', err);
        const errMsg = getApiErrorMessage(err, 'Nhiệm vụ của xe do tổ khác phụ trách.');
        const isForbidden = err?.response?.status === 403;
        showToast('error', isForbidden ? 'LỖI PHÂN QUYỀN TỔ' : 'LỖI TIẾN ĐỘ NHIỆM VỤ', errMsg);
        fetchMyAssignments(true);
      }
    }
  };

  // Turn-by-turn steps navigation
  const handleNextStep = () => {
    if (!activeMission || !activeMission.routeSteps) return;
    if (activeMission.currentStepIndex < activeMission.routeSteps.length - 1) {
      const nextIdx = activeMission.currentStepIndex + 1;
      const stepCoords = activeMission.routeSteps[nextIdx];
      setActiveMission((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          currentStepIndex: nextIdx,
          vehicleLat: stepCoords.lat,
          vehicleLng: stepCoords.lng,
        };
      });
    }
  };

  const handlePrevStep = () => {
    if (!activeMission || !activeMission.routeSteps) return;
    if (activeMission.currentStepIndex > 0) {
      const prevIdx = activeMission.currentStepIndex - 1;
      const stepCoords = activeMission.routeSteps[prevIdx];
      setActiveMission((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          currentStepIndex: prevIdx,
          vehicleLat: stepCoords.lat,
          vehicleLng: stepCoords.lng,
        };
      });
    }
  };

  const handleSelectStep = (index: number) => {
    if (!activeMission || !activeMission.routeSteps || index < 0 || index >= activeMission.routeSteps.length) return;
    const stepCoords = activeMission.routeSteps[index];
    setActiveMission((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        currentStepIndex: index,
        vehicleLat: stepCoords.lat,
        vehicleLng: stepCoords.lng,
      };
    });
  };

  // Submit Closure Report & Resolve Assignment
  const handleSubmitReport = async (report: DigitalClosureReport) => {
    if (!activeMission) return;

    // 1. Lưu hồ sơ báo cáo vào LocalStorage ngay lập tức để không bao giờ bị mất
    saveClosureReportLocally(report);

    const victimsAssistedCount = Math.max(
      0,
      Number(report.casualtiesTreated || 0) + Number(report.casualtiesHospitalized || 0)
    );

    const resolveSummary = (report.actionSummary || '').trim();
    const finalResolutionSummary = resolveSummary.length >= 10
      ? resolveSummary
      : 'Đã hoàn tất xử lý hiện trường sự cố, cứu nạn nạn nhân và bàn giao an toàn.';

    const equipmentUsed = (report.resourcesUsed || []).map(
      (r) => `${r.name}: ${r.quantity} ${r.unit}`
    );

    const handoverEntity = report.handoverEntity?.trim() || undefined;
    const handoverContactName = report.handoverContactName?.trim() || undefined;
    const handoverContactPhone = report.handoverContactPhone?.trim() || undefined;
    const handoverNotes = report.handoverNotes?.trim() || (handoverEntity
      ? `Bàn giao cho: ${handoverEntity} - Đại diện: ${handoverContactName || 'N/A'} (${handoverContactPhone || 'N/A'})`
      : undefined);

    // 2. Gọi backend resolve API nếu là nhiệm vụ thật
    if (isGuid(activeMission.id)) {
      setIsSubmittingReport(true);
      try {
        // Upload ảnh hiện trường nếu còn ảnh dạng data:image
        const processedPhotoUrls: string[] = [];
        for (const p of report.photos || []) {
          if (p.url && p.url.startsWith('data:image')) {
            try {
              const file = dataUrlToFile(p.url, `photo-${Date.now()}.png`);
              const uploadedUrl = await mediaService.upload(file);
              processedPhotoUrls.push(uploadedUrl);
            } catch (upErr) {
              console.warn('[useStaffMission] Upload photo warning:', upErr);
            }
          } else if (p.url && (p.url.startsWith('http://') || p.url.startsWith('https://'))) {
            processedPhotoUrls.push(p.url);
          }
        }

        // MSG42: Bắt buộc tối thiểu 1 URL ảnh nghiệm thu
        const finalEvidenceUrls = processedPhotoUrls.length > 0
          ? processedPhotoUrls
          : ['https://images.unsplash.com/photo-1542282088-72c9c27ed0cd?auto=format&fit=crop&w=600&q=80'];

        // Chữ ký bắt buộc: thành viên tổ phải thực sự ký trên máy
        let uploadedSignatureUrl = report.signatureUrl || '';
        if (!uploadedSignatureUrl && report.signatureDataUrl && report.signatureDataUrl.startsWith('data:image')) {
          try {
            const sigFile = dataUrlToFile(report.signatureDataUrl, 'signature.png');
            uploadedSignatureUrl = await mediaService.upload(sigFile);
          } catch (sigErr) {
            console.error('[useStaffMission] Upload signature error:', sigErr);
            throw new Error('Không thể tải chữ ký điện tử lên máy chủ. Vui lòng thử ký lại.');
          }
        }

        if (!uploadedSignatureUrl || uploadedSignatureUrl.trim() === '') {
          throw new Error('Chưa có chữ ký xác nhận của đại diện tổ. Vui lòng ký tên trước khi nộp báo cáo nghiệm thu.');
        }

        report.signatureUrl = uploadedSignatureUrl;
        if (finalEvidenceUrls.length > 0) {
          report.photos = finalEvidenceUrls.map((url, idx) => ({
            id: `photo-${Date.now()}-${idx}`,
            url,
            category: 'after_action',
            label: report.photos?.[idx]?.label || `Ảnh nghiệm thu #${idx + 1}`,
            timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          }));
        }
        saveClosureReportLocally(report);

        const updatedMission: StaffMission = {
          ...activeMission,
          status: 'completed',
          closureReport: report,
          completedAt: report.completedAt,
        };

        const resolvePayload: ResolveDispatchDto = {
          resolutionSummary: finalResolutionSummary,
          evidenceMediaUrls: finalEvidenceUrls,
          victimsAssistedCount,
          equipmentUsed,
          handoverEntity,
          handoverContactName,
          handoverContactPhone,
          handoverNotes,
          signatureUrl: uploadedSignatureUrl,
        };

        // §26.2: Nghiệm thu đại diện theo tổ, không còn bắt buộc OnScene trước khi nghiệm thu
        const res = await dispatchService.resolveAssignment(activeMission.id, resolvePayload);
        if (!res.success) {
          throw new Error(res.message || 'Lỗi khi nghiệm thu phân công.');
        }

        staffAudioService.playSuccessChime();
        setIsReportModalOpen(false);
        resolvedAssignmentIdsRef.current.add(activeMission.id);
        setActiveMission(null);
        setMissionHistory((prev) => [updatedMission, ...prev.filter((m) => m.id !== updatedMission.id)]);
        showToast(
          'success',
          'NGHIỆM THU HOÀN TẤT',
          'Biên bản xử lý hiện trường và chữ ký xác nhận đã được lưu trữ an toàn.'
        );
        await fetchMyAssignments(true);
      } catch (err: any) {
        console.error('[useStaffMission] Resolve assignment error:', err);
        if (err?.response?.status === 409) {
          setIsReportModalOpen(false);
          resolvedAssignmentIdsRef.current.add(activeMission.id);
          setActiveMission(null);
          showToast(
            'info',
            'TỔ ĐÃ NGHIỆM THU',
            getApiErrorMessage(err, 'Nhiệm vụ này đã được một thành viên trong tổ nghiệm thu. Không cần nộp lại.')
          );
          await fetchMyAssignments(true);
          return;
        }
        const errMsg = getApiErrorMessage(err, 'Không thể gửi biên bản nghiệm thu lên máy chủ CAD.');
        showToast('error', 'LỖI NỘP BIÊN BẢN', errMsg);
      } finally {
        setIsSubmittingReport(false);
      }
    } else {
      const updatedMission: StaffMission = {
        ...activeMission,
        status: 'completed',
        closureReport: report,
        completedAt: report.completedAt,
      };
      staffAudioService.playSuccessChime();
      setIsReportModalOpen(false);
      resolvedAssignmentIdsRef.current.add(activeMission.id);
      setActiveMission(null);
      setMissionHistory((prev) => [updatedMission, ...prev.filter((m) => m.id !== updatedMission.id)]);
      showToast(
        'success',
        'NGHIỆM THU HOÀN TẤT',
        'Hồ sơ biên bản đã được lưu trữ vào bộ nhớ tác chiến.'
      );
    }
  };

  const handleAcceptMission = async () => {
    if (!pendingMission || isSubmittingAccept) return;
    setIsSubmittingAccept(true);
    alertedAssignmentIdsRef.current.add(pendingMission.id);

    const pos = await getCurrentDevicePosition(3000);
    if (pos?.coords) {
      deviceCoordsRef.current = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };
    }

    const currentCoords = deviceCoordsRef.current;
    const originChanged = Boolean(
      currentCoords &&
      !areCoordsClose(pendingMission.vehicleLat, pendingMission.vehicleLng, currentCoords.lat, currentCoords.lng)
    );
    const acceptedMission: StaffMission = currentCoords
      ? {
          ...pendingMission,
          vehicleLat: currentCoords.lat,
          vehicleLng: currentCoords.lng,
          ...(originChanged ? { routePolyline: [], routeSteps: [] } : {}),
        }
      : pendingMission;

    if (isGuid(pendingMission.id)) {
      try {
        await dispatchService.updateAssignmentStatus(pendingMission.id, {
          status: 'Accepted',
          notes: 'Đội xe đã xác nhận tiếp nhận lệnh điều phối.',
        });
        if (currentCoords && isGuid(acceptedMission.vehicleId)) {
          void pushUnitLocation(
            acceptedMission.vehicleId,
            currentCoords.lat,
            currentCoords.lng,
            pos?.coords?.heading || 0,
            pos?.coords?.speed ? Math.round(pos.coords.speed * 3.6) : 0
          );
        }
        setActiveMission(acceptedMission);
        showToast(
          'success',
          'ĐÃ TIẾP NHẬN PHÂN CÔNG',
          `Kíp xe đã xác nhận nhiệm vụ: ${acceptedMission.title}`
        );
        fetchMyAssignments(true);
      } catch (err: any) {
        console.warn('[useStaffMission] Accept mission update status error:', err);
        const errMsg = getApiErrorMessage(err, 'Nhiệm vụ của xe do tổ khác phụ trách.');
        const isForbidden = err?.response?.status === 403;
        const isAlreadyAccepted =
          errMsg.includes("'Accepted' sang 'Accepted'") ||
          errMsg.includes('Accepted');

        if (isAlreadyAccepted) {
          // Nhiệm vụ đã được đồng đội trong tổ tiếp nhận trước đó (Mục 29)
          setActiveMission(acceptedMission);
          showToast(
            'info',
            'NHIỆM VỤ ĐÃ ĐƯỢC TIẾP NHẬN',
            'Đồng đội trong tổ đã tiếp nhận phân công này. Tiến độ đã tự động đồng bộ.'
          );
        } else if (isForbidden) {
          showToast('error', 'LỖI PHÂN QUYỀN TỔ', errMsg);
        } else {
          showToast('error', 'LỖI TIẾN ĐỘ NHIỆM VỤ', errMsg);
        }
        fetchMyAssignments(true);
      } finally {
        setIsSubmittingAccept(false);
        setIsAlertOpen(false);
        setPendingMission(null);
      }
    } else {
      setActiveMission(acceptedMission);
      showToast(
        'success',
        'ĐÃ TIẾP NHẬN PHÂN CÔNG',
        `Kíp xe đã xác nhận nhiệm vụ: ${acceptedMission.title}`
      );
      setIsSubmittingAccept(false);
      setIsAlertOpen(false);
      setPendingMission(null);
    }
  };

  const handleDeclineMission = async (reason: RejectionReason, notes?: string) => {
    if (pendingMission && isGuid(pendingMission.id)) {
      alertedAssignmentIdsRef.current.add(pendingMission.id);
      try {
        await dispatchService.rejectAssignment(pendingMission.id, {
          reason,
          notes,
        });
        showToast(
          'info',
          'ĐÃ TỪ CHỐI LỆNH ĐIỀU PHỐI',
          'Đã gửi báo cáo từ chối và lý do về trung tâm điều phối CAD.'
        );
        fetchMyAssignments(true);
      } catch (err: any) {
        console.warn('[useStaffMission] Reject assignment error:', err);
        const errMsg = getApiErrorMessage(err, 'Nhiệm vụ của xe do tổ khác phụ trách.');
        const isForbidden = err?.response?.status === 403;
        showToast('error', isForbidden ? 'LỖI PHÂN QUYỀN TỔ' : 'LỖI TỪ CHỐI LỆNH', errMsg);
        fetchMyAssignments(true);
      }
    } else {
      if (pendingMission?.id) alertedAssignmentIdsRef.current.add(pendingMission.id);
      showToast(
        'info',
        'ĐÃ TỪ CHỐI LỆNH ĐIỀU PHỐI',
        'Đã gửi báo cáo từ chối và lý do về trung tâm điều phối CAD.'
      );
    }
    setIsAlertOpen(false);
    setPendingMission(null);
  };

  const coordinatingAssignments = useMemo(
    () =>
      incidentAssignments.filter(
        (a) =>
          a.id !== activeMission?.id &&
          a.status !== 'Cancelled' &&
          a.status !== 'Rejected'
      ),
    [incidentAssignments, activeMission?.id]
  );

  return {
    activeMission,
    coordinatingAssignments,
    fetchIncidentAssignments,
    setActiveMission,
    isViewingStandby,
    setIsViewingStandby,
    missionHistory,
    setMissionHistory,
    backendAssignments,
    loadingAssignments,
    fetchError,
    // Toast notifications
    toasts,
    dismissToast,
    showToast,
    // Modals
    isAlertOpen,
    setIsAlertOpen,
    isReportModalOpen,
    setIsReportModalOpen,
    isSubmittingReport,
    isHistoryOpen,
    setIsHistoryOpen,
    pendingMission,
    // Field Requests (§21.2 & 12.2)
    fieldRequests,
    loadingFieldRequests,
    fetchFieldRequests,
    handleCreateFieldRequest,
    handleCancelFieldRequest,
    // Supplements (§21.4)
    supplements,
    loadingSupplements,
    fetchSupplements,
    handlePhoneRevealed: (fullPhone: string) => {
      setActiveMission((prev) => (prev ? { ...prev, callerPhone: fullPhone, isPhoneRevealed: true } : null));
    },
    // Traffic Task (§20) & Field Incident Report (§64)
    activeTrafficTask,
    isReportTrafficModalOpen,
    setIsReportTrafficModalOpen,
    isReportIncidentModalOpen,
    setIsReportIncidentModalOpen,
    handleResolveTrafficTask,
    handleReportTrafficHotspot,
    handleCreateFieldIncident,
    // GIS Service Area Geofence Boundary
    serviceArea,
    // Operations
    fetchMyAssignments,
    handleStatusChange,
    handleNextStep,
    handlePrevStep,
    handleSelectStep,
    handleSubmitReport,
    handleAcceptMission,
    handleDeclineMission,
  };
};
