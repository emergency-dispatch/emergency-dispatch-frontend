import { describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { DEFAULT_AVATAR, getAvatarUrl } from '@/utils/avatar';
import { escalationThresholdMinutes, isNightShift } from '@/utils/escalation';
import {
  formatCitizenAreaAlert,
  formatCitizenIncidentStatus,
  formatCountdown,
  formatDateTime,
  formatShortId,
  formatCrewRole,
  formatWaitDuration,
  getActiveTrackingUnits,
  getIncidentVisualMeta,
  hasActiveTrafficJamNear,
  isConfirmedDuplicateIncident,
  maskPhone,
  pickHighlightTrackingUnit,
  resolveAggregateDispatchStatus,
  summarizeDispatchedUnits,
} from '@/utils/incidentFormat';
import { DUPLICATE_RADIUS_M, DUPLICATE_WINDOW_MINUTES, findNearbyIncidents } from '@/utils/nearbyIncidents';
import { getDefaultRouteForRole, isRouteAllowedForRole } from '@/utils/routeUtils';
import {
  DEFAULT_SERVICE_AREA,
  KCN_RADIUS_KM,
  distanceOutsideAreaKm,
  haversineDistanceKm,
  resolveServiceArea,
} from '@/utils/serviceArea';
import { trafficJamAuditDecision } from '@/utils/trafficJamAudit';
import { UserRole } from '@/types/auth';
import { DEFAULT_ESCALATION_SETTINGS } from '@/services/liveMapService';
import { makeIncident } from '../setup/fixtures';

describe('avatar.getAvatarUrl', () => {
  it('trả lại URL hợp lệ nguyên vẹn', () => {
    expect(getAvatarUrl('https://cdn/a.png', 'An')).toBe('https://cdn/a.png');
  });

  it.each([undefined, null, '', '   ', 'null', 'undefined'])('URL rỗng (%s) + có tên → SVG chữ cái đầu', (url: string | null | undefined) => {
    const result = getAvatarUrl(url as string | null | undefined, ' bình ');
    expect(result.startsWith('data:image/svg+xml')).toBe(true);
    expect(result).toContain(`>${encodeURIComponent('B')}</text>`);
  });

  it('không có URL và không có tên → ảnh mặc định', () => {
    expect(getAvatarUrl(null)).toBe(DEFAULT_AVATAR);
    expect(getAvatarUrl('', '   ')).toBe(DEFAULT_AVATAR);
  });
});

describe('escalation', () => {
  const at = (h: number, m = 0) => new Date(2026, 9, 1, h, m).getTime();

  it('ca đêm vắt qua nửa đêm (22:00–06:00)', () => {
    expect(isNightShift(at(23), DEFAULT_ESCALATION_SETTINGS)).toBe(true);
    expect(isNightShift(at(3), DEFAULT_ESCALATION_SETTINGS)).toBe(true);
    expect(isNightShift(at(22, 0), DEFAULT_ESCALATION_SETTINGS)).toBe(true);
    expect(isNightShift(at(6, 0), DEFAULT_ESCALATION_SETTINGS)).toBe(false);
    expect(isNightShift(at(12), DEFAULT_ESCALATION_SETTINGS)).toBe(false);
  });

  it('ca đêm không vắt qua nửa đêm', () => {
    const settings = { ...DEFAULT_ESCALATION_SETTINGS, nightStart: '01:00', nightEnd: '05:30' };
    expect(isNightShift(at(0, 59), settings)).toBe(false);
    expect(isNightShift(at(1), settings)).toBe(true);
    expect(isNightShift(at(5, 29), settings)).toBe(true);
    expect(isNightShift(at(5, 30), settings)).toBe(false);
  });

  it('chuỗi giờ lỗi được coi là 0', () => {
    const settings = { ...DEFAULT_ESCALATION_SETTINGS, nightStart: 'x', nightEnd: '06:00' };
    expect(isNightShift(at(0), settings)).toBe(true);
  });

  it('ngưỡng leo thang theo ca', () => {
    expect(escalationThresholdMinutes(at(12), DEFAULT_ESCALATION_SETTINGS)).toBe(5);
    expect(escalationThresholdMinutes(at(23), DEFAULT_ESCALATION_SETTINGS)).toBe(2.5);
  });
});

describe('incidentFormat', () => {
  it('maskPhone che giữa số điện thoại', () => {
    expect(maskPhone('0981234456')).toBe('098***456');
    expect(maskPhone('+84 98-123-4456')).toBe('849***456');
    expect(maskPhone('12345')).toBe('12345');
  });

  it('formatCountdown làm tròn lên và không âm', () => {
    expect(formatCountdown(105_000)).toBe('1:45');
    expect(formatCountdown(1)).toBe('0:01');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-5000)).toBe('0:00');
    expect(formatCountdown(600_000)).toBe('10:00');
  });

  it('formatWaitDuration tiếng Việt', () => {
    expect(formatWaitDuration(45_000)).toBe('Vừa xong');
    expect(formatWaitDuration(-1)).toBe('Vừa xong');
    expect(formatWaitDuration(12 * 60_000)).toBe('12 phút');
    expect(formatWaitDuration(3 * 3600_000)).toBe('3 giờ');
    expect(formatWaitDuration((3 * 60 + 5) * 60_000)).toBe('3 giờ 5 phút');
    expect(formatWaitDuration(2 * 86400_000)).toBe('2 ngày');
    expect(formatWaitDuration((3 * 24 + 11) * 3600_000)).toBe('3 ngày 11 giờ');
  });

  it('formatWaitDuration theo ngôn ngữ đang chọn', async () => {
    await i18n.changeLanguage('en');
    expect(formatWaitDuration(12 * 60_000)).toBe(i18n.t('common.duration.minutes', { m: 12 }));
    expect(formatWaitDuration(12 * 60_000)).not.toContain('phút');
  });

  it('formatDateTime có ngày/tháng/năm và giờ', () => {
    const iso = new Date(2026, 9, 22, 23, 41).toISOString();
    const text = formatDateTime(iso);
    expect(text).toContain('22');
    expect(text).toContain('10');
    expect(text).toContain('2026');
    expect(text).toContain('23');
    expect(text).toContain('41');
  });

  describe('getIncidentVisualMeta', () => {
    it('không có sự cố → Tín hiệu SOS', () => {
      expect(getIncidentVisualMeta(null)).toMatchObject({ category: 'other', label: 'Tín hiệu SOS' });
      expect(getIncidentVisualMeta(undefined).category).toBe('other');
    });

    it('ưu tiên eventType từ backend', () => {
      expect(getIncidentVisualMeta({ eventType: 'FireExplosion' })).toMatchObject({ category: 'fire', label: 'Hỏa hoạn & Cháy nổ' });
      expect(getIncidentVisualMeta({ eventType: 'TrafficAccident' })).toMatchObject({
        category: 'accident',
        label: 'Tai nạn giao thông',
      });
    });

    it('dùng eventType / incidentType trong aiClassification', () => {
      expect(getIncidentVisualMeta({ aiClassification: { eventType: 'FireExplosion' } }).category).toBe('fire');
      expect(getIncidentVisualMeta({ aiClassification: { incidentType: 'fire' } }).category).toBe('fire');
      expect(getIncidentVisualMeta({ aiClassification: { incidentType: 'accident' } }).category).toBe('accident');
    });

    it('suy từ hazardTags khi AI thành công', () => {
      expect(getIncidentVisualMeta({ aiClassification: { isSuccess: true, hazardTags: ['SMOKE'] } }).category).toBe('fire');
      expect(getIncidentVisualMeta({ aiClassification: { isSuccess: true, hazardTags: ['Tai nạn'] } }).category).toBe(
        'accident',
      );
      expect(getIncidentVisualMeta({ aiClassification: { isSuccess: true, hazardTags: null } }).category).toBe('other');
    });

    it('bỏ qua hazardTags khi AI thất bại', () => {
      expect(getIncidentVisualMeta({ aiClassification: { isSuccess: false, hazardTags: ['fire'] } }).category).toBe('other');
    });
  });

  it.each([
    ['Dispatched', 'Xe đang đến'],
    ['InProgress', 'Đang cứu hộ'],
    ['Verified', 'Đã tiếp nhận'],
    ['Completed', 'Đã hoàn thành'],
    ['Resolved', 'Đã hoàn thành'],
    ['Cancelled', 'Đã hủy'],
    ['Linked', 'Chờ tiếp nhận'],
    ['Pending', 'Chờ tiếp nhận'],
    ['AiProcessing', 'Chờ tiếp nhận'],
    ['AiProcessed', 'Chờ tiếp nhận'],
    [null, 'Chờ tiếp nhận'],
    ['Weird', 'Chờ tiếp nhận'],
  ])('formatCitizenIncidentStatus(%s) → %s', (status: string | null, label: string) => {
    expect(formatCitizenIncidentStatus(status)).toBe(label);
  });

  describe('formatShortId', () => {
    it('rút gọn GUID dài thành 8 ký tự đầu viết hoa kèm prefix #', () => {
      expect(formatShortId('64da9ab4-da11-4632-b2b2-df702031bfab')).toBe('#64DA9AB4');
      expect(formatShortId('#64da9ab4-da11-4632-b2b2-df702031bfab')).toBe('#64DA9AB4');
    });

    it('hỗ trợ prefix tùy biến hoặc rỗng', () => {
      expect(formatShortId('64da9ab4-da11-4632-b2b2-df702031bfab', '')).toBe('64DA9AB4');
    });

    it('giữ nguyên mã sự cố có định dạng INC-', () => {
      expect(formatShortId('INC-2026-0012')).toBe('#INC-2026-0012');
      expect(formatShortId('inc-42')).toBe('#INC-42');
    });

    it('giữ nguyên mã ngắn <= 8 ký tự', () => {
      expect(formatShortId('m1')).toBe('#m1');
      expect(formatShortId('report-1')).toBe('#report-1');
    });

    it('xử lý chuỗi rỗng và null an toàn', () => {
      expect(formatShortId(null)).toBe('');
      expect(formatShortId('')).toBe('');
      expect(formatShortId(undefined)).toBe('');
    });
  });

  describe('formatCrewRole', () => {
    it('chuẩn hóa vai trò từ backend enum sang tiếng Việt', () => {
      expect(formatCrewRole('Rescuer')).toBe('Chiến sĩ cứu hộ');
      expect(formatCrewRole('rescuer')).toBe('Chiến sĩ cứu hộ');
      expect(formatCrewRole('Driver')).toBe('Lái xe');
      expect(formatCrewRole('driver')).toBe('Lái xe');
      expect(formatCrewRole('Medic')).toBe('Y sĩ cấp cứu');
      expect(formatCrewRole('medic')).toBe('Y sĩ cấp cứu');
      expect(formatCrewRole('Commander')).toBe('Chỉ huy kíp');
      expect(formatCrewRole('commander')).toBe('Chỉ huy kíp');
      expect(formatCrewRole('Firefighter')).toBe('Chiến sĩ cứu hỏa');
      expect(formatCrewRole('RescueStaff')).toBe('Cán bộ cứu hộ');
      expect(formatCrewRole('Operator')).toBe('Điều phối viên');
      expect(formatCrewRole('Admin')).toBe('Quản trị viên');
    });

    it('giữ nguyên chuỗi tiếng Việt đã dịch hoặc không xác định', () => {
      expect(formatCrewRole('Chỉ Huy Xe Phản Ứng Cứu Hộ')).toBe('Chỉ Huy Xe Phản Ứng Cứu Hộ');
      expect(formatCrewRole('Chiến sĩ cứu hộ')).toBe('Chiến sĩ cứu hộ');
      expect(formatCrewRole('Chuyên gia')).toBe('Chuyên gia');
    });

    it('xử lý chuỗi rỗng và null an toàn', () => {
      expect(formatCrewRole(null)).toBe('');
      expect(formatCrewRole(undefined)).toBe('');
      expect(formatCrewRole('')).toBe('');
      expect(formatCrewRole('   ')).toBe('');
    });
  });

  describe('multi-unit citizen tracking aggregation', () => {
    it('ưu tiên đội chi viện đã tới hiện trường hoặc gần hơn thay vì khóa cứng xe đầu tiên', () => {
      const tracking: any = {
        incidentId: 'inc-1',
        incidentTitle: 'Tai nạn',
        incidentAddress: 'KCN',
        incidentLat: 10.8,
        incidentLng: 106.8,
        incidentStatus: 'InProgress',
        incidentSeverity: 'Level3',
        dispatchStatus: 'EnRoute',
        routeTrajectory: [],
        distanceKm: 6,
        estimatedArrivalMinutes: 12,
        units: [
          {
            assignmentId: 'a1',
            rescueUnitId: 'u1',
            plateNumber: '51A-111.11',
            vehicleLat: 10.81,
            vehicleLng: 106.81,
            routeTrajectory: [],
            distanceKm: 6,
            estimatedArrivalMinutes: 12,
            dispatchStatus: 'EnRoute',
          },
          {
            assignmentId: 'a2',
            rescueUnitId: 'u2',
            plateNumber: '51B-222.22',
            vehicleLat: 10.8,
            vehicleLng: 106.8,
            routeTrajectory: [],
            distanceKm: 0,
            estimatedArrivalMinutes: 0,
            dispatchStatus: 'OnScene',
          },
        ],
      };

      expect(getActiveTrackingUnits(tracking)).toHaveLength(2);
      expect(resolveAggregateDispatchStatus(tracking)).toBe('OnScene');
      expect(pickHighlightTrackingUnit(getActiveTrackingUnits(tracking))?.plateNumber).toBe('51B-222.22');

      const pendingTracking = { ...tracking, dispatchStatus: 'PendingDispatch', units: [] };
      expect(getActiveTrackingUnits(pendingTracking)).toEqual([]);

      expect(
        summarizeDispatchedUnits([
          { plateNumber: '51A-111.11', unitType: 'FireTruck', status: 'OnScene' },
          { plateNumber: '51B-222.22', unitType: 'Ambulance', status: 'Completed' },
        ])
      ).toEqual({ total: 2, completedCount: 1, activeCount: 1, onSceneCount: 1 });
    });
  });
});

