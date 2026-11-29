import React, { useState } from 'react';
import { Loader2, User, X } from 'lucide-react';
import { inputClass, labelClass } from '../common/styles';
import { useDebouncedValue, useServiceQuery } from '../common/hooks';
import { accountAdminService } from '../../../services/admin/accountAdminService';
import { actorRoleLabel } from './auditMeta';
import { useTranslation } from '../../../i18n';

export interface ActorOption {
  id: string;
  label: string;
}

const MIN_SEARCH = 2;

/**
 * Ô "Người thao tác" của trang Nhật ký: gõ tên / email → chọn một tài khoản (backend lọc `actorId`). Đã chọn thì hiện
 * thẻ tên kèm nút bỏ. AI / Hệ thống không có tài khoản → không chọn được ở đây, lọc qua ô Hành động.
 */
export const ActorFilter: React.FC<{ value: ActorOption | null; onChange: (value: ActorOption | null) => void }> = ({
  value,
  onChange,
}) => {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const search = useDebouncedValue(text.trim());
  const active = search.length >= MIN_SEARCH;
  const query = useServiceQuery(
    () => (active ? accountAdminService.searchUsers(search) : Promise.resolve([])),
    `actor-search:${active ? search : ''}`
  );
  const results = query.data ?? [];

  const pick = (option: ActorOption) => {
    onChange(option);
    setText('');
    setOpen(false);
  };

  return (
    <div className="space-y-1.5">
      <label className={labelClass}>{t('admin.monitoring.audit.actor')}</label>
      {value ? (
        <div className={`${inputClass} flex items-center gap-2`}>
          <User className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="flex-1 min-w-0 truncate font-semibold text-slate-900">{value.label}</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={t('admin.monitoring.audit.actorFilter.clear')}
            title={t('admin.monitoring.audit.actorFilter.clear')}
            className="p-0.5 rounded text-slate-400 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
            placeholder={t('admin.monitoring.audit.actorFilter.placeholder')}
            role="combobox"
            aria-expanded={open && active}
            aria-autocomplete="list"
            className={`${inputClass} pl-9`}
          />
          {open && active && (
            <ul
              role="listbox"
              className="absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1"
            >
              {query.loading && results.length === 0 ? (
                <li className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('admin.monitoring.audit.actorFilter.searching')}
                </li>
              ) : query.error ? (
                <li className="px-3 py-2 text-xs text-red-600">{query.error}</li>
              ) : results.length === 0 ? (
                <li className="px-3 py-2 text-xs text-slate-500">{t('admin.monitoring.audit.actorFilter.noResult')}</li>
              ) : (
                results.map((user) => (
                  <li key={user.id} role="option" aria-selected={false}>
                    <button
                      type="button"
                      // Chọn trước khi ô nhập mất focus (onBlur đóng danh sách).
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick({ id: user.id, label: user.fullName || user.email })}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50"
                    >
                      <span className="block text-sm font-semibold text-slate-900 truncate">{user.fullName || user.email}</span>
                      <span className="block text-[11px] text-slate-500 truncate">
                        {actorRoleLabel(user.role)} · {user.email}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
      <p className="text-[11px] text-slate-500">{t('admin.monitoring.audit.actorFilter.hint')}</p>
    </div>
  );
};
