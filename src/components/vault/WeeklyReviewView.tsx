'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookA,
  BookMarked,
  Code2,
  Dumbbell,
  Flame,
  Minus,
  Play,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
} from '@/lib/client-cache';
import type {
  ApiErrorResponse,
  Pillar,
  ToastTone,
  WeeklyInsightsResponse,
} from '@/types/compound';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { humanizeServiceWarning } from '@/lib/humanize-ui-copy';
import { PILLAR_META } from '@/lib/ui-meta';
import { WeeklyCommitmentsBar } from '@/components/WeeklyCommitmentsBar';

interface WeeklyReviewViewProps {
  refreshSignal: number;
  onStartFocus: (pillar: Pillar, minutes?: number) => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onUnauthorized?: () => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

function DeltaBadge({
  pct,
  current,
  prev,
}: {
  pct: number | null;
  current?: number;
  prev?: number;
}) {
  if (typeof prev === 'number' && typeof current === 'number' && prev <= 0 && current > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-mint-accent/35 bg-mint-accent/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-mint-ink">
        <Sparkles className="h-2.5 w-2.5" />
        <span>新增</span>
      </span>
    );
  }
  if (pct === null) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-hairline bg-well px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-ink-muted">
        <Minus className="h-2.5 w-2.5" />
        <span>持平</span>
      </span>
    );
  }
  if (pct > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-mint-accent/35 bg-mint-accent/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-mint-ink">
        <ArrowUpRight className="h-3 w-3" />
        <span>+{pct}%</span>
      </span>
    );
  }
  if (pct < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-coral-accent/35 bg-coral-accent/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-coral-ink">
        <ArrowDownRight className="h-3 w-3" />
        <span>{pct}%</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded-md border border-hairline bg-well px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-ink-muted">
      0%
    </span>
  );
}