describe('nearbyIncidents.findNearbyIncidents', () => {
  const now = new Date('2026-10-01T10:00:00Z').getTime();
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();
  const point = { lat: 10.8441, lng: 106.8089 };

  it('lọc theo bán kính, thời gian, trạng thái và sắp xếp gần nhất trước', () => {
    const far = makeIncident({ id: 'far', lat: 10.86, lng: 106.8089, createdAt: minutesAgo(5) });
    const near = makeIncident({ id: 'near', lat: 10.8442, lng: 106.8089, createdAt: minutesAgo(10) });
    const mid = makeIncident({ id: 'mid', lat: 10.847, lng: 106.8089, createdAt: minutesAgo(1) });
    const old = makeIncident({ id: 'old', createdAt: minutesAgo(DUPLICATE_WINDOW_MINUTES + 1) });
    const done = makeIncident({ id: 'done', status: 'completed', createdAt: minutesAgo(1) });
    const approved = makeIncident({ id: 'approved', status: 'approved', lat: 10.8443, createdAt: minutesAgo(2) });

    const result = findNearbyIncidents([far, near, mid, old, done, approved], point, now);
    expect(result.map((r) => r.incident.id)).toEqual(['near', 'approved', 'mid']);
    expect(result[0].distanceM).toBeLessThanOrEqual(DUPLICATE_RADIUS_M);
    expect(result[0].minutesAgo).toBe(10);
  });

  it('sự cố ở tương lai có minutesAgo = 0', () => {
    const future = makeIncident({ createdAt: new Date(now + 60_000).toISOString() });
    expect(findNearbyIncidents([future], point, now)[0].minutesAgo).toBe(0);
  });

  it('danh sách rỗng', () => {
    expect(findNearbyIncidents([], point, now)).toEqual([]);
  });
});

