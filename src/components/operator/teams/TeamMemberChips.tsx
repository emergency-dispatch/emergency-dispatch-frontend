import React from 'react';
import { AlertTriangle, ChevronDown, Crown } from 'lucide-react';
import type { TeamMember } from '../../../types/stationTeam';
import { useTranslation } from '../../../i18n';

/** Tổ trưởng đứng đầu, còn lại theo tên. */
function sortTeamMembers(members: TeamMember[]): TeamMember[] {
  return [...members].sort((a, b) => {
    if (a.crewRole === 'commander' && b.crewRole !== 'commander') return -1;
    if (b.crewRole === 'commander' && a.crewRole !== 'commander') return 1;
    return (a.fullName ?? '').localeCompare(b.fullName ?? '', 'vi');
  });
}

/**
 * Thành viên hiện tại của tổ (họ tên + mã NV) dạng chip — Operator biết ai đang đi / gọi ai.
 * Backend không ghi ai thực sự lên xe ở từng lượt → đây là danh sách tổ lúc này, không phải lúc phát lệnh.
 */
export const TeamMemberChips: React.FC<{ members: TeamMember[]; className?: string }> = ({ members, className = '' }) => {
  const { t } = useTranslation();
  const sorted = sortTeamMembers(members);
  const hasLeader = sorted.some((m) => m.crewRole === 'commander');

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      {sorted.map((m) => {
        const isLeader = m.crewRole === 'commander';
        return (
          <span
            key={m.staffId}
            title={isLeader ? t('liveMap.teamLabel.leader') : undefined}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] leading-none whitespace-nowrap ${
              isLeader ? 'border-amber-200 bg-amber-50 text-slate-900 font-semibold' : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {isLeader && <Crown className="w-3 h-3 text-amber-500 shrink-0" />}
            {m.fullName || t('liveMap.teamLabel.unnamed')}
            {m.staffCode && <span className="font-mono-data text-[10px] font-normal text-slate-400">{m.staffCode}</span>}
          </span>
        );
      })}
      {sorted.length > 0 && !hasLeader && (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-600">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          {t('liveMap.teamLabel.noLeader')}
        </span>
      )}
    </div>
  );
};

/**
 * Chữ "N người ▾" bấm để bung / thu danh sách thành viên (dùng chung tổ gợi ý + tổ đã giao).
 * Nằm trong thẻ bấm-để-chọn tổ → chặn lan sự kiện, bấm vào không chọn / bỏ chọn tổ.
 */
export const MembersToggle: React.FC<{ open: boolean; onToggle: () => void; children: React.ReactNode }> = ({
  open,
  onToggle,
  children,
}) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-expanded={open}
      title={open ? t('liveMap.teamLabel.hideMembers') : t('liveMap.teamLabel.showMembers')}
      className="inline-flex items-center gap-0.5 rounded underline decoration-dotted underline-offset-2 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
    >
      {children}
      <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
};
