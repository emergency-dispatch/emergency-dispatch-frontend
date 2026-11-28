import { useSyncExternalStore } from 'react';
import type { IncidentCategory, OperatorIncidentSource, SeverityLevel } from '../../../types/incident';
import type { PickedPoint } from './MapPickLocation';

/**
 * Bản nháp form "Tạo sự cố": Operator hay bị ngắt giữa chừng (leo thang, thông báo, chuyển tab) → rời đi thì giữ nháp,
 * quay lại mở form là điền lại. Chỉ nút Hủy / X mới xóa. Lưu sessionStorage: sống qua tải lại trang, mất khi đóng tab;
 * gắn với tài khoản để người khác đăng nhập cùng tab không thấy.
 */
export interface CreateIncidentDraft {
  userId: string;
  savedAt: string;
  position: PickedPoint | null;
  address: string;
  addressTyped: boolean;
  source: OperatorIncidentSource | null;
  category: Exclude<IncidentCategory, 'unknown'> | null;
  typeCode: string | null;
  severity: SeverityLevel | null;
  notes: string;
  reporterName: string;
  reporterPhone: string;
  title: string;
  description: string;
  mediaUrls: string[];
}

const STORAGE_KEY = 'resq.operator.createIncidentDraft';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const readRaw = (): string | null => {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

export const loadCreateIncidentDraft = (userId: string | null | undefined): CreateIncidentDraft | null => {
  const raw = readRaw();
  if (!raw || !userId) return null;
  try {
    const draft = JSON.parse(raw) as CreateIncidentDraft;
    return draft.userId === userId ? draft : null;
  } catch {
    return null;
  }
};

export const saveCreateIncidentDraft = (draft: Omit<CreateIncidentDraft, 'savedAt'>) => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...draft, savedAt: new Date().toISOString() }));
  } catch {
    // Hết dung lượng / bị chặn storage → bỏ qua, form vẫn dùng được.
  }
  notify();
};

export const clearCreateIncidentDraft = () => {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // bỏ qua
  }
  notify();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Có nháp của tài khoản này không (nút "Tạo sự cố" trên topbar đổi thành "Tiếp tục bản nháp"). */
export const useHasCreateIncidentDraft = (userId: string | null | undefined): boolean => {
  const raw = useSyncExternalStore(subscribe, readRaw);
  return !!raw && !!loadCreateIncidentDraft(userId);
};