describe('routeUtils', () => {
  it.each([
    [UserRole.RescueStaff, '/staff'],
    [UserRole.Operator, '/dashboard/command-center/live-map'],
    [UserRole.Admin, '/admin/overview'],
    [UserRole.Citizen, '/'],
    ['admin', '/admin/overview'],
    ['operator', '/dashboard/command-center/live-map'],
    ['staff', '/staff'],
    [undefined, '/'],
  ])('getDefaultRouteForRole(%s) → %s', (role: string | UserRole | undefined, path: string) => {
    expect(getDefaultRouteForRole(role)).toBe(path);
  });

  it('trang gốc / rỗng luôn được phép', () => {
    expect(isRouteAllowedForRole(undefined)).toBe(true);
    expect(isRouteAllowedForRole('')).toBe(true);
    expect(isRouteAllowedForRole('/', UserRole.Citizen)).toBe(true);
  });

  it.each(['/login', '/register', '/signup', '/forgot-password', '/unauthorized', '/login/x'])(
    'không redirect về trang auth %s',
    (path: string) => {
      expect(isRouteAllowedForRole(path, UserRole.Admin)).toBe(false);
    },
  );

  it('/loginx không bị coi là trang auth', () => {
    expect(isRouteAllowedForRole('/loginx', UserRole.Citizen)).toBe(true);
  });

  it('phân quyền theo vùng', () => {
    expect(isRouteAllowedForRole('/dashboard/x', UserRole.Operator)).toBe(true);
    expect(isRouteAllowedForRole('/dashboard/x', UserRole.Admin)).toBe(false);
    expect(isRouteAllowedForRole('/admin/stations', UserRole.Admin)).toBe(true);
    expect(isRouteAllowedForRole('/admin/stations', UserRole.Operator)).toBe(false);
    expect(isRouteAllowedForRole('/staff', UserRole.RescueStaff)).toBe(true);
    expect(isRouteAllowedForRole('/staff', UserRole.Admin)).toBe(false);
    expect(isRouteAllowedForRole('/staff', UserRole.Citizen)).toBe(false);
    expect(isRouteAllowedForRole('/profile', UserRole.Citizen)).toBe(true);
  });
});

