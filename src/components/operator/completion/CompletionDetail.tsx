import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock3, History, Loader2, Map as MapIcon, MapPin, RefreshCw } from 'lucide-react';
import { SeverityBadge } from '../incidents/SeverityBadge';
import { IncidentAuditTimeline } from '../incidents/IncidentAuditTimeline';
import { TeamCompletionCard } from './TeamCompletionCard';
import { EvidenceLightbox } from './EvidenceLightbox';
import { completionMilestones, progressOf, type CompletionGroup } from './completionGroups';
import { assignmentPlateLabel } from '../../../types/dispatch';
import { INCIDENT_CATEGORY_META } from '../../../data/incidentMock';
import { formatDateTime, formatWaitDuration } from '../../../utils/incidentFormat';
import type { DispatchAssignmentResponseDto } from '../../../types/dispatch';
import type { Incident } from '../../../types/incident';
import { dateLocale, useTranslation } from '../../../i18n';
import { useDispatchStore } from '../../../context/DispatchContext';
import { IncidentCode } from '../incidents/IncidentCode';

// Viền sáng của thẻ tổ vừa nghiệm thu trong lúc đang xem.
const JUST_SIGNED_MS = 4000;

interface CompletionDetailProps {
  incident: Incident;
  isCompleted: boolean;
  assignments: DispatchAssignmentResponseDto[];
  groups: CompletionGroup[];
  /** Đang tải báo cáo đầy đủ lần đầu (chưa có dữ liệu nào để hiện). */
  loading: boolean;
  error: string | null;
  onReload: () => void;
  /** Màn hẹp: quay về danh sách. */
  onBack: () => void;
  now: number;
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

const firstDispatch = (g: CompletionGroup) =>
  Math.min(...g.assignments.map((a) => (a.dispatchedAt ? new Date(a.dispatchedAt).getTime() : Infinity)));

/** Tab mặc định: tổ vừa ký gần nhất (groups đã xếp tổ đã nộp theo giờ ký mới nhất), chưa ai ký thì tổ đầu. */
const defaultGroup = (groups: CompletionGroup[]) => groups.find((g) => g.state === 'submitted') ?? groups[0] ?? null;

/** Tổ chờ → đã ký thì `key` đổi (team:… → report:…) → tìm lại theo tổ để không mất tab đang mở. */
const findGroup = (groups: CompletionGroup[], key: string, teamId: string | null) =>
  groups.find((g) => g.key === key) ?? (teamId ? groups.find((g) => g.teamId === teamId) : undefined) ?? null;

export const CompletionDetail: React.FC<CompletionDetailProps> = ({
  incident,
  isCompleted,
  assignments,
  groups,
  loading,
  error,
  onReload,
  onBack,
  now,
}) => {
  const { t } = useTranslation();
  const { incidentKindLabel } = useDispatchStore();
  const navigate = useNavigate();
  const [showHistory, setShowHistory] = useState(false);
  const [lightbox, setLightbox] = useState<{
    urls: string[];
    index: number;
    caption: string;
    variant: 'photo' | 'signature';
  } | null>(null);

  const category = INCIDENT_CATEGORY_META[incident.category];
  const CategoryIcon = category.icon;
  const milestones = useMemo(() => completionMilestones(assignments), [assignments]);
  const progress = progressOf(groups);

  // Tab tổ đang mở (≥ 2 tổ). Giữ theo sự cố; chọn một lần lúc mở sự cố, sau đó không tự đổi khi tổ khác ký.
  const [selected, setSelected] = useState<{ incidentId: string; key: string; teamId: string | null } | null>(null);
  // Tổ vừa ký trong lúc đang xem tab khác → chấm "mới" trên tab, mất khi mở tab đó.
  const [unseen, setUnseen] = useState<Set<string>>(new Set());
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const tabGroups = useMemo(
    // Thứ tự tab cố định theo lúc giao xe → tab không nhảy chỗ khi một tổ chuyển từ "chờ" sang "đã ký".
    () => [...groups].sort((a, b) => firstDispatch(a) - firstDispatch(b) || a.key.localeCompare(b.key)),
    [groups]
  );
  const ownSelection = selected?.incidentId === incident.id ? selected : null;
  const activeGroup =
    (ownSelection && findGroup(groups, ownSelection.key, ownSelection.teamId)) ?? defaultGroup(groups);

  // Chốt tab mặc định lần đầu có dữ liệu của sự cố này (để tổ ký sau không kéo màn sang tab khác).
  useEffect(() => {
    if (loading || ownSelection) return;
    const g = defaultGroup(groups);
    if (g) setSelected({ incidentId: incident.id, key: g.key, teamId: g.teamId });
  }, [loading, ownSelection, groups, incident.id]);

  const selectGroup = (g: CompletionGroup) => {
    setSelected({ incidentId: incident.id, key: g.key, teamId: g.teamId });
    setUnseen((prev) => {
      if (!prev.has(g.key)) return prev;
      const next = new Set(prev);
      next.delete(g.key);
      return next;
    });
  };

  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const nextIndex = (index + step + tabGroups.length) % tabGroups.length;
    selectGroup(tabGroups[nextIndex]);
    tabRefs.current[nextIndex]?.focus();
  };

