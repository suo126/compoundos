'use client';

import { memo, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pin,
  Plus,
  Trash2,
} from 'lucide-react';
import { ALL_PILLARS, type Pillar, type ToastTone } from '@/types/compound';
import { sanitizeWeeklyCommitments } from '@/lib/storage-hygiene';
import { getTodaySGT, PILLAR_META } from '@/lib/ui-meta';
import {
  filterCommitmentsByWeek,
  getCommitmentWeekContext,
  type CommitmentWeekTarget,
} from '@/lib/weekly-commitments';

export interface WeeklyCommitment {
  id: string;
  week_key: string;
  pillar: Pillar | null;
  trigger_if: string;
  action_then: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

const LOCAL_COMMITMENTS_KEY = 'compoundos_weekly_commitments_local_v1';

function readLocalCommitments(): WeeklyCommitment[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_COMMITMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const { items, dirty } = sanitizeWeeklyCommitments(parsed);
    if (dirty) {
      if (items.length === 0) {
        window.localStorage.removeItem(LOCAL_COMMITMENTS_KEY);
      } else {
        saveLocalCommitments(items);
      }
    }
    return items;
  } catch {
    try {
      window.localStorage.removeItem(LOCAL_COMMITMENTS_KEY);
    } catch {
      // ignore cleanup errors
    }
    return [];
  }
}

function saveLocalCommitments(items: WeeklyCommitment[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_COMMITMENTS_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // ignore quota errors
  }
}

interface WeeklyCommitmentsBarProps {
  /** 'compact' for Today top ribbon (hides itself cleanly when empty); 'full' for WeeklyReviewView */
  mode?: 'compact' | 'full';
  onToast?: (msg: string, xp?: number, tone?: ToastTone) => void;
}