describe('serviceArea', () => {
  it('resolveServiceArea dùng mặc định khi thiếu cấu hình', () => {
    expect(resolveServiceArea(null)).toEqual({
      name: DEFAULT_SERVICE_AREA.name,
      lat: DEFAULT_SERVICE_AREA.centerLat,
      lng: DEFAULT_SERVICE_AREA.centerLng,
      radiusKm: KCN_RADIUS_KM,
      polygons: [],
    });
  });

  it('resolveServiceArea lấy tâm và bán kính từ cấu hình', () => {
    const area = resolveServiceArea({ enabled: true, name: 'X', centerLat: 10, centerLng: 106, radiusKm: 99 });
    expect(area).toEqual({ name: 'X', lat: 10, lng: 106, radiusKm: 99, polygons: [] });
  });

  it('resolveServiceArea coi tọa độ 0 là chưa cấu hình', () => {
    const area = resolveServiceArea({ enabled: true, name: null, centerLat: 0, centerLng: 0, radiusKm: 1 });
    expect(area.lat).toBe(DEFAULT_SERVICE_AREA.centerLat);
    expect(area.name).toBe(DEFAULT_SERVICE_AREA.name);
  });

  it('haversineDistanceKm', () => {
    expect(haversineDistanceKm(10, 106, 10, 106)).toBe(0);
    // 1 độ vĩ ≈ 111.19 km
    expect(haversineDistanceKm(10, 106, 11, 106)).toBeCloseTo(111.19, 1);
  });

  it('distanceOutsideAreaKm', () => {
    const area = resolveServiceArea();
    expect(distanceOutsideAreaKm({ lat: area.lat, lng: area.lng }, area)).toBe(0);
    // ~5.56 km về phía bắc → ngoài ~1.1 km
    expect(distanceOutsideAreaKm({ lat: area.lat + 0.05, lng: area.lng }, area)).toBeCloseTo(1.1, 1);
    // vừa chớm ra ngoài → tối thiểu 0.1
    const justOutside = area.lat + (KCN_RADIUS_KM + 0.001) / 111.19;
    expect(distanceOutsideAreaKm({ lat: justOutside, lng: area.lng }, area)).toBe(0.1);
  });
});

