'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  EXERCISE_MUSCLE_GROUP_META,
  EXERCISE_MUSCLE_GROUP_ORDER,
  createEmptyMuscleLoadSets,
  getExercisesByMuscleGroup,
  lookupExerciseSpec,
  type BodyweightPoint,
  type ExerciseMuscleGroup,
  type FitnessOverviewData,
} from '@/lib/fitness-meta';
import { updateFitnessDaily } from '@/lib/v2/client';
import { V24_ASSETS } from '@/lib/v2/v24';
import { MuscleAnatomySvg } from '@/components/fitness/MuscleAnatomySvg';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import type { ToastTone } from '../context';
import { AssetIcon } from '../V2Media';
import { Button, SectionLabel, cx } from '../ui';

function fmtKg(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

const REPRESENTATIVE_EXERCISE: Record<ExerciseMuscleGroup, string> = {
  chest: '平板卧推',
  back: '高位下拉',
  legs: '杠铃深蹲',
  shoulders: '坐姿哑铃推举',
  arms: '杠铃弯举',
  core: '绳索卷腹',
};

export function BodyPrSection({
  overview,
  loadError,
  onRefresh,
  toast,
}: {
  overview: FitnessOverviewData | null;
  loadError: string | null;
  onRefresh: () => Promise<void>;
  toast: (message: string, tone?: ToastTone) => void;
}) {
  const [bwInput, setBwInput] = useState('');
  const [bwSaving, setBwSaving] = useState(false);
  const [suppSaving, setSuppSaving] = useState<'protein' | 'creatine' | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<ExerciseMuscleGroup>('chest');
  const bwLock = useSubmitLock();
  const suppLock = useSubmitLock();

  const latestBw = overview?.latest_bodyweight_kg ?? overview?.daily?.bodyweight_kg ?? null;
  useEffect(() => {
    const t = window.setTimeout(() => {
      setBwInput(latestBw !== null ? fmtKg(latestBw) : '');
    }, 0);
    return () => window.clearTimeout(t);
  }, [latestBw]);

  const muscleLoad = useMemo(() => {
    if (overview?.muscle_load_7d?.sets_by_group) {
      return overview.muscle_load_7d.sets_by_group;
    }
    const fallback = createEmptyMuscleLoadSets();
    for (const log of overview?.recent_logs ?? []) {
      const spec = lookupExerciseSpec(log.exercise_name);
      if (spec) fallback[spec.muscleGroup] += log.sets || 1;
    }
    return fallback;
  }, [overview]);

  const maxSets = useMemo(
    () => Math.max(12, ...EXERCISE_MUSCLE_GROUP_ORDER.map((g) => muscleLoad[g] ?? 0)),
    [muscleLoad],
  );

  const activeSpec = useMemo(() => {
    const byName = lookupExerciseSpec(REPRESENTATIVE_EXERCISE[selectedGroup]);
    if (byName) return byName;
    return getExercisesByMuscleGroup(selectedGroup)[0] ?? null;
  }, [selectedGroup]);

  const mergedPrs = useMemo(() => {
    const seen = new Map<
      string,
      { name: string; weight_kg: number; reps: number; log_date: string; estimated_1rm: number }
    >();

    for (const pr of overview?.pr_records ?? []) {
      const key = pr.exercise_name.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, {
          name: pr.exercise_name,
          weight_kg: pr.weight_kg,
          reps: pr.reps,
          log_date: pr.log_date,
          estimated_1rm: Math.round(pr.weight_kg * (1 + pr.reps / 30) * 10) / 10,
        });
      }
    }

    const fromHistory = Object.values(overview?.exerciseHistoryMap ?? {})
      .sort((a, b) => b.best_pr.estimated_1rm - a.best_pr.estimated_1rm)
      .slice(0, 5);

    for (const h of fromHistory) {
      const key = h.exercise_name.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, {
          name: h.exercise_name,
          weight_kg: h.best_pr.weight_kg,
          reps: h.best_pr.reps,
          log_date: h.best_pr.log_date,
          estimated_1rm: h.best_pr.estimated_1rm,
        });
      }
    }

    return [...seen.values()]
      .sort((a, b) => b.log_date.localeCompare(a.log_date) || b.estimated_1rm - a.estimated_1rm)
      .slice(0, 6);
  }, [overview?.pr_records, overview?.exerciseHistoryMap]);

  async function saveBodyweight(e: FormEvent) {
    e.preventDefault();
    const num = Number(bwInput.trim());
    if (!Number.isFinite(num) || num < 20 || num > 300) {
      toast('请输入 20–300 之间的体重（kg）', 'error');
      return;
    }
    if (bwSaving || !bwLock.tryLock()) return;
    setBwSaving(true);
    try {
      const res = await updateFitnessDaily({ bodyweight_kg: num });
      if (!res.ok) {
        toast(`保存体重失败：${res.error}`, 'error');
        return;
      }
      toast(`已记录体重 ${fmtKg(num)} kg`, 'success');
      void onRefresh();
    } finally {
      setBwSaving(false);
      bwLock.release();
    }
  }

  async function toggleSupplement(kind: 'protein' | 'creatine', anchorEl?: HTMLElement | null) {
    if (suppSaving || !suppLock.tryLock()) return;
    const current =
      kind === 'protein' ? Boolean(overview?.daily?.protein_taken) : Boolean(overview?.daily?.creatine_taken);
    setSuppSaving(kind);
    try {
      const res = await updateFitnessDaily(
        kind === 'protein' ? { protein_taken: !current } : { creatine_taken: !current },
      );
      if (!res.ok) {
        toast(`更新补剂状态失败：${res.error}`, 'error');
        return;
      }
      const label = kind === 'protein' ? '蛋白粉' : '肌酸';
      if (!current) {
        triggerParticleBurst(anchorEl ?? null, { count: 7, tone: 'mint' });
      }
      toast(!current ? `${label}已打卡` : `已取消${label}打卡`, 'success');
      void onRefresh();
    } finally {
      setSuppSaving(null);
      suppLock.release();
    }
  }

  if (overview === null && !loadError) {
    return (
      <div aria-hidden className="max-w-[780px] space-y-4 pt-2">
        <div className="v2-skeleton h-12 w-full" />
        <div className="v2-skeleton h-20 w-full" />
        <div className="v2-skeleton h-24 w-full" />
      </div>
    );
  }

  if (loadError && !overview) {
    return (
      <div className="pt-4">
        <p className="text-[15px] text-v2-ink-2">身体与 PR 数据加载失败：{loadError}</p>
        <Button variant="secondary" className="mt-4" onClick={() => void onRefresh()}>
          重试
        </Button>
      </div>
    );
  }

  const delta30 = overview?.bodyweight_delta_30d ?? null;
  const proteinTaken = Boolean(overview?.daily?.protein_taken);
  const creatineTaken = Boolean(overview?.daily?.creatine_taken);
  const trend = overview?.bodyweight_trend_30d ?? [];

  return (
    <div className="max-w-[780px] space-y-6">
      {/* 体重 + 30 天趋势 */}
      <section aria-label="体重记录" className="rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <SectionLabel>体重</SectionLabel>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
          <p className="v2-num text-[22px] font-semibold text-v2-ink">
            {latestBw !== null ? `${fmtKg(latestBw)} kg` : '未记录'}
          </p>
          {delta30 !== null && (
            <span className="v2-num text-[13px] text-v2-ink-3">
              较 30 天前 {delta30 > 0 ? `+${fmtKg(delta30)}` : fmtKg(delta30)} kg
            </span>
          )}
        </div>
        <form onSubmit={(e) => void saveBodyweight(e)} className="mt-3 flex items-center gap-2">
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            min={20}
            max={300}
            value={bwInput}
            onChange={(e) => setBwInput(e.target.value)}
            placeholder="今日体重（kg）"
            aria-label="今日体重（kg）"
            className="v2-num h-11 min-w-0 flex-1 rounded-full border border-v2-line bg-v2-well px-4 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
          />
          <Button type="submit" size="md" loading={bwSaving} className="shrink-0 px-5">
            保存
          </Button>
        </form>

        <div className="mt-5">
          <BodyweightTrendSvg points={trend} />
        </div>
      </section>

      {/* 补剂清单 */}
      <section aria-label="今日补剂" className="rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <SectionLabel>
          <span className="inline-flex items-center gap-2">
            <AssetIcon src={V24_ASSETS.fitBottle} size={24} />
            <span>今日补剂</span>
          </span>
        </SectionLabel>
        <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
          <li className="flex min-h-[52px] items-center justify-between gap-3 py-1.5">
            <div>
              <span className="block text-[15px] font-medium text-v2-ink">蛋白粉</span>
              <span className="block text-[12px] text-v2-ink-3">今日已补足蛋白摄入</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={proteinTaken}
              aria-label="蛋白粉打卡"
              disabled={suppSaving === 'protein'}
              onClick={(e) => void toggleSupplement('protein', e.currentTarget)}
              className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full"
            >
              <span
                className={cx(
                  'relative block h-6 w-10 rounded-full transition-colors',
                  proteinTaken ? 'bg-v2-forest' : 'bg-v2-well',
                )}
              >
                <span
                  className={cx(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-v2-surface shadow transition-[left] duration-200',
                    proteinTaken ? 'left-[18px]' : 'left-0.5',
                  )}
                />
              </span>
            </button>
          </li>
          <li className="flex min-h-[52px] items-center justify-between gap-3 py-1.5">
            <div>
              <span className="block text-[15px] font-medium text-v2-ink">肌酸</span>
              <span className="block text-[12px] text-v2-ink-3">每日 3–5g 持续维持</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={creatineTaken}
              aria-label="肌酸打卡"
              disabled={suppSaving === 'creatine'}
              onClick={(e) => void toggleSupplement('creatine', e.currentTarget)}
              className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full"
            >
              <span
                className={cx(
                  'relative block h-6 w-10 rounded-full transition-colors',
                  creatineTaken ? 'bg-v2-forest' : 'bg-v2-well',
                )}
              >
                <span
                  className={cx(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-v2-surface shadow transition-[left] duration-200',
                    creatineTaken ? 'left-[18px]' : 'left-0.5',
                  )}
                />
              </span>
            </button>
          </li>
        </ul>
      </section>

      {/* 肌群热图 + 近 7 天组数 */}
      <section aria-label="近 7 天肌群负荷" className="rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <SectionLabel>近 7 天肌群负荷</SectionLabel>
        <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-start">
          <div>
            <MuscleAnatomySvg
              palette="v2"
              exerciseSpec={activeSpec}
              fallbackGroup={selectedGroup}
              onSelectMuscleGroup={(g) => setSelectedGroup(g)}
            />
            {activeSpec && (
              <p className="mt-2 text-center text-[12px] text-v2-ink-3">
                {EXERCISE_MUSCLE_GROUP_META[selectedGroup].label} · 主练 {activeSpec.primaryMuscle}
              </p>
            )}
          </div>
          <ul className="divide-y divide-v2-line border-t border-v2-line sm:border-t-0">
            {EXERCISE_MUSCLE_GROUP_ORDER.map((g) => {
              const sets = muscleLoad[g] ?? 0;
              const pct = Math.min(100, Math.round((sets / maxSets) * 100));
              const active = selectedGroup === g;
              return (
                <li key={g}>
                  <button
                    type="button"
                    onClick={() => setSelectedGroup(g)}
                    className={cx(
                      'block w-full py-2.5 text-left transition-colors',
                      active && 'text-v2-accent-ink',
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={cx('text-[14px] font-medium', active ? 'text-v2-accent-ink' : 'text-v2-ink')}>
                        {EXERCISE_MUSCLE_GROUP_META[g].label}
                      </span>
                      <span className="v2-num text-[13px] text-v2-ink-2">{sets} 组</span>
                    </div>
                    <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
                      <div
                        className={cx(
                          'v2-bar-elastic h-full rounded-full',
                          active ? 'bg-v2-terra' : 'bg-v2-accent',
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 关键 PR */}
      <section aria-label="关键 PR" className="rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <SectionLabel>
          <span className="inline-flex items-center gap-2">
            <AssetIcon src={V24_ASSETS.trophyPr} size={24} />
            <span>关键 PR</span>
          </span>
        </SectionLabel>
        {mergedPrs.length === 0 ? (
          <p className="mt-3 text-[14px] text-v2-ink-3">还没有 PR 记录，去记一组。</p>
        ) : (
          <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
            {mergedPrs.map((pr) => (
              <li key={`${pr.name}-${pr.log_date}`} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-v2-ink">{pr.name}</span>
                <span className="v2-num shrink-0 rounded-full bg-v2-forest-soft px-2.5 py-0.5 text-[14px] font-semibold text-v2-forest">
                  {fmtKg(pr.weight_kg)}kg × {pr.reps}
                </span>
                <span className="v2-num shrink-0 text-[12px] text-v2-ink-3">{pr.log_date}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function BodyweightTrendSvg({ points }: { points: BodyweightPoint[] }) {
  if (points.length < 2) {
    return (
      <p className="rounded-[12px] bg-v2-well px-3.5 py-3 text-[13px] text-v2-ink-3">
        记录至少两天体重后，这里会画出近 30 天趋势线。
      </p>
    );
  }

  const width = 320;
  const height = 72;
  const padX = 8;
  const padY = 10;
  const values = points.map((p) => p.bodyweight_kg);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(0.5, maxVal - minVal);

  const coords = points.map((p, idx) => {
    const x = padX + (idx / Math.max(1, points.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (p.bodyweight_kg - minVal) / span) * (height - padY * 2);
    return { x, y, point: p };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = points[0]!;
  const last = points[points.length - 1]!;

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[72px] w-full overflow-visible"
        role="img"
        aria-label={`近 30 天体重趋势：从 ${fmtKg(first.bodyweight_kg)}kg 到 ${fmtKg(last.bodyweight_kg)}kg`}
      >
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="var(--v2-line)" strokeWidth="1" />
        <polyline
          fill="none"
          stroke="var(--v2-terra)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
        {coords.map((c, i) => (
          <circle
            key={c.point.date}
            cx={c.x}
            cy={c.y}
            r={i === coords.length - 1 ? 3.5 : 2}
            fill="var(--v2-terra)"
          />
        ))}
      </svg>
      <figcaption className="v2-num mt-1 flex items-center justify-between text-[12px] text-v2-ink-3">
        <span>
          {first.date} · {fmtKg(first.bodyweight_kg)} kg
        </span>
        <span>
          {last.date} · {fmtKg(last.bodyweight_kg)} kg
        </span>
      </figcaption>
    </figure>
  );
}
