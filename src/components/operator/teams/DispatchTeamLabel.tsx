import React, { useState } from 'react';
import { AlertTriangle, Crown, Users } from 'lucide-react';
import { TEAM_FUNCTION_META } from './teamFunction';
import { MIN_TEAM_SIZE } from '../../../data/dispatchConfig';
import type { StationTeam } from '../../../types/stationTeam';
import type { Vehicle } from '../../../types/vehicle';
import { useDispatchStore } from '../../../context/DispatchContext';
import { useTranslation } from '../../../i18n';
import { MembersToggle, TeamMemberChips } from './TeamMemberChips';

interface DispatchTeamLabelProps {
  team: StationTeam;
  vehicle: Vehicle;
  /** §34: tên tổ chốt trên lượt điều xe (có thể khác tên hiện tại nếu tổ vừa đổi tên). */
  name?: string;
  /** Dòng phụ dưới cùng (khoảng cách, trạng thái, ETA…), đứng sau biển số xe. */
  detail?: React.ReactNode;
  /** "N người ▾" bấm để bung danh sách thành viên (họ tên + mã NV) — giống tổ gợi ý. */
  showMembers?: boolean;
  /** Đứng trong nhóm chức năng của kế hoạch (tiêu đề nhóm đã ghi chức năng) → ẩn nhãn. */
  hideFunction?: boolean;
}

/** Tổ trong Dispatch Panel: tên tổ + chức năng (theo loại xe), tổ trưởng / số người, biển số xe ghi nhỏ. */
export const DispatchTeamLabel: React.FC<DispatchTeamLabelProps> = ({
  team,
  vehicle,
  name,
  detail,
  showMembers = false,
  hideFunction = false,
}) => {
  const { t } = useTranslation();
  const { unitTypeLabel } = useDispatchStore();
  const [membersOpen, setMembersOpen] = useState(false);
  const fn = TEAM_FUNCTION_META[vehicle.type];
  const FnIcon = fn.icon;
  const leader = team.members.find((m) => m.crewRole === 'commander');
  const size = team.members.length;
  const understaffed = size < MIN_TEAM_SIZE;
  // Tổ nhiều xe: các xe còn lại của tổ (cùng nhân sự) — để Operator biết giao xe này là dùng tổ đó.
  const otherPlates = team.vehiclePlates.filter((_, i) => team.vehicleIds[i] !== vehicle.id);

  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[13px] font-bold text-slate-900 truncate">{name ?? team.name}</span>
        {/* Tên theo danh mục loại xe (VD "Xe thang") — nhóm xe chung (chữa cháy / cứu hộ / cấp cứu) chỉ quyết định màu, icon. */}
        {!hideFunction && (
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-px rounded border text-[10px] font-bold whitespace-nowrap shrink-0 ${fn.badgeClass}`}
          >
            <FnIcon className="w-3 h-3" />
            {unitTypeLabel(vehicle.unitType)}
          </span>
        )}
      </div>
      <p
        className={`flex items-center gap-1 text-[11px] truncate ${understaffed ? 'font-semibold text-amber-600' : 'text-slate-500'}`}
      >
        {understaffed ? (
          <AlertTriangle className="w-3 h-3 shrink-0" />
        ) : leader ? (
          <Crown className="w-3 h-3 text-amber-500 shrink-0" />
        ) : (
          <Users className="w-3 h-3 shrink-0" />
        )}
        <span className="truncate">
          {leader?.fullName ? `${leader.fullName} · ` : ''}
          {showMembers && size > 0 ? (
            <MembersToggle open={membersOpen} onToggle={() => setMembersOpen((v) => !v)}>
              {understaffed
                ? t('liveMap.teamLabel.understaffed', { size, min: MIN_TEAM_SIZE })
                : t('liveMap.teamLabel.members', { count: size })}
            </MembersToggle>
          ) : understaffed ? (
            t('liveMap.teamLabel.understaffed', { size, min: MIN_TEAM_SIZE })
          ) : (
            t('liveMap.teamLabel.members', { count: size })
          )}
        </span>
      </p>
      {showMembers && membersOpen && size > 0 && <TeamMemberChips members={team.members} className="py-0.5" />}
      <p className="text-[11px] text-slate-500 truncate">
        <span className="font-mono-data">{vehicle.plate}</span>
        {otherPlates.length > 0 && (
          <span title={t('liveMap.teamLabel.sameTeamTitle', { plates: otherPlates.join(', ') })}>
            {' '}
            {t('liveMap.teamLabel.sameTeam', { plates: otherPlates.join(', ') })}
          </span>
        )}
        {detail}
      </p>
    </div>
  );
};
