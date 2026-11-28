import React from 'react';
import { Filter } from 'lucide-react';
import { actorNameLabel, actorRoleLabel } from './auditMeta';
import type { ActorOption } from './ActorFilter';
import { useTranslation } from '../../../i18n';

/**
 * Ô "Người thao tác" trong bảng nhật ký. Có tài khoản → bấm tên để lọc theo người đó (không mở drawer của dòng).
 * AI / Hệ thống không có tài khoản → chỉ hiện chữ.
 */
export const ActorCell: React.FC<{
  entry: { actorId: string | null; actorName: string | null; actorRole: string | null };
  onFilterActor?: (actor: ActorOption) => void;
}> = ({ entry, onFilterActor }) => {
  const { t } = useTranslation();
  const name = actorNameLabel(entry.actorName, entry.actorRole);
  const role = <div className="text-[11px] text-slate-500">{actorRoleLabel(entry.actorRole)}</div>;
  if (!entry.actorId || !onFilterActor) {
    return (
      <>
        <div className="font-semibold text-slate-900">{name}</div>
        {role}
      </>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={(ev) => {
          ev.stopPropagation();
          onFilterActor({ id: entry.actorId!, label: name });
        }}
        onKeyDown={(ev) => ev.stopPropagation()}
        title={t('admin.monitoring.audit.actorFilter.filterBy', { name })}
        className="group inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-red-700 hover:underline underline-offset-2 text-left"
      >
        {name}
        <Filter className="w-3 h-3 text-slate-300 group-hover:text-red-600 shrink-0" />
      </button>
      {role}
    </>
  );
};
