import React from 'react';
import { BarChart3 } from 'lucide-react';
import {
  aiVoteModelName,
  aiVotePercent,
  sortedIncidentTypeProbabilities,
  type AiIncidentTypeKey,
  type AiModelProbabilityDto,
  type IncidentTypeProbabilities,
} from '../../../types/aiVote';
import { dateLocale, useTranslation } from '../../../i18n';

const TYPE_COLOR: Record<AiIncidentTypeKey, { bar: string; dot: string }> = {
  fire: { bar: 'bg-red-500', dot: 'bg-red-500' },
  accident: { bar: 'bg-amber-500', dot: 'bg-amber-500' },
  none: { bar: 'bg-slate-300', dot: 'bg-slate-400' },
};

/**
 * Thanh phân bố xác suất 3 nhóm (Cháy nổ / Tai nạn / Không có sự cố) từ softmax của một classifier.
 */
export const ProbabilityDistributionBars: React.FC<{
  probabilities: IncidentTypeProbabilities;
  className?: string;
}> = ({ probabilities, className = '' }) => {
  const { t } = useTranslation();
  const items = sortedIncidentTypeProbabilities(probabilities);
  const locale = dateLocale();

  const labelOf = (key: AiIncidentTypeKey) =>
    key === 'none' ? t('incidents.aiVotes.none') : t(`enums.category.${key}`);

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div
        className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
        role="img"
        aria-label={items
          .map((item) => `${labelOf(item.key)} ${aiVotePercent(item.value).toLocaleString(locale)}%`)
          .join(', ')}
      >
        {items.map(({ key, value }) =>
          value > 0 ? (
            <div
              key={key}
              className={TYPE_COLOR[key].bar}
              style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }}
            />
          ) : null,
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
        {items.map(({ key, value }, idx) => (
          <span
            key={key}
            className={`inline-flex items-center gap-1 ${idx === 0 ? 'font-semibold text-slate-800' : ''}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${TYPE_COLOR[key].dot}`} />
            <span>{labelOf(key)}</span>
            <span className="font-mono-data tabular-nums">
              {aiVotePercent(value).toLocaleString(locale)}%
            </span>
          </span>
        ))}
      </div>
    </div>
  );
};

/**
 * Hiển thị phân bố % xác suất theo từng classifier (YOLO / ResNet-50 / YOLO11n-cls),
 * hoặc thông báo chưa có dữ liệu khi BE chưa trả về phân bố.
 */
export const AiProbabilitiesPanel: React.FC<{
  distributions: AiModelProbabilityDto[];
  className?: string;
}> = ({ distributions, className = '' }) => {
  const { t } = useTranslation();
  const valid = distributions.filter((d) => d.incidentTypeProbabilities !== null);

  return (
    <section
      aria-label={t('incidents.aiProbabilities.title')}
      className={`rounded-lg border border-slate-200 bg-white ${className}`}
    >
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-100 text-xs">
        <BarChart3 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
        <h4 className="font-semibold text-slate-700">{t('incidents.aiProbabilities.title')}</h4>
      </div>
      {valid.length === 0 ? (
        <p className="px-3 py-2.5 text-xs text-slate-400">{t('incidents.aiProbabilities.empty')}</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-xs">
          {valid.map((item) => (
            <li key={`${item.model}-${item.probabilitySource}`} className="px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 min-w-0 break-words">
                  {aiVoteModelName(item.model)}
                </span>
                {item.probabilitySource && (
                  <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400 shrink-0">
                    {item.probabilitySource}
                  </span>
                )}
              </div>
              {item.incidentTypeProbabilities && (
                <ProbabilityDistributionBars probabilities={item.incidentTypeProbabilities} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
