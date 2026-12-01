import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, CircleCheck, CircleAlert, Copy, X } from 'lucide-react';
import { labelClass } from './styles';
import { useTranslation } from '../../../i18n';
import { useNow } from '../../../hooks/useNow';
import { coolDownRemainingText, coolDownTitle, type CoolDownInfo } from '../../../utils/coolDown';

export const FormField: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  /** Lỗi kiểm tra của trường — hiện chữ đỏ thay cho hint. */
  error?: string | null;
  children: React.ReactNode;
}> = ({ label, required, hint, error, children }) => (
  <div className="space-y-1.5">
    <label className={labelClass}>
      {label}
      {required && ' *'}
    </label>
    {children}
    {error ? (
      <p role="alert" className="text-[11px] font-medium text-red-600">
        {error}
      </p>
    ) : (
      hint && <p className="text-[11px] text-slate-500">{hint}</p>
    )}
  </div>
);

/**
 * Dải thông báo trong trang, dùng cho LỖI. Thành công → `showToast` (toastStore). Kiểu 'success' chỉ còn cho câu nhắc nằm
 * trong form thêm thiết bị liên tiếp (components/equipment/EquipmentFormDrawer).
 */
export type NoticeState = { kind: 'success' | 'error'; message: string } | null;

export const Notice: React.FC<{ notice: NoticeState; onClose?: () => void }> = ({ notice, onClose }) => {
  const { t } = useTranslation();
  if (!notice) return null;
  const isError = notice.kind === 'error';
  const Icon = isError ? CircleAlert : CircleCheck;
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border text-sm ${
        isError ? 'bg-red-50 border-red-200 text-red-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
      }`}
    >
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <span className="flex-1">{notice.message}</span>
      {onClose && (
        <button onClick={onClose} aria-label={t('common.dismissNotice')} className="shrink-0 opacity-60 hover:opacity-100">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

/** Nút bị khóa vẫn hiện tooltip lý do (title trên button disabled không hiện ở mọi trình duyệt). */
export const LockableButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { lockedReason?: string | null }
> = ({ lockedReason, title, disabled, ...props }) => (
  <span title={lockedReason ?? title} className="inline-flex">
    <button {...props} disabled={disabled || !!lockedReason} aria-label={props['aria-label']} />
  </span>
);

export const Pagination: React.FC<{
  pageIndex: number;
  totalPages: number;
  totalCount: number;
  onChange: (page: number) => void;
}> = ({ pageIndex, totalPages, totalCount, onChange }) => {
  const { t } = useTranslation();
  return (
  <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
    <span className="font-mono-data">{t('common.recordCount', { count: totalCount })}</span>
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => onChange(pageIndex - 1)}
        disabled={pageIndex <= 1}
        aria-label={t('common.previousPage')}
        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <span className="px-2 font-mono-data">
        {pageIndex} / {totalPages}
      </span>
      <button
        onClick={() => onChange(pageIndex + 1)}
        disabled={pageIndex >= totalPages}
        aria-label={t('common.nextPage')}
        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  </div>
  );
};

export const DrawerShell: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  /**
   * Panel phụ (VD bản đồ lớn) đặt ở vùng trống giữa sidebar Admin và drawer — chỉ hiện ≥ xl (1280px).
   * Bấm vào panel không đóng drawer (chỉ bấm nền mờ còn lại mới đóng).
   */
  aside?: React.ReactNode;
}> = ({ title, onClose, children, footer, onSubmit, aside }) => {
  const { t } = useTranslation();
  return (
  // display:contents — trang hay đặt drawer trong khối space-y-*: margin-top của space-y đẩy nền tối + panel (fixed) xuống 16px.
  <div className="contents">
    <div className="fixed inset-0 bg-black/60 z-[1400]" onClick={onClose} />
    {aside && (
      <div
        className="hidden xl:flex fixed z-[1401] flex-col"
        // Drawer rộng max-w-lg (32rem); --admin-sidebar-w do AdminLayout đặt (ngoài Admin thì 0).
        style={{ top: 24, bottom: 24, left: 'calc(var(--admin-sidebar-w, 0px) + 24px)', right: 'calc(32rem + 24px)' }}
      >
        {aside}
      </div>
    )}
    <aside className="fixed top-0 right-0 h-full w-full max-w-lg bg-white border-l border-slate-200 z-[1401] flex flex-col shadow-2xl shadow-slate-900/20 animate-drawer-in">
      <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200">
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <button
          onClick={onClose}
          className="p-2 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100"
          aria-label={t('common.close')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
        {/* Chừa đáy rộng hơn (và vùng an toàn của máy có thanh home) để nút không sát mép cửa sổ. */}
        <div className="shrink-0 px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] border-t border-slate-200 grid grid-cols-2 gap-3">
          {footer}
        </div>
      </form>
    </aside>
  </div>
  );
};

export const DrawerFooter: React.FC<{ onCancel: () => void; submitLabel: string; submitting: boolean; canSubmit: boolean }> = ({
  onCancel,
  submitLabel,
  submitting,
  canSubmit,
}) => {
  const { t } = useTranslation();
  return (
  <>
    <button
      type="button"
      onClick={onCancel}
      className="py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm transition-colors"
    >
      {t('common.cancel')}
    </button>
    <button
      type="submit"
      disabled={!canSubmit || submitting}
      className="py-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors"
    >
      {submitting ? t('common.saving') : submitLabel}
    </button>
  </>
  );
};

export const ConfirmModal: React.FC<{
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  confirmDisabled?: boolean;
  submitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ title, children, confirmLabel, confirmDisabled, submitting, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  return (
  // !m-0: trang đặt hộp thoại trong khối space-y-* thì margin-top của space-y đẩy nền tối (fixed) xuống 16px.
  <div className="fixed inset-0 !m-0 z-[1500] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
    <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
      <h3 className="text-base font-bold text-slate-900">{title}</h3>
      <div className="text-sm text-slate-600 space-y-3">{children}</div>
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={onCancel}
          className="py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm transition-colors"
        >
          {t('common.cancel')}
        </button>
        <button
          onClick={onConfirm}
          disabled={confirmDisabled || submitting}
          className="py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors"
        >
          {submitting ? t('common.processing') : confirmLabel}
        </button>
      </div>
    </div>
  </div>
  );
};

/**
 * Nhãn trạng thái xe. `coolDown` (BR-27, xe đang hồi sức) → thêm "· còn N phút" và tooltip giờ sẵn sàng lại.
 * `recoveryMinutes` = số phút hồi sức Admin cấu hình, chỉ để ghi trong tooltip.
 */
export const VehicleStatusBadge: React.FC<{
  label: string;
  color: string;
  coolDown?: CoolDownInfo | null;
  recoveryMinutes?: number | null;
}> = ({ label, color, coolDown, recoveryMinutes }) => (
  <span
    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-bold font-mono-data whitespace-nowrap"
    style={{ color, backgroundColor: `${color}14`, borderColor: `${color}55` }}
    title={coolDown ? coolDownTitle(coolDown, recoveryMinutes) : undefined}
  >
    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
    {label}
    {coolDown && <CoolDownRemaining info={coolDown} />}
  </span>
);

/** "· còn N phút" — tách riêng để chỉ nhãn xe đang hồi sức mới chạy đồng hồ (popup xe Live Map dùng lại). */
export const CoolDownRemaining: React.FC<{ info: CoolDownInfo }> = ({ info }) => {
  const now = useNow(15_000);
  return <span className="font-semibold opacity-80">· {coolDownRemainingText(info, now)}</span>;
};

/**
 * §38: Guid kỹ thuật (id bản ghi, entityId) — rút gọn 8 ký tự + "…", tooltip là Guid đầy đủ, nút sao chép.
 * Mã nghiệp vụ (SC-…, NV-…) hiển thị ở dòng chính; Guid chỉ để tra cứu kỹ thuật.
 */
export const GuidText: React.FC<{ value: string; className?: string }> = ({ value, className = '' }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    navigator.clipboard
      ?.writeText(value)
      .then(() => setCopied(true))
      .catch(() => undefined);
  };
  return (
    <span className={`inline-flex items-center gap-1 font-mono-data text-xs text-slate-500 ${className}`}>
      <span title={value}>{value.length > 8 ? `${value.slice(0, 8)}…` : value}</span>
      <button
        type="button"
        onClick={copy}
        title={copied ? t('admin.common.copied') : t('admin.common.copyId')}
        aria-label={copied ? t('admin.common.copied') : t('admin.common.copyId')}
        className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
      >
        {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
      </button>
    </span>
  );
};
