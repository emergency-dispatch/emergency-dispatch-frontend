import React from 'react';
import { ArrowUp, Check, Vote } from 'lucide-react';
import {
  aiVoteModelName,
  aiVotePercent,
  aiVoteStatus,
  aiVoteTally,
  aiVoteUpgrade,
  type AiModelProbabilityDto,
  type AiModelVoteDto,
  type AiVoteStatus,
  type IncidentTypeProbabilities,
} from '../../../types/aiVote';
import { dateLocale, useTranslation } from '../../../i18n';
import { ProbabilityDistributionBars } from './AiProbabilitiesPanel';

const STATUS_CLASS: Record<AiVoteStatus, string> = {
  reference: 'text-indigo-700',
  agree: 'text-emerald-700',
  belowThreshold: 'text-amber-700',
  differentType: 'text-amber-700',
  unavailable: 'text-slate-400',
};

/** So tên model giữa phiếu và `modelProbabilities` (bỏ hậu tố "(7 levels)", không phân biệt hoa thường). */
const modelKey = (model: string) => aiVoteModelName(model).trim().toLowerCase();

/**
 * §42 — phiếu của 3 AI: mỗi dòng một model (kết quả, độ tin cậy, có được tính không) và lý do nâng cấp sự cố nếu có.
 * Phân bố % (8f8b7bd) gộp vào từng dòng phiếu: lấy ở phiếu, thiếu thì lấy `distributions` cùng tên model;
 * model có phân bố nhưng không bỏ phiếu (VD YOLO phát hiện) → nhóm "Mô hình khác" cuối khối.
 * Chưa bỏ phiếu (chế độ Single, AI loại ca trước đó, ca cũ) → không hiện gì.
 */
export const AiVotesPanel: React.FC<{
  votes: AiModelVoteDto[] | null;
  /** `aiClassification.modelProbabilities`: bù phân bố cho phiếu thiếu + hiện model không bỏ phiếu. */
  distributions?: AiModelProbabilityDto[];
  /** Ẩn dòng tiêu đề "3 AI bỏ phiếu · x/3 đồng ý" khi khối phía trên đã ghi số phiếu (gắn liền dưới `AutoDispatchNotice`). */
  hideHeader?: boolean;
  className?: string;
}> = ({ votes, distributions = [], hideHeader = false, className = '' }) => {
  const { t } = useTranslation();
  if (!votes) return null;
  const { agree, total } = aiVoteTally(votes);
  const upgrade = aiVoteUpgrade(votes);
  const withBars = distributions.filter(
    (d): d is AiModelProbabilityDto & { incidentTypeProbabilities: IncidentTypeProbabilities } =>
      d.incidentTypeProbabilities !== null,
  );
  const fallback = new Map(withBars.map((d) => [modelKey(d.model), d.incidentTypeProbabilities]));
  const probabilitiesOf = (vote: AiModelVoteDto) =>
    vote.incidentTypeProbabilities ?? fallback.get(modelKey(vote.model)) ?? null;
  const voteKeys = new Set(votes.map((v) => modelKey(v.model)));
  const otherModels = withBars.filter((d) => !voteKeys.has(modelKey(d.model)));

  const resultOf = (vote: AiModelVoteDto) => {
    if (!vote.isAvailable || !vote.incidentType) return '—';
    if (vote.incidentType === 'none') return t('incidents.aiVotes.none');
    const type = t(`enums.category.${vote.incidentType}`);
    const level = vote.severity;
    return level === 1 || level === 2 || level === 3 ? `${type} · ${t(`enums.severityShort.level${level}`)}` : type;
  };

  return (
    <section aria-label={t('incidents.aiVotes.title')} className={`rounded-lg border border-slate-200 bg-white ${className}`}>
      {!hideHeader && (
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-100 text-xs">
          <Vote className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <h4 className="font-semibold text-slate-700">{t('incidents.aiVotes.title')}</h4>
          <span className={`ml-auto font-bold ${agree > 1 ? 'text-emerald-700' : 'text-amber-700'}`}>
            {t('incidents.aiVotes.tally', { agree, total })}
          </span>
        </div>
      )}
      <ul className="divide-y divide-slate-100 text-xs">
        {votes.map((vote, index) => {
          const status = aiVoteStatus(vote, index, votes);
          const probabilities = probabilitiesOf(vote);
          return (
            <li key={vote.model} className="grid grid-cols-[1fr_auto] gap-x-3 px-3 py-2">
              <span className="font-semibold text-slate-800 min-w-0 break-words">{aiVoteModelName(vote.model)}</span>
              <span
                // Lỗi kỹ thuật của model (tiếng Anh, từ backend) chỉ để tra cứu.
                title={status === 'unavailable' ? vote.error ?? undefined : undefined}
                className={`inline-flex items-center gap-1 justify-end font-semibold ${STATUS_CLASS[status]}`}
              >
                {status === 'agree' && <Check className="w-3.5 h-3.5 shrink-0" />}
                {t(`incidents.aiVotes.status.${status}`)}
              </span>
              <span className="text-slate-600">{resultOf(vote)}</span>
              <span className="text-right font-mono-data text-slate-600">
                {vote.isAvailable && vote.confidence !== null
                  ? `${aiVotePercent(vote.confidence).toLocaleString(dateLocale())}%`
                  : ''}
              </span>
              {vote.isAvailable && (
                probabilities ? (
                  <ProbabilityDistributionBars
                    probabilities={probabilities}
                    className="col-span-2 mt-1.5 pt-1.5 border-t border-slate-100"
                  />
                ) : (
                  <p className="col-span-2 mt-1 text-[11px] text-slate-400">
                    {t('incidents.aiProbabilities.voteUnavailable')}
                  </p>
                )
              )}
            </li>
          );
        })}
      </ul>
      {otherModels.length > 0 && (
        <div className="border-t border-slate-200 text-xs">
          <p className="px-3 pt-2 text-[11px] font-semibold text-slate-500">{t('incidents.aiVotes.otherModels')}</p>
          <ul className="divide-y divide-slate-100">
            {otherModels.map((item) => (
              <li key={`${item.model}-${item.probabilitySource}`} className="px-3 py-2 space-y-1.5">
                <span title={item.probabilitySource || undefined} className="block font-semibold text-slate-800 break-words">
                  {aiVoteModelName(item.model)}
                </span>
                <ProbabilityDistributionBars probabilities={item.incidentTypeProbabilities} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {upgrade && (
        <p className="flex items-start gap-1.5 px-3 py-2 border-t border-slate-100 text-[11px] text-amber-800 bg-amber-50 rounded-b-lg">
          <ArrowUp className="w-3.5 h-3.5 shrink-0" />
          {t('incidents.aiVotes.upgrade', {
            from: t(`enums.severityShort.level${upgrade.from}`),
            to: t(`enums.severityShort.level${upgrade.to}`),
          })}
        </p>
      )}
    </section>
  );
};
