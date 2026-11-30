import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import { showToast } from '../../admin/common/toastStore';

/** Ghi vào clipboard; trang mở qua http + IP LAN (máy demo) không có `navigator.clipboard` → dùng execCommand. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // rơi xuống cách cũ
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Mã sự cố (SC-…) dạng chip nổi bật ở đầu Chi tiết ca / Hồ sơ ca / drawer thẩm định — Operator đọc mã qua bộ đàm,
 * điện thoại nên cần dễ thấy; bấm để sao chép. Backend cũ chưa có mã → không hiện gì.
 */
export const IncidentCodeChip: React.FC<{ code: string | null | undefined; className?: string }> = ({ code, className = '' }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!code) return null;

  const onCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (await copyText(code)) {
      setCopied(true);
      showToast(t('incidents.code.copied', { code }));
    }
  };

  const label = copied ? t('incidents.code.copiedShort') : t('incidents.code.copy');
  return (
    <button
      type="button"
      onClick={onCopy}
      title={label}
      aria-label={`${t('incidents.code.label')} ${code} — ${label}`}
      className={`group inline-flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-md border border-slate-300 bg-slate-100 text-xs font-bold text-slate-800 font-mono-data tabular-nums whitespace-nowrap hover:bg-slate-200 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${className}`}
    >
      {code}
      {copied ? (
        <Check className="w-3 h-3 text-emerald-600" />
      ) : (
        <Copy className="w-3 h-3 text-slate-400 group-hover:text-slate-700" />
      )}
    </button>
  );
};