describe('trafficJamAuditDecision', () => {
  it('đọc quyết định ùn tắc từ newStateJson', () => {
    expect(trafficJamAuditDecision('StatusChanged', '{"trafficJamStatus":"Confirmed"}')).toBe('Confirmed');
    expect(trafficJamAuditDecision('StatusChanged', '{"trafficJamStatus":"Dismissed"}')).toBe('Dismissed');
  });

  it('trả null cho các trường hợp khác', () => {
    expect(trafficJamAuditDecision('Verified', '{"trafficJamStatus":"Confirmed"}')).toBeNull();
    expect(trafficJamAuditDecision('StatusChanged', null)).toBeNull();
    expect(trafficJamAuditDecision('StatusChanged', undefined)).toBeNull();
    expect(trafficJamAuditDecision('StatusChanged', '{"trafficJamStatus":"Suspected"}')).toBeNull();
    expect(trafficJamAuditDecision('StatusChanged', 'not json')).toBeNull();
    expect(trafficJamAuditDecision('StatusChanged', 'null')).toBeNull();
    expect(trafficJamAuditDecision('StatusChanged', '"str"')).toBeNull();
  });
});

describe('isConfirmedDuplicateIncident', () => {
  it('chỉ trả true khi đã được Operator xác nhận trùng (Cancelled + Duplicate + có sự cố gốc)', () => {
    expect(isConfirmedDuplicateIncident('Cancelled', 'Duplicate', 'parent-1')).toBe(true);
    expect(isConfirmedDuplicateIncident('Cancelled', 1, 'parent-1')).toBe(true);
    expect(isConfirmedDuplicateIncident('Cancelled', 'Trùng sự cố khác', 'parent-1')).toBe(true);
    // Báo cáo mới tự gom (Linked) chưa xác nhận -> KHÔNG được phép đọc sự cố gốc (403 BE)
    expect(isConfirmedDuplicateIncident('Linked', null, 'parent-1')).toBe(false);
    expect(isConfirmedDuplicateIncident('Cancelled', 'FalseAlarm', 'parent-1')).toBe(false);
    expect(isConfirmedDuplicateIncident('Cancelled', 'Duplicate', null)).toBe(false);
  });
});

