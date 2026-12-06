import { describe, expect, it } from 'vitest';
import { mapAssignmentDtoToMission, resolveDispatchVehicleType } from '@/pages/staff/utils/staffMissionUtils';
import type { DispatchAssignmentResponseDto } from '@/types/dispatch';

describe('resolveDispatchVehicleType (icon xe 3D của Staff)', () => {
  it.each([
    ['FireTruck', 'fire_truck'],
    ['LadderTruck', 'ladder_truck'],
    ['Ambulance', 'ambulance'],
    ['HeavyRescueVehicle', 'rescue'],
    ['RescueBoat', 'other'],
    ['UnknownCatalogType', 'other'],
    // Giá trị đã đổi sẵn (mission.vehicleType) đi qua lần nữa vẫn giữ nguyên.
    ['fire_truck', 'fire_truck'],
    ['ladder_truck', 'ladder_truck'],
    ['rescue', 'rescue'],
    ['other', 'other'],
    // Nhãn tiếng Việt: xe thang xét trước chữ "cháy".
    ['Xe thang chữa cháy', 'ladder_truck'],
    ['Xe cứu thương', 'ambulance'],
    ['Xe cứu hộ', 'rescue'],
  ])('%s → %s', (input, expected) => {
    expect(resolveDispatchVehicleType(input)).toBe(expected);
  });

  it('không có loại xe → giữ xe cứu hộ như cũ', () => {
    expect(resolveDispatchVehicleType(undefined)).toBe('rescue');
    expect(resolveDispatchVehicleType('')).toBe('rescue');
  });
});

describe('mapAssignmentDtoToMission: vehicleType', () => {
  const dto = (rescueUnit?: Partial<NonNullable<DispatchAssignmentResponseDto['rescueUnit']>>) =>
    ({
      id: 'a1',
      incidentId: 'i1',
      rescueUnitId: 'u1',
      status: 'Dispatched',
      dispatchedAt: '2026-12-06T10:00:00Z',
      incidentSeverity: 'Level2',
      rescueUnit: rescueUnit && { id: 'u1', plateNumber: '51A-1', status: 'Dispatched', currentLat: 0, currentLng: 0, stationId: 's1', stationName: 'Trạm 1', ...rescueUnit },
    }) as unknown as DispatchAssignmentResponseDto;

  it('lấy theo loại xe thật của lượt (không còn gán cứng xe cứu hỏa)', () => {
    expect(mapAssignmentDtoToMission(dto({ unitType: 'Ambulance' })).vehicleType).toBe('ambulance');
    expect(mapAssignmentDtoToMission(dto({ unitType: 'LadderTruck' })).vehicleType).toBe('ladder_truck');
  });

  it('lượt không kèm thông tin xe → xe cứu hỏa như trước', () => {
    expect(mapAssignmentDtoToMission(dto()).vehicleType).toBe('fire_truck');
  });
});