export const WeeklyCommitmentsBar = memo(function WeeklyCommitmentsBar({
  mode = 'compact',
  onToast,
}: WeeklyCommitmentsBarProps) {
  const initialWeekCtx = useMemo(
    () => getCommitmentWeekContext(getTodaySGT()),
    [],
  );
  const [weekTarget, setWeekTarget] = useState<CommitmentWeekTarget>(() =>
    mode === 'full' ? initialWeekCtx.recommendedTarget : 'current',
  );
  const [serverWeekKeys, setServerWeekKeys] = useState<{
    current: string;
    next: string;
    prev: string;
    isWeekend: boolean;
  }>({
    current: initialWeekCtx.currentWeekKey,
    next: initialWeekCtx.nextWeekKey,
    prev: initialWeekCtx.prevWeekKey,
    isWeekend: initialWeekCtx.isWeekend,
  });
  const activeWeekKey =
    weekTarget === 'next' ? serverWeekKeys.next : serverWeekKeys.current;

  const [commitments, setCommitments] = useState<WeeklyCommitment[]>([]);
  const [carryoverCandidates, setCarryoverCandidates] = useState<WeeklyCommitment[]>([]);
  const [configured, setConfigured] = useState<boolean>(true);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding] = useState(mode === 'full');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [triggerIf, setTriggerIf] = useState('');
  const [actionThen, setActionThen] = useState('');
  const [pillar, setPillar] = useState<Pillar>('thinking');

  const fetchCommitments = useCallback(async (targetWeekKey: string) => {
    try {
      const res = await fetch(
        `/api/commitments?week=${encodeURIComponent(targetWeekKey)}`,
        { cache: 'no-store' },
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        week_key?: string;
        current_week_key?: string;
        next_week_key?: string;
        prev_week_key?: string;
        is_weekend?: boolean;
        commitments?: WeeklyCommitment[];
        carryover_candidates?: WeeklyCommitment[];
        configured?: boolean;
      } | null;

      if (res.ok && data?.ok) {
        const nextCurrent = data.current_week_key ?? initialWeekCtx.currentWeekKey;
        const nextNext = data.next_week_key ?? initialWeekCtx.nextWeekKey;
        const nextPrev = data.prev_week_key ?? initialWeekCtx.prevWeekKey;
        setServerWeekKeys({
          current: nextCurrent,
          next: nextNext,
          prev: nextPrev,
          isWeekend: data.is_weekend ?? initialWeekCtx.isWeekend,
        });

        if (data.configured === false) {
          setConfigured(false);
          const localAll = readLocalCommitments();
          setCommitments(filterCommitmentsByWeek(localAll, targetWeekKey));
          setCarryoverCandidates(
            targetWeekKey === nextCurrent
              ? filterCommitmentsByWeek(localAll, nextPrev).filter((c) => !c.completed)
              : [],
          );
        } else {
          setConfigured(true);
          setCommitments(Array.isArray(data.commitments) ? data.commitments : []);
          setCarryoverCandidates(
            Array.isArray(data.carryover_candidates) ? data.carryover_candidates : [],
          );
        }
      } else {
        setConfigured(false);
        const localAll = readLocalCommitments();
        setCommitments(filterCommitmentsByWeek(localAll, targetWeekKey));
        setCarryoverCandidates(
          targetWeekKey === initialWeekCtx.currentWeekKey
            ? filterCommitmentsByWeek(localAll, initialWeekCtx.prevWeekKey).filter(
                (c) => !c.completed,
              )
            : [],
        );
      }
    } catch {
      setConfigured(false);
      const localAll = readLocalCommitments();
      setCommitments(filterCommitmentsByWeek(localAll, targetWeekKey));
      setCarryoverCandidates([]);
    } finally {
      setLoaded(true);
    }
  }, [initialWeekCtx]);

  useEffect(() => {
    void fetchCommitments(activeWeekKey);
  }, [activeWeekKey, fetchCommitments]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const cleanIf = triggerIf.trim().replace(/^(?:如果|若)\s*[：:，,]?\s*/, '');
    const cleanThen = actionThen.trim().replace(/^(?:那么|就|则)\s*[：:，,]?\s*/, '');
    if (!cleanIf || !cleanThen || submitting) return;
    setSubmitting(true);

    const targetLabel = weekTarget === 'next' ? '下周' : '本周';

    try {
      if (!configured) {
        const localItem: WeeklyCommitment = {
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `local-${Date.now()}`,
          week_key: activeWeekKey,
          pillar,
          trigger_if: cleanIf,
          action_then: cleanThen,
          completed: false,
          completed_at: null,
          created_at: new Date().toISOString(),
        };
        const allLocal = readLocalCommitments();
        const nextAll = [localItem, ...allLocal];
        saveLocalCommitments(nextAll);
        setCommitments(filterCommitmentsByWeek(nextAll, activeWeekKey));
        setTriggerIf('');
        setActionThen('');
        onToast?.(`已钉选 If-Then 规则到${targetLabel}（${activeWeekKey} · 本地模式）`);
        return;
      }

      const res = await fetch('/api/commitments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week_key: activeWeekKey,
          pillar,
          trigger_if: cleanIf,
          action_then: cleanThen,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        commitment?: WeeklyCommitment;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.commitment) {
        onToast?.(data?.error ?? '钉选承诺失败，请稍后重试', undefined, 'error');
        return;
      }
      setCommitments((prev) => [...prev, data.commitment!]);
      setTriggerIf('');
      setActionThen('');
      if (mode === 'compact') setAdding(false);
      onToast?.(
        weekTarget === 'next'
          ? `已钉选至下周（${activeWeekKey}），周一清晨自动生效不归零`
          : `已将 If-Then 规则钉选至本周（${activeWeekKey}）`,
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCarryOverToCurrentWeek(item: WeeklyCommitment) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      if (!configured) {
        const allLocal = readLocalCommitments();
        const nextAll = allLocal.map((c) =>
          c.id === item.id ? { ...c, week_key: serverWeekKeys.current } : c,
        );
        saveLocalCommitments(nextAll);
        setCommitments(filterCommitmentsByWeek(nextAll, serverWeekKeys.current));
        setCarryoverCandidates((prev) => prev.filter((c) => c.id !== item.id));
        onToast?.(`已延续至本周（${serverWeekKeys.current}）`);
        return;
      }

      const res = await fetch('/api/commitments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, week_key: serverWeekKeys.current }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        commitment?: WeeklyCommitment;
      } | null;
      if (res.ok && data?.ok && data.commitment) {
        setCommitments((prev) => [...prev, data.commitment!]);
        setCarryoverCandidates((prev) => prev.filter((c) => c.id !== item.id));
        onToast?.(`已延续至本周（${serverWeekKeys.current}）`);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggle(item: WeeklyCommitment) {
    if (busyId) return;
    setBusyId(item.id);
    const nextDone = !item.completed;

    try {
      if (!configured) {
        const allLocal = readLocalCommitments();
        const nextAll = allLocal.map((c) =>
          c.id === item.id
            ? { ...c, completed: nextDone, completed_at: nextDone ? new Date().toISOString() : null }
            : c,
        );
        saveLocalCommitments(nextAll);
        setCommitments(filterCommitmentsByWeek(nextAll, activeWeekKey));
        if (nextDone) onToast?.('本周 If-Then 行为承诺已履约！');
        return;
      }

      const res = await fetch('/api/commitments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, completed: nextDone }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        commitment?: WeeklyCommitment;
      } | null;
      if (res.ok && data?.ok && data.commitment) {
        setCommitments((prev) =>
          prev.map((c) => (c.id === item.id ? data.commitment! : c)),
        );
        if (nextDone) onToast?.('本周 If-Then 行为承诺已履约！');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: WeeklyCommitment) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      if (!configured) {
        const allLocal = readLocalCommitments();
        const nextAll = allLocal.filter((c) => c.id !== item.id);
        saveLocalCommitments(nextAll);
        setCommitments(filterCommitmentsByWeek(nextAll, activeWeekKey));
        return;
      }
      const res = await fetch(`/api/commitments?id=${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setCommitments((prev) => prev.filter((c) => c.id !== item.id));
      }
    } finally {
      setBusyId(null);
    }
  }

  // On Today screen, stay completely invisible when there are no pinned commitments or carryover items
  if (
    mode === 'compact' &&
    (!loaded || (commitments.length === 0 && carryoverCandidates.length === 0 && !adding))
  ) {
    return null;
  }

  const doneCount = commitments.filter((c) => c.completed).length;
  const previewCommitment =
    commitments.find((c) => !c.completed) ?? commitments[0] ?? null;
  const previewRuleText = previewCommitment
    ? `如果 ${previewCommitment.trigger_if.replace(/^(?:如果|若)\s*[：:，,]?\s*/, '')} → 那么 ${previewCommitment.action_then.replace(/^(?:那么|就|则)\s*[：:，,]?\s*/, '')}`
    : carryoverCandidates.length > 0
      ? `上周有 ${carryoverCandidates.length} 条未完成规则可一键延续到本周`
      : '';

  if (mode === 'compact') {
    return (
      <section
        aria-label="本周 If-Then 行为承诺"
        data-weekly-commitments-compact="true"
        className="tactile-card rounded-2xl border-mint-accent/24 px-3 py-1.5"
      >
        <div className="flex min-h-[28px] items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Pin className="h-3.5 w-3.5 shrink-0 text-mint-ink" aria-hidden="true" />
            <span className="shrink-0 whitespace-nowrap text-xs font-bold tracking-tight text-ink">
              本周 If-Then · 已履约{' '}
              <span className="font-mono tabular-nums text-mint-ink">
                {doneCount}/{commitments.length}
              </span>
            </span>
            {previewRuleText && (
              <span
                title={previewRuleText}
                className="min-w-0 flex-1 truncate text-[11.5px] text-ink-2"
              >
                {previewRuleText}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {expanded && (
              <button
                type="button"
                onClick={() => setAdding((v) => !v)}
                className="btn-tertiary inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-[11px] text-ink-muted hover:text-ink sm:min-h-[26px]"
              >
                <Plus className="h-3 w-3" />
                <span>{adding ? '收起表单' : '新增'}</span>
              </button>
            )}
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="btn-secondary inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-ink-2 hover:text-ink sm:min-h-[26px]"
            >
              <span>{expanded ? '收起' : '展开'}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {expanded && (
          <div className="mt-2.5 space-y-2.5 border-t border-hairline pt-2.5">
            {carryoverCandidates.length > 0 && (
              <div className="rounded-xl border border-sky-accent/30 bg-sky-accent/10 p-2.5 text-xs">
                <p className="font-semibold text-sky-ink">
                  上周（{serverWeekKeys.prev}）有 {carryoverCandidates.length} 条未完成规则，可一键延续到本周：
                </p>
                <ul className="mt-2 space-y-1.5">
                  {carryoverCandidates.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-2.5 py-1.5"
                    >
                      <span className="min-w-0 flex-1 break-words text-[11.5px] text-ink-2">
                        如果 {item.trigger_if} → 那么 {item.action_then}
                      </span>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleCarryOverToCurrentWeek(item)}
                        className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold text-ink sm:min-h-[26px]"
                      >
                        <span>延续到本周</span>
                        <ArrowRight className="h-3 w-3 text-mint-ink" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {commitments.length > 0 && (
              <ul className="space-y-1.5">
                {commitments.map((item) => {
                  const pMeta = item.pillar ? PILLAR_META[item.pillar] : null;
                  return (
                    <li
                      key={item.id}
                      className="tactile-well flex items-start justify-between gap-2.5 rounded-xl px-3 py-2 transition"
                    >
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleToggle(item)}
                        aria-pressed={item.completed}
                        className="flex min-h-[36px] min-w-0 flex-1 items-start gap-2.5 text-left"
                      >
                        <span
                          className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            item.completed
                              ? 'border-mint-accent bg-mint-accent text-[var(--ink-dark)]'
                              : 'border-hairline-strong bg-well'
                          }`}
                        >
                          {item.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                        </span>
                        <span className="min-w-0 flex-1 break-words text-xs leading-relaxed">
                          <span className="font-semibold text-amber-ink">如果</span>{' '}
                          <span
                            className={
                              item.completed
                                ? 'line-through decoration-[#98a2be]/75 text-ink-2'
                                : 'text-ink'
                            }
                          >
                            {item.trigger_if.replace(/^(?:如果|若)\s*[：:，,]?\s*/, '')}
                          </span>
                          <span className="mx-1.5 font-mono text-ink-muted">→</span>
                          <span className="font-semibold text-mint-ink">那么</span>{' '}
                          <span
                            className={
                              item.completed
                                ? 'line-through decoration-[#98a2be]/75 text-ink-2'
                                : 'font-semibold text-ink'
                            }
                          >
                            {item.action_then.replace(/^(?:那么|就|则)\s*[：:，,]?\s*/, '')}
                          </span>
                          {pMeta && (
                            <span
                              className={`ml-2 inline-flex items-center gap-1 rounded border px-1.5 py-0 text-[10px] font-semibold ${pMeta.accentBorder} ${pMeta.accentBgSoft} ${pMeta.accentText}`}
                            >
                              {pMeta.shortLabel}
                            </span>
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleDelete(item)}
                        aria-label="删除该 If-Then 规则"
                        title="删除规则"
                        className="flex h-9 w-9 min-h-[36px] shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/15 hover:text-coral-ink"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {adding && (
              <form
                onSubmit={handleAdd}
                className="tactile-well space-y-2.5 rounded-xl p-3"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={triggerIf}
                    onChange={(e) => setTriggerIf(e.target.value)}
                    placeholder="如果…（如：晚饭后想刷手机超过 5 分钟）"
                    aria-label="触发情境 If"
                    maxLength={200}
                    required
                    className="input-obsidian min-h-[40px] rounded-xl px-3 text-xs"
                  />
                  <input
                    type="text"
                    value={actionThen}
                    onChange={(e) => setActionThen(e.target.value)}
                    placeholder="那么…（如：立即开启 10 分钟英语闪卡破冰）"
                    aria-label="执行动作 Then"
                    maxLength={300}
                    required
                    className="input-obsidian min-h-[40px] rounded-xl px-3 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {ALL_PILLARS.map((p) => {
                      const pm = PILLAR_META[p];
                      const active = pillar === p;
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPillar(p)}
                          className={`min-h-[36px] rounded-lg border px-2 text-[11px] font-semibold transition sm:min-h-[30px] ${
                            active
                              ? `${pm.accentBorder} ${pm.accentBgSoft} text-ink`
                              : 'border-hairline bg-well text-ink-muted hover:text-ink'
                          }`}
                        >
                          {pm.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !triggerIf.trim() || !actionThen.trim()}
                    className="btn-mint inline-flex min-h-[36px] items-center gap-1.5 px-3.5 text-xs font-bold disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Pin className="h-3.5 w-3.5" />
                    )}
                    <span>钉选到本周</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="本周 If-Then 行为承诺"
      className="tactile-card rounded-2xl border-mint-accent/22 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Pin className="h-4 w-4 text-mint-ink" />
          <h2 className="text-sm font-bold tracking-tight text-ink">
            {weekTarget === 'next' ? '下周 If-Then 行为承诺' : '本周 If-Then 行为承诺'}
          </h2>
          {activeWeekKey && (
            <span className="rounded-md border border-hairline bg-well px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink-muted">
              {activeWeekKey}
            </span>
          )}
          {commitments.length > 0 && (
            <span
              className={`rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${
                doneCount > 0
                  ? 'border-mint-accent/35 bg-mint-accent/12 text-mint-ink'
                  : 'border-hairline bg-well text-ink-muted'
              }`}
            >
              已履约 {doneCount}/{commitments.length}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="切换本周或下周承诺"
            className="tactile-well inline-flex items-center gap-1 rounded-xl p-0.5 text-[11px]"
          >
            <button
              type="button"
              aria-pressed={weekTarget === 'current'}
              onClick={() => setWeekTarget('current')}
              className={`min-h-[32px] rounded-lg px-2.5 font-semibold transition sm:min-h-[28px] ${
                weekTarget === 'current'
                  ? 'segmented-pill-active text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              本周 ({serverWeekKeys.current.slice(-3)})
            </button>
            <button
              type="button"
              aria-pressed={weekTarget === 'next'}
              onClick={() => setWeekTarget('next')}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 font-semibold transition sm:min-h-[28px] ${
                weekTarget === 'next'
                  ? 'segmented-pill-active text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span>下周 ({serverWeekKeys.next.slice(-3)})</span>
              {serverWeekKeys.isWeekend && (
                <span className="rounded bg-amber-accent/20 px-1 py-0 text-[9.5px] font-bold text-amber-ink">
                  推荐
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {serverWeekKeys.isWeekend && weekTarget === 'next' && (
        <p className="mt-2 rounded-xl border border-amber-accent/30 bg-amber-accent/10 px-3 py-1.5 text-[11px] font-medium text-amber-ink">
          周末复盘已默认切换至「下周 {serverWeekKeys.next}」：现在钉选的规则将在周一自动生效，不再跨周归零。
        </p>
      )}

      {weekTarget === 'current' && carryoverCandidates.length > 0 && (
        <div className="mt-3 rounded-xl border border-sky-accent/30 bg-sky-accent/10 p-3 text-xs">
          <p className="font-semibold text-sky-ink">
            上周（{serverWeekKeys.prev}）有 {carryoverCandidates.length} 条未完成规则，可一键延续到本周：
          </p>
          <ul className="mt-2 space-y-1.5">
            {carryoverCandidates.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-2.5 py-1.5"
              >
                <span className="min-w-0 flex-1 break-words text-[11.5px] text-ink-2">
                  如果 {item.trigger_if} → 那么 {item.action_then}
                </span>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleCarryOverToCurrentWeek(item)}
                  className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold text-ink sm:min-h-[26px]"
                >
                  <span>延续到本周</span>
                  <ArrowRight className="h-3 w-3 text-mint-ink" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {commitments.length > 0 && (
        <ul className="mt-3 space-y-2">
          {commitments.map((item) => {
            const pMeta = item.pillar ? PILLAR_META[item.pillar] : null;
            return (
              <li
                key={item.id}
                className="tactile-well flex items-start justify-between gap-2.5 rounded-xl px-3 py-2.5 transition"
              >
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleToggle(item)}
                  aria-pressed={item.completed}
                  className="flex min-h-[40px] min-w-0 flex-1 items-start gap-2.5 text-left"
                >
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                      item.completed
                        ? 'border-mint-accent bg-mint-accent text-[var(--ink-dark)]'
                        : 'border-hairline-strong bg-well'
                    }`}
                  >
                    {item.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-xs leading-relaxed">
                    <span className="font-semibold text-amber-ink">如果</span>{' '}
                    <span className={item.completed ? 'line-through decoration-[#98a2be]/75 text-ink-2' : 'text-ink'}>
                      {item.trigger_if.replace(/^(?:如果|若)\s*[：:，,]?\s*/, '')}
                    </span>
                    <span className="mx-1.5 font-mono text-ink-muted">→</span>
                    <span className="font-semibold text-mint-ink">那么</span>{' '}
                    <span className={item.completed ? 'line-through decoration-[#98a2be]/75 text-ink-2' : 'font-semibold text-ink'}>
                      {item.action_then.replace(/^(?:那么|就|则)\s*[：:，,]?\s*/, '')}
                    </span>
                    {pMeta && (
                      <span
                        className={`ml-2 inline-flex items-center gap-1 rounded border px-1.5 py-0 text-[10px] font-semibold ${pMeta.accentBorder} ${pMeta.accentBgSoft} ${pMeta.accentText}`}
                      >
                        {pMeta.shortLabel}
                      </span>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleDelete(item)}
                  aria-label="删除该 If-Then 规则"
                  title="删除规则"
                  className="flex h-10 w-10 min-h-[40px] shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/15 hover:text-coral-ink"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {adding && (
        <form
          onSubmit={handleAdd}
          className="tactile-well mt-3 space-y-2.5 rounded-xl p-3"
        >
          <p className="text-[11.5px] font-medium text-ink-2">
            把周复盘提炼出的 1~3 条高杠杆 If-Then 规则钉选到「今日」顶栏，每天打卡复验：
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={triggerIf}
              onChange={(e) => setTriggerIf(e.target.value)}
              placeholder="如果…（如：晚饭后想刷手机超过 5 分钟）"
              aria-label="触发情境 If"
              maxLength={200}
              required
              className="input-obsidian min-h-[42px] rounded-xl px-3 text-xs"
            />
            <input
              type="text"
              value={actionThen}
              onChange={(e) => setActionThen(e.target.value)}
              placeholder="那么…（如：立即开启 10 分钟英语闪卡破冰）"
              aria-label="执行动作 Then"
              maxLength={300}
              required
              className="input-obsidian min-h-[42px] rounded-xl px-3 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {ALL_PILLARS.map((p) => {
                const pm = PILLAR_META[p];
                const active = pillar === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPillar(p)}
                    className={`min-h-[40px] rounded-lg border px-2.5 text-[11px] font-semibold transition sm:min-h-[34px] ${
                      active
                        ? `${pm.accentBorder} ${pm.accentBgSoft} text-ink`
                        : 'border-hairline bg-well text-ink-muted hover:text-ink'
                    }`}
                  >
                    {pm.shortLabel}
                  </button>
                );
              })}
            </div>
            <button
              type="submit"
              disabled={submitting || !triggerIf.trim() || !actionThen.trim()}
              className="btn-mint inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-bold disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pin className="h-3.5 w-3.5" />
              )}
              <span>钉选到本周今日页</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
});