export function WeeklyReviewView({
  refreshSignal,
  onStartFocus,
  onOpenCheckout,
  onUnauthorized,
  onToast,
}: WeeklyReviewViewProps) {
  const [data, setData] = useState<WeeklyInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadWeekly = useCallback(
    async (force = false) => {
      setLoading(true);
      const res = await fetchCachedJson<WeeklyInsightsResponse | ApiErrorResponse>(
        API_CACHE_KEYS.weeklyInsights,
        { staleMs: 60_000, force },
      );
      if (res.status === 401) {
        onUnauthorized?.();
        setLoading(false);
        return;
      }
      if (!res.ok || !res.data || !res.data.ok) {
        setErrorMsg(
          res.data && !res.data.ok && res.data.error
            ? res.data.error
            : '周复盘数据加载失败，请稍后重试',
        );
        setLoading(false);
        return;
      }
      setData(res.data);
      setErrorMsg(null);
      setLoading(false);
    },
    [onUnauthorized],
  );

  useEffect(() => {
    let cancelled = false;
    async function run() {
      const res = await fetchCachedJson<WeeklyInsightsResponse | ApiErrorResponse>(
        API_CACHE_KEYS.weeklyInsights,
        { staleMs: 60_000, force: refreshSignal > 0 },
      );
      if (cancelled) return;
      if (res.status === 401) {
        onUnauthorized?.();
        setLoading(false);
        return;
      }
      if (!res.ok || !res.data || !res.data.ok) {
        setErrorMsg(
          res.data && !res.data.ok && res.data.error
            ? res.data.error
            : '周复盘数据加载失败，请稍后重试',
        );
        setLoading(false);
        return;
      }
      setData(res.data);
      setErrorMsg(null);
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [onUnauthorized, refreshSignal]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="tactile-card h-24 animate-pulse rounded-2xl" />
          ))}
        </div>
        <div className="tactile-card h-56 animate-pulse rounded-2xl" />
        <div className="tactile-card h-44 animate-pulse rounded-2xl" />
      </div>
    );
  }

  if (errorMsg && !data) {
    return (
      <div className="tactile-card flex flex-col items-center gap-3 rounded-2xl p-6 text-center">
        <AlertTriangle className="h-6 w-6 text-coral-ink" />
        <p className="text-sm font-semibold text-ink">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void loadWeekly(true)}
          className="btn-secondary min-h-[40px] px-4 text-xs font-bold sm:min-h-0 sm:h-9"
        >
          重新加载
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { summary, window: win, pillars, diagnosis, milestones, top_tags, highlights } = data;
  const weakestMeta = diagnosis.weakest_pillar
    ? PILLAR_META[diagnosis.weakest_pillar]
    : null;

  return (
    <div className="space-y-5">
      {/* Unconfigured soft banner */}
      {data.configured === false && (
        <div className="rounded-xl bg-amber-accent/10 px-3.5 py-2.5 text-xs text-amber-ink">
          当前为本地演示模式，周复盘提示词仍可直接复制体验。
        </div>
      )}

      {data.warning && data.configured !== false && (
        <div className="rounded-xl bg-amber-accent/10 px-3.5 py-2.5 text-xs text-amber-ink">
          {humanizeServiceWarning(data.warning, 'vault')}
        </div>
      )}

      {/* Window Caption */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <TrendingUp className="h-3.5 w-3.5 text-amber-ink" />
          本周：{win.current_start} ~ {win.current_end}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-ink-muted">
          环比上周：{win.prev_start} ~ {win.prev_end}
        </span>
      </div>

      {/* 1. 4-KPI Bento Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-ink-muted">本周专注</span>
            <DeltaBadge
              pct={summary.minutes_delta_pct}
              current={summary.current_minutes}
              prev={summary.prev_minutes}
            />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ink">
            {summary.current_minutes}
            <span className="ml-1 text-xs font-medium text-ink-muted">m</span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
            上周 {summary.prev_minutes}m
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-ink-muted">本周 XP</span>
            <DeltaBadge
              pct={summary.xp_delta_pct}
              current={summary.current_xp}
              prev={summary.prev_xp}
            />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-ink">
            +{summary.current_xp}
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
            上周 +{summary.prev_xp} · Lv.{summary.level}
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-ink-muted">活跃天数</span>
            <span className="font-mono text-[10.5px] font-semibold tabular-nums text-mint-ink">
              满贯 {summary.perfect_days}天
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ink">
            {summary.active_days}
            <span className="ml-1 text-xs font-medium text-ink-muted">/7 天</span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
            战果 {summary.current_logs} 条（上周 {summary.prev_logs}）
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-ink-muted">连胜与护盾</span>
            <Flame className="h-3.5 w-3.5 text-amber-ink" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ink">
            {summary.current_streak}
            <span className="ml-1 text-xs font-medium text-ink-muted">天</span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-ink-muted">
            最佳 {summary.best_streak} 天 · 护盾 {summary.shield_remaining}
          </p>
        </div>
      </div>

      {/* 2. Automated Diagnosis + 4-Pillar WoW Comparison */}
      <section className="tactile-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 border-b border-hairline pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-ink">
              {diagnosis.headline}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-2">
              {diagnosis.suggestion}
            </p>
          </div>
          {diagnosis.weakest_pillar && weakestMeta && (
            <button
              type="button"
              onClick={() => onStartFocus(diagnosis.weakest_pillar!, 10)}
              className="btn-mango inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold sm:min-h-0 sm:h-9"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>立刻补强「{weakestMeta.shortLabel}」10m</span>
            </button>
          )}
        </div>

        <div className="mt-4 space-y-3">
          {pillars.map((row) => {
            const meta = PILLAR_META[row.pillar];
            return (
              <div key={row.pillar} className="tactile-well rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-sm ${meta.dotColor}`} />
                    <span className="text-xs font-bold text-ink">
                      {meta.shortLabel}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {row.current_logs} 条战果
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-bold text-ink">
                      {row.current_minutes}m
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      / 上周 {row.prev_minutes}m
                    </span>
                    <DeltaBadge
                      pct={row.delta_pct}
                      current={row.current_minutes}
                      prev={row.prev_minutes}
                    />
                  </div>
                </div>

                {row.weekly_target_minutes > 0 && (
                  <div className="mt-2 flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ${meta.barColor}`}
                        style={{ width: `${row.target_completion_pct}%` }}
                      />
                    </div>
                    <span className="w-auto min-w-[84px] shrink-0 whitespace-nowrap text-right font-mono text-[10.5px] tabular-nums text-ink-muted">
                      {`${row.target_completion_pct}% / ${row.weekly_target_minutes}m`}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Cross-Pillar Milestones */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="tactile-card rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-mint-ink">
            <Dumbbell className="h-3.5 w-3.5" />
            <span>健身里程碑</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-ink">
            {milestones.fitness_sets_7d} 组
          </p>
          <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-ink-muted">
            <p className="tabular-nums">
              PR {milestones.fitness_prs_7d} 项
              {milestones.latest_bodyweight_kg
                ? ` · 体重 ${milestones.latest_bodyweight_kg}kg`
                : ''}
            </p>
            <p className="tabular-nums whitespace-nowrap">
              蛋白 {milestones.protein_days_7d}/7 · 肌酸 {milestones.creatine_days_7d}/7
            </p>
          </div>
        </div>

        <div className="tactile-card rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-sky-ink">
            <BookA className="h-3.5 w-3.5" />
            <span>英语词汇</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-ink">
            {milestones.vocab_mastered}
            <span className="ml-1 text-xs font-medium text-ink-muted">
              / {milestones.vocab_total} 稳固
            </span>
          </p>
          <p className="mt-1 text-[11px] text-ink-muted">
            当前待复习 {milestones.vocab_due} 词
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-violet-ink">
            <Code2 className="h-3.5 w-3.5" />
            <span>编程路线图</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-ink">
            {milestones.coding_done}
            <span className="ml-1 text-xs font-medium text-ink-muted">
              / {milestones.coding_total} 关
            </span>
          </p>
          <p className="mt-1 text-[11px] text-ink-muted">
            {milestones.coding_total > 0
              ? `通关率 ${Math.round((milestones.coding_done / milestones.coding_total) * 100)}%`
              : '暂未配置里程碑'}
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-ink">
            <BookMarked className="h-3.5 w-3.5" />
            <span>阅读与闪记</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-ink">
            {milestones.books_reading} 在读
          </p>
          <p className="mt-1 text-[11px] text-ink-muted">
            已完读 {milestones.books_finished} 本 · 待挖闪记 {milestones.inbox_pending} 条
          </p>
        </div>
      </div>

      {/* 4. Multi-AI Weekly Audit Studio */}
      <section className="tactile-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
              <Sparkles className="h-4 w-4 text-amber-ink" />
              <span>AI 本周深度复盘工坊</span>
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-2">
              自动注入本周 {highlights.length} 条精选战果与四支柱环比，让 AI 戳穿虚假勤奋并收敛下周 3 条 If-Then 规则。
            </p>
          </div>
        </div>

        {top_tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {top_tags.slice(0, 8).map((t) => (
              <span
                key={t.tag}
                className="rounded-lg bg-[var(--v13-tonal-bg)] px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-ink-2"
              >
                #{t.tag} · {t.count}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4">
          <AiLaunchBar
            prompt={data.weekly_review_prompt}
            pillar="thinking"
            label="周复盘提示词"
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
            checkoutLabel="导入复盘结账"
          />
        </div>
      </section>

      {/* Weekly If-Then Commitments Loop (Pin Next Week's Top 3 Rules to Today Top Bar) */}
      <WeeklyCommitmentsBar mode="full" onToast={onToast} />
    </div>
  );
}
