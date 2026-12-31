'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { Pillar } from '@/types/compound';
import { getCommitmentWeekContext } from '@/lib/weekly-commitments';
import {
  createCommitment,
  deleteCommitment,
  fetchCommitments,
  updateCommitment,
} from '@/lib/v2/client';
import {
  PILLAR_CN_LABELS,
  shiftIsoWeekKey,
  type WeeklyCommitmentRecord,
} from '@/lib/v2/v22';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from '../context';
import { Button, Chip, IconButton, SectionLabel, Tag, cx } from '../ui';

const PILLAR_OPTIONS: ReadonlyArray<{ value: Pillar; label: string }> = [
  { value: 'english', label: '英语' },
  { value: 'coding', label: '编程' },
  { value: 'reading', label: '阅读' },
  { value: 'thinking', label: '思考' },
  { value: 'fitness', label: '健身' },
];

function localTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function WeeklyCommitmentsSection() {
  const { data, toast } = useV2();
  const today = data?.today || localTodayIso();
  const initialCtx = useMemo(() => getCommitmentWeekContext(today), [today]);

  const [weekKey, setWeekKey] = useState(initialCtx.currentWeekKey);
  const [currentWeekKey, setCurrentWeekKey] = useState(initialCtx.currentWeekKey);
  const [nextWeekKey, setNextWeekKey] = useState(initialCtx.nextWeekKey);
  const [commitments, setCommitments] = useState<WeeklyCommitmentRecord[]>([]);
  const [carryover, setCarryover] = useState<WeeklyCommitmentRecord[]>([]);
  const [isLocal, setIsLocal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pillar, setPillar] = useState<Pillar | null>(null);
  const [triggerIf, setTriggerIf] = useState('');
  const [actionThen, setActionThen] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const submitLock = useSubmitLock();
  const itemLock = useSubmitLock();

  const load = useCallback(async (targetWeek: string) => {
    setLoading(true);
    const res = await fetchCommitments(targetWeek);
    if (res.ok) {
      setCommitments(res.data.commitments);
      setCarryover(res.data.carryover_candidates);
      setCurrentWeekKey(res.data.current_week_key);
      setNextWeekKey(res.data.next_week_key);
      setIsLocal(Boolean(res.data.local));
      setError(null);
    } else if (res.status !== 401) {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(weekKey), 0);
    return () => window.clearTimeout(t);
  }, [weekKey, load]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const cleanIf = triggerIf.trim();
    const cleanThen = actionThen.trim();
    if (!cleanIf || !cleanThen) {
      setFormError('请同时填写「如果…（触发情境）」和「那么…（执行动作）」');
      return;
    }
    if (submitting || !submitLock.tryLock()) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await createCommitment(
        {
          week_key: weekKey,
          pillar,
          trigger_if: cleanIf,
          action_then: cleanThen,
        },
        { forceLocal: isLocal },
      );
      if (!res.ok) {
        toast(`添加承诺失败：${res.error}`, 'error');
        return;
      }
      if (res.data.local) setIsLocal(true);
      setTriggerIf('');
      setActionThen('');
      toast('已加入本周承诺', 'success');
      void load(weekKey);
    } finally {
      setSubmitting(false);
      submitLock.release();
    }
  }

  async function handleToggle(item: WeeklyCommitmentRecord) {
    if (busyId || !itemLock.tryLock()) return;
    setBusyId(item.id);
    try {
      const nextCompleted = !item.completed;
      const res = await updateCommitment(
        { id: item.id, completed: nextCompleted },
        { forceLocal: isLocal },
      );
      if (!res.ok) {
        toast(`更新状态失败：${res.error}`, 'error');
        return;
      }
      setCommitments((prev) =>
        prev.map((c) => (c.id === item.id ? res.data.commitment : c)),
      );
    } finally {
      setBusyId(null);
      itemLock.release();
    }
  }

  async function handleDelete(id: string) {
    if (busyId || !itemLock.tryLock()) return;
    setBusyId(id);
    try {
      const res = await deleteCommitment(id, { forceLocal: isLocal });
      if (!res.ok) {
        toast(`删除承诺失败：${res.error}`, 'error');
        return;
      }
      setConfirmDeleteId(null);
      setCommitments((prev) => prev.filter((c) => c.id !== id));
      toast('已删除');
    } finally {
      setBusyId(null);
      itemLock.release();
    }
  }

  async function handleCarryover(item: WeeklyCommitmentRecord) {
    if (busyId || !itemLock.tryLock()) return;
    setBusyId(item.id);
    try {
      const res = await createCommitment(
        {
          week_key: weekKey,
          pillar: item.pillar,
          trigger_if: item.trigger_if,
          action_then: item.action_then,
        },
        { forceLocal: isLocal },
      );
      if (!res.ok) {
        toast(`结转失败：${res.error}`, 'error');
        return;
      }
      toast('已结转到本周', 'success');
      void load(weekKey);
    } finally {
      setBusyId(null);
      itemLock.release();
    }
  }

  const remainingCount = commitments.filter((c) => !c.completed).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <SectionLabel>本周 If-Then 承诺</SectionLabel>
          {isLocal && (
            <p className="mt-0.5 text-[12px] text-v2-ink-3">当前保存在本机浏览器</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <IconButton
            label="上一周"
            onClick={() => setWeekKey((w) => shiftIsoWeekKey(w, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </IconButton>
          <span className="v2-num min-w-[82px] text-center text-[13px] font-semibold text-v2-ink">
            {weekKey}
          </span>
          <IconButton
            label="下一周"
            onClick={() => setWeekKey((w) => shiftIsoWeekKey(w, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </IconButton>
          <Chip selected={weekKey === currentWeekKey} onClick={() => setWeekKey(currentWeekKey)}>
            本周
          </Chip>
          <Chip selected={weekKey === nextWeekKey} onClick={() => setWeekKey(nextWeekKey)}>
            下周
          </Chip>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn"
        >
          <span>本周承诺加载失败：{error}</span>
          <button
            type="button"
            onClick={() => void load(weekKey)}
            className="font-semibold underline underline-offset-4"
          >
            重试
          </button>
        </div>
      )}

      {/* 上周未完成结转提示 */}
      {carryover.length > 0 && (
        <div className="space-y-2 rounded-[12px] bg-v2-well p-3.5">
          <p className="v2-num text-[13px] font-medium text-v2-ink-2">
            上周还有 {carryover.length} 项没做完
          </p>
          <ul className="divide-y divide-v2-line">
            {carryover.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="v2-serif min-w-0 flex-1 text-[14px] text-v2-ink-2">
                  如果 {item.trigger_if}，那么 {item.action_then}
                </p>
                <Button
                  size="md"
                  variant="secondary"
                  loading={busyId === item.id}
                  onClick={() => void handleCarryover(item)}
                  className="shrink-0 self-start sm:self-auto"
                >
                  结转到本周
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 承诺列表 */}
      {loading && commitments.length === 0 ? (
        <div aria-hidden className="space-y-2.5">
          <div className="v2-skeleton h-12 w-full" />
          <div className="v2-skeleton h-12 w-full" />
        </div>
      ) : commitments.length === 0 ? (
        <p className="text-[14px] text-v2-ink-3">
          {weekKey} 还没有 If-Then 承诺，写一条具体到触发情境的小规则。
        </p>
      ) : (
        <div>
          <p className="v2-num mb-2 text-[12px] text-v2-ink-3">
            未完成 {remainingCount} / 共 {commitments.length} 项
          </p>
          <ul className="divide-y divide-v2-line border-y border-v2-line">
            {commitments.map((item) => {
              const confirming = confirmDeleteId === item.id;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-3"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.completed}
                      aria-label={`标记完成：如果${item.trigger_if}，那么${item.action_then}`}
                      disabled={busyId === item.id}
                      onClick={() => void handleToggle(item)}
                      className="-ml-2 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-v2-well"
                    >
                      <span
                        className={cx(
                          'flex h-5 w-5 items-center justify-center rounded-[6px] border transition-colors',
                          item.completed
                            ? 'border-v2-accent bg-v2-accent text-v2-on-accent'
                            : 'border-v2-line-strong bg-v2-surface',
                        )}
                      >
                        {item.completed && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p
                        className={cx(
                          'v2-serif text-[15px]',
                          item.completed ? 'text-v2-ink-3 line-through' : 'text-v2-ink',
                        )}
                      >
                        如果 {item.trigger_if}，那么 {item.action_then}
                      </p>
                      {item.pillar && (
                        <div className="mt-1">
                          <Tag tone={item.completed ? 'neutral' : 'accent'}>
                            {PILLAR_CN_LABELS[item.pillar]}
                          </Tag>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 pl-9 sm:pl-0">
                    {confirming ? (
                      <>
                        <Button
                          size="md"
                          variant="danger"
                          loading={busyId === item.id}
                          onClick={() => void handleDelete(item.id)}
                        >
                          确认删除
                        </Button>
                        <Button size="md" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                          算了
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="md"
                        variant="danger"
                        icon={<Trash2 className="h-4 w-4" />}
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="px-3"
                      >
                        删除
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* 新增 If-Then 表单 */}
      <form onSubmit={(e) => void handleAdd(e)} className="space-y-3 pt-1">
        <div className="v2-scroll-x -mx-4 flex gap-2 px-4 sm:mx-0 sm:px-0">
          <Chip selected={pillar === null} onClick={() => setPillar(null)}>
            不限支柱
          </Chip>
          {PILLAR_OPTIONS.map((opt) => (
            <Chip
              key={opt.value}
              selected={pillar === opt.value}
              onClick={() => setPillar(pillar === opt.value ? null : opt.value)}
            >
              {opt.label}
            </Chip>
          ))}
          <span aria-hidden="true" className="w-2 shrink-0 sm:hidden" />
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            value={triggerIf}
            onChange={(e) => {
              setTriggerIf(e.target.value);
              if (formError) setFormError(null);
            }}
            maxLength={200}
            placeholder="如果…（触发情境）"
            aria-label="如果（触发情境）"
            className="h-11 w-full rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
          />
          <input
            value={actionThen}
            onChange={(e) => {
              setActionThen(e.target.value);
              if (formError) setFormError(null);
            }}
            maxLength={300}
            placeholder="那么…（执行动作）"
            aria-label="那么（执行动作）"
            className="h-11 w-full rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
          />
        </div>
        {formError && (
          <p role="alert" className="text-[13px] text-v2-danger">
            {formError}
          </p>
        )}
        <Button
          type="submit"
          size="md"
          variant="secondary"
          icon={<Plus className="h-4 w-4" />}
          loading={submitting}
        >
          加入承诺
        </Button>
      </form>
    </div>
  );
}
