import { describe, expect, it, vi } from 'vitest';
import { coolDownInfo, coolDownRemainingText, coolDownTitle } from '@/utils/coolDown';
import {
  clearCreateIncidentDraft,
  loadCreateIncidentDraft,
  saveCreateIncidentDraft,
  type CreateIncidentDraft,
} from '@/components/operator/livemap/createIncidentDraft';
import { t } from '../setup/render';

describe('coolDown (BR-27 hồi sức sau nghiệm thu)', () => {
  const unit = (o: Record<string, unknown> = {}) =>
    ({ status: 'CoolDown', coolDownUntil: null, updatedAt: null, lastLocationUpdateAt: null, ...o }) as never;

  it('không phải Hồi sức → null', () => {
    expect(coolDownInfo(unit({ status: 'Available', coolDownUntil: '2026-12-01T10:00:00Z' }), 5)).toBeNull();
  });

  it('dd1f509: API trả coolDownUntil → giờ chính xác (không ước lượng)', () => {
    expect(coolDownInfo(unit({ coolDownUntil: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T09:00:00Z' }), 5)).toEqual({
      until: Date.parse('2026-12-01T10:00:00Z'),
      estimated: false,
    });
  });

  it('thiếu coolDownUntil → ước lượng từ updatedAt (hoặc lastLocationUpdateAt) + số phút cấu hình', () => {
    expect(coolDownInfo(unit({ updatedAt: '2026-12-01T09:00:00Z' }), 5)).toEqual({
      until: Date.parse('2026-12-01T09:05:00Z'),
      estimated: true,
    });
    expect(coolDownInfo(unit({ lastLocationUpdateAt: '2026-12-01T09:00:00Z' }), 10)).toEqual({
      until: Date.parse('2026-12-01T09:10:00Z'),
      estimated: true,
    });
    // Không biết mốc / chưa tải được cấu hình → không đoán.
    expect(coolDownInfo(unit(), 5)).toBeNull();
    expect(coolDownInfo(unit({ updatedAt: '2026-12-01T09:00:00Z' }), null)).toBeNull();
  });

  it('chữ còn lại: làm tròn lên phút; quá giờ → "sắp xong" (chờ job backend chuyển Sẵn sàng)', () => {
    const now = Date.parse('2026-12-01T09:00:00Z');
    expect(coolDownRemainingText({ until: now + 61_000, estimated: false }, now)).toBe(t('vehicles.coolDown.remaining', { count: 2 }));
    expect(coolDownRemainingText({ until: now - 1, estimated: false }, now)).toBe(t('vehicles.coolDown.almostDone'));
  });

  it('tooltip: "lúc" (chính xác) / "khoảng" (ước lượng) + số phút cấu hình', () => {
    const until = new Date(2026, 11, 1, 9, 5).getTime();
    const time = new Date(until).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    expect(coolDownTitle({ until, estimated: false })).toBe(t('vehicles.coolDown.readyAt', { time }));
    expect(coolDownTitle({ until, estimated: true }, 5)).toBe(
      `${t('vehicles.coolDown.readyAround', { time })}. ${t('vehicles.coolDown.configured', { minutes: 5 })}`,
    );
  });
});

describe('createIncidentDraft (nháp form Operator tạo sự cố)', () => {
  const draft = (o: Partial<CreateIncidentDraft> = {}): Omit<CreateIncidentDraft, 'savedAt'> => ({
    userId: 'op1',
    position: { lat: 10.84, lng: 106.8 },
    address: 'Đường D1',
    addressTyped: false,
    source: 'PhoneCall',
    category: 'fire',
    typeCode: 'FireExplosion',
    severity: 2,
    notes: 'Khói đen',
    reporterName: '',
    reporterPhone: '',
    title: '',
    description: '',
    mediaUrls: [],
    ...o,
  });

  it('lưu sessionStorage kèm giờ lưu; chỉ trả cho đúng tài khoản', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    try {
      saveCreateIncidentDraft(draft());
      expect(loadCreateIncidentDraft('op1')).toEqual({ ...draft(), savedAt: '2026-12-01T09:00:00.000Z' });
      expect(loadCreateIncidentDraft('op2')).toBeNull();
      expect(loadCreateIncidentDraft(null)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('xóa nháp; dữ liệu hỏng → null', () => {
    saveCreateIncidentDraft(draft());
    clearCreateIncidentDraft();
    expect(loadCreateIncidentDraft('op1')).toBeNull();
    sessionStorage.setItem('resq.operator.createIncidentDraft', '{hỏng');
    expect(loadCreateIncidentDraft('op1')).toBeNull();
  });
});
