import { dateLocale } from '../../i18n';

/** Giờ của thông báo: trong ngày chỉ hiện giờ:phút, ngày khác kèm ngày/tháng. Dùng chung chuông Operator + Admin. */
export const formatNotificationTime = (iso: string) => {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString(dateLocale(), { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
};