  // Tổ chuyển sang "Đã nghiệm thu" trong lúc đang xem (realtime) → làm nổi thẻ / tab đó vài giây.
  const [justSigned, setJustSigned] = useState<Set<string>>(new Set());
  const seenRef = useRef<{ incidentId: string; keys: Set<string> } | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    // Chưa có dữ liệu → chưa bắt đầu theo dõi (dữ liệu tải về lần đầu không phải "vừa ký").
    if (loading) return;
    const submitted = new Set(groups.filter((g) => g.state === 'submitted').map((g) => g.key));
    const seen = seenRef.current;
    seenRef.current = { incidentId: incident.id, keys: submitted };
    if (!seen || seen.incidentId !== incident.id) {
      setUnseen(new Set());
      return;
    }
    const fresh = [...submitted].filter((k) => !seen.keys.has(k));
    if (fresh.length === 0) return;
    setJustSigned((prev) => new Set([...prev, ...fresh]));
    // Tab đang mở thì người dùng đã thấy; các tab khác mới cần chấm "mới".
    const freshHidden = fresh.filter((k) => {
      const g = groups.find((x) => x.key === k);
      return !(selected?.incidentId === incident.id && (selected.key === k || (!!g?.teamId && g.teamId === selected.teamId)));
    });
    if (freshHidden.length > 0) setUnseen((prev) => new Set([...prev, ...freshHidden]));
    // Không hủy hẹn giờ khi `groups` đổi tiếp (cập nhật realtime khác) — chỉ hủy lúc rời màn.
    timersRef.current.push(
      setTimeout(() => setJustSigned((prev) => new Set([...prev].filter((k) => !fresh.includes(k)))), JUST_SIGNED_MS)
    );
    // `selected` chỉ đọc để biết tab đang mở, đổi tab không phải là "có tổ vừa ký".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, incident.id, loading]);

  // Số liệu cộng dồn của các tổ đã nộp (một tổ nhiều xe chỉ có một báo cáo).
  const totals = useMemo(
    () =>
      groups.reduce(
        (acc, g) => ({
          victims: acc.victims + (g.report?.victimsAssistedCount ?? 0),
          photos: acc.photos + (g.report?.evidenceMediaUrls.length ?? 0),
        }),
        { victims: 0, photos: 0 }
      ),
    [groups]
  );
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  const steps = [
    { key: 'received', at: incident.createdAt },
    { key: 'dispatched', at: milestones.dispatchedAt },
    { key: 'arrived', at: milestones.arrivedAt },
    { key: 'completed', at: milestones.completedAt },
  ] as const;

