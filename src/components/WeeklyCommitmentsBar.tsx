'use client';

import { memo, useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Loader2, Pin, Plus, Trash2 } from 'lucide-react';
import { ALL_PILLARS, type Pillar } from '@/types/compound';
import { sanitizeWeeklyCommitments } from '@/lib/storage-hygiene';
import { PILLAR_META } from '@/lib/ui-meta';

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
  onToast?: (msg: string, xp?: number) => void;
}

export const WeeklyCommitmentsBar = memo(function WeeklyCommitmentsBar({
  mode = 'compact',
  onToast,
}: WeeklyCommitmentsBarProps) {
  const [commitments, setCommitments] = useState<WeeklyCommitment[]>([]);
  const [weekKey, setWeekKey] = useState<string>('');
  const [configured, setConfigured] = useState<boolean>(true);
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(mode === 'full');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [triggerIf, setTriggerIf] = useState('');
  const [actionThen, setActionThen] = useState('');
  const [pillar, setPillar] = useState<Pillar>('thinking');

  const fetchCommitments = useCallback(async () => {
    try {
      const res = await fetch('/api/commitments', { cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        week_key?: string;
        commitments?: WeeklyCommitment[];
        configured?: boolean;
      } | null;

      if (res.ok && data?.ok) {
        setWeekKey(data.week_key ?? '');
        if (data.configured === false) {
          setConfigured(false);
          setCommitments(readLocalCommitments());
        } else {
          setConfigured(true);
          setCommitments(Array.isArray(data.commitments) ? data.commitments : []);
        }
      } else {
        setConfigured(false);
        setCommitments(readLocalCommitments());
      }
    } catch {
      setConfigured(false);
      setCommitments(readLocalCommitments());
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void fetchCommitments();
  }, [fetchCommitments]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const cleanIf = triggerIf.trim().replace(/^(?:如果|若)\s*[：:，,]?\s*/, '');
    const cleanThen = actionThen.trim().replace(/^(?:那么|就|则)\s*[：:，,]?\s*/, '');
    if (!cleanIf || !cleanThen || submitting) return;
    setSubmitting(true);

    try {
      if (!configured) {
        const localItem: WeeklyCommitment = {
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `local-${Date.now()}`,
          week_key: weekKey || 'local',
          pillar,
          trigger_if: cleanIf,
          action_then: cleanThen,
          completed: false,
          completed_at: null,
          created_at: new Date().toISOString(),
        };
        const next = [localItem, ...commitments];
        setCommitments(next);
        saveLocalCommitments(next);
        setTriggerIf('');
        setActionThen('');
        onToast?.('已钉选 If-Then 规则到本周工作台（本地模式）');
        return;
      }

      const res = await fetch('/api/commitments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
        onToast?.(data?.error ?? '钉选承诺失败，请稍后重试');
        return;
      }
      setCommitments((prev) => [...prev, data.commitment!]);
      setTriggerIf('');
      setActionThen('');
      if (mode === 'compact') setAdding(false);
      onToast?.('已将 If-Then 规则钉选至今日顶栏');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(item: WeeklyCommitment) {
    if (busyId) return;
    setBusyId(item.id);
    const nextDone = !item.completed;

    try {
      if (!configured) {
        const next = commitments.map((c) =>
          c.id === item.id
            ? { ...c, completed: nextDone, completed_at: nextDone ? new Date().toISOString() : null }
            : c,
        );
        setCommitments(next);
        saveLocalCommitments(next);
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
        const next = commitments.filter((c) => c.id !== item.id);
        setCommitments(next);
        saveLocalCommitments(next);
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

  // On Today screen, stay completely invisible when there are no pinned commitments (zero visual noise)
  if (mode === 'compact' && (!loaded || (commitments.length === 0 && !adding))) {
    return null;
  }

  const doneCount = commitments.filter((c) => c.completed).length;

  return (
    <section
      aria-label="本周 If-Then 行为承诺"
      className="tactile-card rounded-2xl border-mint-accent/22 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Pin className="h-4 w-4 text-mint-ink" />
          <h2 className="text-sm font-bold tracking-tight text-ink">
            本周 If-Then 行为承诺
          </h2>
          {weekKey && (
            <span className="rounded-md border border-hairline bg-well px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink-muted">
              {weekKey}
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

        {mode === 'compact' && (
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs text-ink-muted hover:text-ink sm:min-h-[34px]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{adding ? '收起' : '新增规则'}</span>
          </button>
        )}
      </div>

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
                  <span className="min-w-0 flex-1 text-xs leading-relaxed">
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