describe('formatCitizenAreaAlert & hasActiveTrafficJamNear', () => {
  it('chỉ kèm khuyến cáo ùn tắc khi Operator đã xác nhận có điểm ùn tắc đang hoạt động', () => {
    const fireNoJam = formatCitizenAreaAlert({
      eventType: 'FireExplosion',
      area: 'Đường D1, Khu Công nghệ cao',
      lang: 'vi',
      hasTrafficJam: false,
    });
    expect(fireNoJam.title).toBe('Cảnh báo hỏa hoạn');
    expect(fireNoJam.headline).toBe('Có hỏa hoạn tại Đường D1, Khu Công nghệ cao.');
    expect(fireNoJam.trafficAdvisory).toBeNull();
    expect(fireNoJam.mapTrafficNote).toBeNull();
    expect(fireNoJam.fullPushBody).toBe('Có hỏa hoạn tại Đường D1, Khu Công nghệ cao.');

    const accWithJam = formatCitizenAreaAlert({
      eventType: 'TrafficAccident',
      rawMessage: 'Có sự cố tại Ngã tư Thủ Đức.',
      lang: 'vi',
      hasTrafficJam: true,
    });
    expect(accWithJam.title).toBe('Cảnh báo tai nạn giao thông');
    expect(accWithJam.headline).toBe('Có tai nạn giao thông tại Ngã tư Thủ Đức.');
    expect(accWithJam.trafficAdvisory).toContain('ùn tắc');
    expect(accWithJam.mapTrafficNote).toContain('ùn tắc');

    const accEn = formatCitizenAreaAlert({
      eventType: 'TrafficAccident',
      area: 'D1 Street, SHTP',
      lang: 'en',
      hasTrafficJam: true,
    });
    expect(accEn.headline).toBe('Traffic accident reported at D1 Street, SHTP.');
    expect(accEn.mapTrafficNote).toContain('congestion');

    expect(
      hasActiveTrafficJamNear(
        { id: 'inc-1', latitude: 10.8441, longitude: 106.8089 },
        [{ id: 'h1', latitude: 10.8445, longitude: 106.8091, isActive: true, status: 'Active' }]
      )
    ).toBe(true);
    expect(
      hasActiveTrafficJamNear(
        { id: 'inc-1', latitude: 10.8441, longitude: 106.8089 },
        [{ id: 'h2', latitude: 10.8445, longitude: 106.8091, isActive: false, status: 'Resolved' }]
      )
    ).toBe(false);
    expect(
      hasActiveTrafficJamNear(
        { id: 'inc-1', latitude: 10.8441, longitude: 106.8089 },
        [{ id: 'h3', latitude: 10.9, longitude: 106.9, isActive: true, status: 'Active' }]
      )
    ).toBe(false);
  });
});
