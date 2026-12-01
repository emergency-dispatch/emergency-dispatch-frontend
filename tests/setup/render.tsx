import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { expect } from 'vitest';
import i18n from '@/i18n';
import { ToastHost } from '@/components/admin/common/ToastHost';

/**
 * Render trong MemoryRouter (trang dùng useSearchParams / Link / useNavigate), kèm `ToastHost` như AdminLayout /
 * OperatorLayout — thông báo thành công của trang là toast (`showToast`), không còn nằm trong trang.
 */
export function renderWithRouter(ui: ReactElement, url = '/') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      {ui}
      <ToastHost />
    </MemoryRouter>,
  );
}

/** Chờ toast thành công có đúng câu `message` (trong vùng `role="status"` của ToastHost). */
export async function expectToast(message: string) {
  const el = await screen.findByText(message);
  expect(el.closest('[role="status"]'), `"${message}" không nằm trong ToastHost`).not.toBeNull();
  return el;
}

/** Dịch key i18n theo ngôn ngữ đang dùng trong test (mặc định vi). */
export const t = (key: string, opts?: Record<string, unknown>) => (i18n.t as unknown as (k: string, o?: object) => string)(key, opts);

/** Trang kết quả phân trang tối giản. */
export const page = <T,>(items: T[], extra: Partial<{ pageIndex: number; totalPages: number; totalCount: number }> = {}) => ({
  items,
  pageIndex: 1,
  pageSize: 10,
  totalCount: items.length,
  totalPages: 1,
  hasPreviousPage: false,
  hasNextPage: false,
  ...extra,
});