  return (
    <div className="h-full flex flex-col bg-slate-50/60 min-w-0">
      {/* Đầu khung: sự cố là gì, ở đâu, đang ở trạng thái nào */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-5 sm:px-6 pt-4 pb-4 space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="xl:hidden inline-flex items-center gap-1.5 -ml-1 px-1.5 py-1 rounded-md text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-100"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t('incidents.completion.back')}
        </button>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-bold" style={{ color: category.color }}>
                <CategoryIcon className="w-3.5 h-3.5" />
                {incidentKindLabel(incident)}
              </span>
              <SeverityBadge severity={incident.severity} unclassified={incident.aiUnclassified} />
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                }`}
              >
                {isCompleted ? t('incidents.completion.detail.statusCompleted') : t('incidents.completion.detail.statusActive')}
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 leading-snug break-words">{incident.title}</h2>
            <IncidentCode code={incident.code} className="block text-xs font-semibold text-slate-500" />
            <p className="flex items-start gap-1.5 text-xs text-slate-500">
              <MapPin className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
              <span>{incident.area}</span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isCompleted && (
              <button
                type="button"
                onClick={() =>
                  navigate('/dashboard/command-center/live-map', { state: { focusIncidentId: incident.id } })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <MapIcon className="w-3.5 h-3.5" />
                {t('incidents.completion.detail.viewOnMap')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold ${
                showHistory
                  ? 'border-slate-300 bg-slate-100 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {showHistory ? t('incidents.completion.detail.hideHistory') : t('incidents.completion.detail.showHistory')}
            </button>
          </div>
        </div>

        {/* Dòng thời gian: mốc + thời gian kể từ lúc tiếp nhận */}
        <ol className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 pt-1">
          {steps.map((step, i) => {
            const done = !!step.at;
            const elapsed = step.at && i > 0 ? new Date(step.at).getTime() - new Date(incident.createdAt).getTime() : null;
            return (
              <li key={step.key} className="relative pl-4">
                <span
                  aria-hidden
                  className={`absolute left-0 top-1 w-2 h-2 rounded-full ${
                    done ? (step.key === 'completed' ? 'bg-emerald-500' : 'bg-slate-700') : 'border border-dashed border-slate-400'
                  }`}
                />
                <p className="text-[10px] font-mono-data uppercase tracking-wider text-slate-400 font-bold">
                  {t(`incidents.completion.detail.timeline.${step.key}`)}
                </p>
                {step.at ? (
                  <p className="text-xs text-slate-800" title={formatDateTime(step.at)}>
                    <span className="font-mono-data font-semibold">{timeOf(step.at)}</span>
                    {elapsed !== null && elapsed >= 0 && (
                      <span className="ml-1.5 text-slate-400">
                        {t('incidents.completion.detail.timeline.after', { duration: formatWaitDuration(elapsed) })}
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-xs text-slate-400">{t('incidents.completion.detail.timeline.notYet')}</p>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-5 sm:px-6 py-5 space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                onClick={onReload}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold hover:bg-amber-100"
              >
                <RefreshCw className="w-3 h-3" />
                {t('incidents.completion.detail.reload')}
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-300">
              <Loader2 className="w-6 h-6 animate-spin" />
              <p className="text-sm text-slate-500">{t('incidents.completion.loading')}</p>
            </div>
          ) : groups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
              {t('incidents.completion.detail.noAssignments')}
            </p>
          ) : (
            <>
              {/* ≥ 2 tổ (Cấp 3 tới 5 tổ): dòng tổng + mỗi tổ một tab — tab vừa là tiến độ, xem từng tổ không phải cuộn. */}
              {tabGroups.length > 1 && (
                <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-3 pb-2 text-xs">
                    <span
                      className={`font-semibold ${progress.done === progress.total ? 'text-emerald-700' : 'text-slate-800'}`}
                    >
                      {progress.done === progress.total
                        ? t('incidents.completion.detail.allDone')
                        : t('incidents.completion.detail.progressDone', { ...progress })}
                    </span>
                    {progress.done > 0 && (
                      <span className="text-slate-500">
                        {t('incidents.completion.detail.totals', { victims: totals.victims, photos: totals.photos })}
                      </span>
                    )}
                  </div>
                  <div
                    role="tablist"
                    aria-label={t('incidents.completion.detail.teamsLabel')}
                    className="flex overflow-x-auto border-t border-slate-100 px-2"
                  >
                    {tabGroups.map((g, i) => {
                      const active = g.key === activeGroup?.key;
                      const submitted = g.state === 'submitted';
                      const label = g.teamName ?? g.assignments.map((a) => assignmentPlateLabel(a)).join(', ');
                      return (
                        <button
                          key={g.key}
                          ref={(el) => {
                            tabRefs.current[i] = el;
                          }}
                          type="button"
                          role="tab"
                          id={`completion-tab-${g.key}`}
                          aria-selected={active}
                          aria-controls="completion-team-panel"
                          tabIndex={active ? 0 : -1}
                          title={`${label} · ${t(
                            submitted ? 'incidents.completion.team.submittedBadge' : 'incidents.completion.team.pendingBadge'
                          )}`}
                          onClick={() => selectGroup(g)}
                          onKeyDown={(e) => onTabKeyDown(e, i)}
                          className={`relative -mb-px inline-flex items-center gap-1.5 shrink-0 max-w-[12rem] px-3 py-2.5 border-b-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 ${
                            active
                              ? 'border-slate-900 text-slate-900'
                              : 'border-transparent text-slate-500 hover:text-slate-800'
                          } ${justSigned.has(g.key) && !active ? 'bg-emerald-50 motion-safe:animate-pulse' : ''}`}
                        >
                          {submitted ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <Clock3 className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                          )}
                          <span className="truncate">{label}</span>
                          {unseen.has(g.key) && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                              aria-label={t('incidents.completion.detail.newReport')}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {activeGroup && (
                <div
                  id="completion-team-panel"
                  role={tabGroups.length > 1 ? 'tabpanel' : undefined}
                  aria-labelledby={tabGroups.length > 1 ? `completion-tab-${activeGroup.key}` : undefined}
                >
                  <TeamCompletionCard
                    key={activeGroup.key}
                    group={activeGroup}
                    now={now}
                    justSigned={justSigned.has(activeGroup.key)}
                    onOpenMedia={(urls, index, caption, variant = 'photo') =>
                      setLightbox({ urls, index, caption, variant })
                    }
                  />
                </div>
              )}
            </>
          )}

          {showHistory && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <IncidentAuditTimeline incidentId={incident.id} />
            </section>
          )}
        </div>
      </div>

      {lightbox && (
        <EvidenceLightbox
          urls={lightbox.urls}
          startIndex={lightbox.index}
          caption={lightbox.caption}
          variant={lightbox.variant}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};
