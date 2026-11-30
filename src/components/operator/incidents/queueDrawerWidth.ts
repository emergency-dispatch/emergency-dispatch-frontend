/**
 * Độ rộng chung của các drawer ở Hàng đợi (thẩm định, bước Điều xe, xem nhanh ca AI đã điều phối) để chuyển qua lại
 * giữa các tab không bị lệch. Màn < 1280 px: tối đa 896 px; từ 1280 px: 70% màn, tối đa 1100 px (luôn ≥ 896 px).
 */
export const QUEUE_DRAWER_WIDTH = 'w-full max-w-4xl xl:max-w-none xl:w-[min(1100px,70vw)]';
