'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookA,
  BookMarked,
  ChevronDown,
  Code2,
  Copy,
  Dumbbell,
  ExternalLink,
  Flame,
  Minus,
  Play,
  ReceiptText,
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
  WeeklyInsightsResponse,
} from '@/types/compound';
import { PILLAR_META, copyTextToClipboard } from '@/components/ui-meta';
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
  onToast: (msg: string, xp?: number) => void;
}

const GEMINI_APP_URL = 'https://gemini.google.com/app';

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
      <span className="inline-flex items-center gap-0.5 rounded-md border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-[#3de0b6]">
        <Sparkles className="h-2.5 w-2.5" />
        <span>新增</span>
      </span>
    );
  }
  if (pct === null) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#131621] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#98a2be]">
        <Minus className="h-2.5 w-2.5" />
        <span>持平</span>
      </span>
    );
  }
  if (pct > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-[#3de0b6]">
        <ArrowUpRight className="h-3 w-3" />
        <span>+{pct}%</span>
      </span>
    );
  }
  if (pct < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-[#ff5c5c]/35 bg-[#ff5c5c]/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-[#ff9999]">
        <ArrowDownRight className="h-3 w-3" />
        <span>{pct}%</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#131621] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#98a2be]">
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
  const [promptExpanded, setPromptExpanded] = useState(false);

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

  async function handleCopyAndOpenGemini() {
    if (!data) return;
    // Open synchronously inside the click gesture so Safari/iOS won't block the popup
    const opened = window.open(GEMINI_APP_URL, '_blank', 'noopener,noreferrer');
    const copied = await copyTextToClipboard(data.weekly_review_prompt);
    if (!opened) {
      onToast(
        copied
          ? '周复盘提示词已复制（浏览器拦截了新标签页，请手动打开 Gemini 粘贴）'
          : '弹窗被浏览器拦截，请展开下方提示词手动复制',
      );
      return;
    }
    onToast(
      copied
        ? '已复制本周复盘提示词并打开 Gemini，直接粘贴开审'
        : '已打开 Gemini，请展开下方提示词手动复制',
    );
  }

  async function handleCopyPromptOnly() {
    if (!data) return;
    const copied = await copyTextToClipboard(data.weekly_review_prompt);
    onToast(copied ? '周复盘提示词已复制' : '复制失败，请检查剪贴板权限');
  }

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
        <AlertTriangle className="h-6 w-6 text-[#ff5c5c]" />
        <p className="text-sm font-semibold text-[#f7f8fc]">{errorMsg}</p>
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
        <div className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/10 px-3.5 py-2.5 text-xs text-[#ffd275]">
          当前处于未配置 Supabase 本地演示模式，周复盘提示词仍可直接复制体验。
        </div>
      )}

      {data.warning && data.configured !== false && (
        <div className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/10 px-3.5 py-2.5 text-xs text-[#ffd275]">
          {data.warning}
        </div>
      )}

      {/* Window Caption */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#c4cbe0]">
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <TrendingUp className="h-3.5 w-3.5 text-[#ffb627]" />
          本周：{win.current_start} ~ {win.current_end}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
          环比上周：{win.prev_start} ~ {win.prev_end}
        </span>
      </div>

      {/* 1. 4-KPI Bento Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-[#98a2be]">本周专注</span>
            <DeltaBadge
              pct={summary.minutes_delta_pct}
              current={summary.current_minutes}
              prev={summary.prev_minutes}
            />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#f7f8fc]">
            {summary.current_minutes}
            <span className="ml-1 text-xs font-medium text-[#98a2be]">m</span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98a2be]">
            上周 {summary.prev_minutes}m
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-[#98a2be]">本周 XP</span>
            <DeltaBadge
              pct={summary.xp_delta_pct}
              current={summary.current_xp}
              prev={summary.prev_xp}
            />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#ffc44d]">
            +{summary.current_xp}
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98a2be]">
            上周 +{summary.prev_xp} · Lv.{summary.level}
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-[#98a2be]">活跃天数</span>
            <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[#3de0b6]">
              满贯 {summary.perfect_days}天
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#f7f8fc]">
            {summary.active_days}
            <span className="ml-1 text-xs font-medium text-[#98a2be]">/7 天</span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98a2be]">
            战果 {summary.current_logs} 条（上周 {summary.prev_logs}）
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11.5px] font-semibold text-[#98a2be]">连胜与护盾</span>
            <Flame className="h-3.5 w-3.5 text-[#ffb627]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#f7f8fc]">
            {summary.current_streak}
            <span className="ml-1 text-xs font-medium text-[#98a2be]">天</span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-[#98a2be]">
            最佳 {summary.best_streak} 天 · 护盾 {summary.shield_remaining}
          </p>
        </div>
      </div>

      {/* 2. Automated Diagnosis + 4-Pillar WoW Comparison */}
      <section className="tactile-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#f7f8fc]">
              {diagnosis.headline}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#c4cbe0]">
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
                    <span className={`h-2.5 w-2.5 rounded-[3px] ${meta.dotColor}`} />
                    <span className="text-xs font-bold text-[#f7f8fc]">
                      {meta.shortLabel}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
                      {row.current_logs} 条战果
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-bold text-[#f7f8fc]">
                      {row.current_minutes}m
                    </span>
                    <span className="text-[11px] text-[#98a2be]">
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
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1d202e]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ${meta.barColor}`}
                        style={{ width: `${row.target_completion_pct}%` }}
                      />
                    </div>
                    <span className="w-auto min-w-[84px] shrink-0 whitespace-nowrap text-right font-mono text-[10.5px] tabular-nums text-[#98a2be]">
                      {row.target_completion_pct}% / {row.weekly_target_minutes}m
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
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#3de0b6]">
            <Dumbbell className="h-3.5 w-3.5" />
            <span>健身里程碑</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-[#f7f8fc]">
            {milestones.fitness_sets_7d} 组
          </p>
          <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-[#98a2be]">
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
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#62b3ff]">
            <BookA className="h-3.5 w-3.5" />
            <span>英语词汇</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-[#f7f8fc]">
            {milestones.vocab_mastered}
            <span className="ml-1 text-xs font-medium text-[#98a2be]">
              / {milestones.vocab_total} 稳固
            </span>
          </p>
          <p className="mt-1 text-[11px] text-[#98a2be]">
            当前待复习 {milestones.vocab_due} 词
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#b79dff]">
            <Code2 className="h-3.5 w-3.5" />
            <span>编程路线图</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-[#f7f8fc]">
            {milestones.coding_done}
            <span className="ml-1 text-xs font-medium text-[#98a2be]">
              / {milestones.coding_total} 关
            </span>
          </p>
          <p className="mt-1 text-[11px] text-[#98a2be]">
            {milestones.coding_total > 0
              ? `通关率 ${Math.round((milestones.coding_done / milestones.coding_total) * 100)}%`
              : '暂未配置里程碑'}
          </p>
        </div>

        <div className="tactile-card rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#ffc44d]">
            <BookMarked className="h-3.5 w-3.5" />
            <span>阅读与闪记</span>
          </div>
          <p className="mt-2 font-mono text-lg font-bold tabular-nums text-[#f7f8fc]">
            {milestones.books_reading} 在读
          </p>
          <p className="mt-1 text-[11px] text-[#98a2be]">
            已完读 {milestones.books_finished} 本 · 待挖闪记 {milestones.inbox_pending} 条
          </p>
        </div>
      </div>

      {/* 4. Gemini Weekly Audit Studio */}
      <section className="tactile-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-[#f7f8fc]">
              <Sparkles className="h-4 w-4 text-[#ffb627]" />
              <span>Gemini 本周深度复盘工坊</span>
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#c4cbe0]">
              自动注入本周 {highlights.length} 条精选战果与四支柱环比，让 Gemini 戳穿虚假勤奋并收敛下周 3 条 If-Then 规则。
            </p>
          </div>
        </div>

        {top_tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {top_tags.slice(0, 8).map((t) => (
              <span
                key={t.tag}
                className="rounded-md border border-white/[0.08] bg-[#131621] px-2 py-0.5 font-mono text-[10.5px] text-[#c4cbe0]"
              >
                #{t.tag} · {t.count}
              </span>
            ))}
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => void handleCopyAndOpenGemini()}
            className="btn-primary inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 text-xs font-extrabold text-white sm:min-h-0 sm:h-10"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>复制周复盘提示词并打开 Gemini</span>
          </button>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={() => void handleCopyPromptOnly()}
              className="btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-semibold sm:min-h-0 sm:h-10"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>仅复制提示词</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('thinking', undefined, 'gemini_json')}
              className="btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-semibold sm:min-h-0 sm:h-10"
            >
              <ReceiptText className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>导入复盘结账</span>
            </button>
          </div>
        </div>

        {/* Collapsible Prompt Preview */}
        <div className="mt-3.5 border-t border-white/[0.07] pt-3">
          <button
            type="button"
            aria-expanded={promptExpanded}
            onClick={() => setPromptExpanded((v) => !v)}
            className="flex min-h-[40px] w-full items-center justify-between rounded-xl px-2 text-xs font-semibold text-[#c4cbe0] transition hover:bg-white/[0.04] hover:text-[#f7f8fc] sm:min-h-0 sm:h-8"
          >
            <span>预览已生成的周复盘提示词</span>
            <ChevronDown
              className={`h-4 w-4 text-[#98a2be] transition-transform ${
                promptExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {promptExpanded && (
            <pre className="tactile-well mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
              {data.weekly_review_prompt}
            </pre>
          )}
        </div>
      </section>

      {/* Weekly If-Then Commitments Loop (Pin Next Week's Top 3 Rules to Today Top Bar) */}
      <WeeklyCommitmentsBar mode="full" onToast={onToast} />
    </div>
  );
}
