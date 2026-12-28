'use client';

import { memo, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookA,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Dumbbell,
  Loader2,
  Play,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  ALL_PILLARS,
  type DailyCorePillar,
  type DashboardData,
  type NavTab,
  type Pillar,
} from '@/types/compound';
import { SPLIT_META } from '@/components/fitness/split-meta';
import { computeBookProgressPercent } from '@/components/reading/types';
import type { SidebarContextData } from '@/components/sidebar/useSidebarContext';
import { PILLAR_META, countTodayFitnessSets } from './ui-meta';

export interface QuickCheckinInput {
  pillar: Pillar;
  summary: string;
  title?: string;
  durationMinutes?: number;
}

export interface QuickCheckinResult {
  ok: boolean;
  xpEarned?: number;
  title?: string;
  queuedOffline?: boolean;
  error?: string;
}

interface TodayActionDockProps {
  dashboard: DashboardData;
  context: SidebarContextData;
  onSelectTab: (tab: NavTab) => void;
  onStartFocus: (pillar: Pillar, minutes?: number) => void;
  onOpenQuickCapture: (pillar: Pillar) => void;
  onQuickCheckin: (input: QuickCheckinInput) => Promise<QuickCheckinResult>;
}

const QUICK_BAR_PLACEHOLDERS: Record<Pillar, string> = {
  english: '记一句英语战果，回车直记…',
  coding: '记一句编程推进，回车直记…',
  reading: '记一句阅读收获，回车直记…',
  fitness: '记一句训练成果，回车直记…',
  thinking: '记一句灵感提纯，回车直记…',
};

const QUICK_BAR_PILLAR_ORDER: readonly Pillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
  'thinking',
] as const;

const CN_HALF_HOUR_NUMERALS: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/**
 * 轻量提取 10 秒快记文本中的专注/运动时长（零 Zod/parser 依赖）。
 * 支持：30分钟 / 30m / 45min / 1.5h / 2 hours / 半小时 / 1个半小时。
 */
function extractInlineDurationMinutes(text: string): number | undefined {
  const halfAfterHour = text.match(
    /(?:^|[^\d.])(\d(?:\.\d)?|[一二两三四五六七八九])\s*个半\s*小时/,
  );
  if (halfAfterHour) {
    const rawNum = halfAfterHour[1] ?? '';
    const base =
      rawNum in CN_HALF_HOUR_NUMERALS
        ? CN_HALF_HOUR_NUMERALS[rawNum]!
        : Number(rawNum);
    const mins = Math.round((base + 0.5) * 60);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) return mins;
  }

  const hourAndMin = text.match(
    /(?:^|[^\d.])(\d(?:\.\d)?)\s*个?小时\s*(\d{1,2})\s*分钟?/,
  );
  if (hourAndMin) {
    const mins = Math.round(Number(hourAndMin[1]) * 60 + Number(hourAndMin[2]));
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) return mins;
  }

  if (/半个?小时/.test(text)) {
    return 30;
  }

  for (const m of text.matchAll(
    /(?:^|[^\d.])(\d{1,3})\s*(?:分钟|minutes?|mins?)(?![a-zA-Z])/gi,
  )) {
    const mins = Math.round(Number(m[1]));
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) return mins;
  }

  for (const m of text.matchAll(
    /(?:^|[^\d.a-zA-Z])(\d{1,2}(?:\.\d{1,2})?)\s*(?:个小时|小时|hours?|hrs?|h)(?![a-zA-Z])/gi,
  )) {
    const mins = Math.round(Number(m[1]) * 60);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) return mins;
  }

  for (const m of text.matchAll(
    /(?:^|[^\d.a-zA-Z])(\d{1,3})\s*m(?![a-zA-Z])/gi,
  )) {
    const mins = Math.round(Number(m[1]));
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) return mins;
  }

  return undefined;
}

export const TodayActionDock = memo(function TodayActionDock({
  dashboard,
  context,
  onSelectTab,
  onStartFocus,
  onOpenQuickCapture,
  onQuickCheckin,
}: TodayActionDockProps) {
  const [quickPillar, setQuickPillar] = useState<Pillar>('english');
  const [quickText, setQuickText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showDetailedCards, setShowDetailedCards] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [lastSavedBanner, setLastSavedBanner] = useState<{
    title: string;
    xpEarned: number;
    queuedOffline?: boolean;
  } | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  const dueVocabCount = dashboard.pending_vocab_count ?? 0;
  const englishCompleted = Boolean(dashboard.pillars.english?.completed);
  const codingCompleted = Boolean(dashboard.pillars.coding?.completed);
  const readingCompleted = Boolean(dashboard.pillars.reading?.completed);
  const fitnessCompleted = Boolean(dashboard.pillars.fitness?.completed);

  const lootFitnessSets = countTodayFitnessSets(dashboard.today_loot);
  const effectiveSets = Math.max(context.todayFitnessSets, lootFitnessSets);
  const activeOrRecommendedSplit =
    context.todaySplit ?? context.recommendedSplit;
  const splitLabel = SPLIT_META[activeOrRecommendedSplit]?.label ?? '胸';

  const bookPct = context.activeBook
    ? computeBookProgressPercent(
        context.activeBook.current_page,
        Math.max(1, context.activeBook.total_pages),
      )
    : 0;

  const actions: Array<{
    id: DailyCorePillar;
    title: string;
    primaryText: string;
    subText: string;
    ctaLabel: string;
    focusLabel: string;
    completed: boolean;
    dotClass: string;
    badgeText: string;
    badgeClass: string;
    Icon: typeof BookA;
  }> = [
    {
      id: 'english',
      title: '英语下一步',
      primaryText:
        dueVocabCount > 0
          ? `${dueVocabCount} 词到期需复习`
          : englishCompleted
            ? '今日词库与专注已达标'
            : '外部刷词打卡 / 导入新词',
      subText:
        dueVocabCount > 0
          ? '开刷 SRS 闪卡并混抽词块造句'
          : '3 秒记录「不背单词」或抽词输出',
      ctaLabel: dueVocabCount > 0 ? '去刷闪卡' : '进入英语专栏',
      focusLabel: '10m 破冰',
      completed: englishCompleted,
      dotClass: 'bg-sky-accent',
      badgeText:
        dueVocabCount > 0
          ? `${dueVocabCount} 待刷`
          : englishCompleted
            ? '已达标'
            : '待破冰',
      badgeClass:
        dueVocabCount > 0
          ? 'border-coral-accent/35 bg-coral-accent/15 text-coral-ink'
          : englishCompleted
            ? 'border-mint-accent/35 bg-mint-accent/14 text-mint-ink'
            : 'border-sky-accent/30 bg-sky-accent/12 text-sky-ink',
      Icon: BookA,
    },
    {
      id: 'coding',
      title: '编程当前课题',
      primaryText: context.codingLoading
        ? '同步路线图进度…'
        : context.nextMilestone
          ? context.nextMilestone.title
          : context.allMilestonesDone
            ? '全部路线图关卡已通关'
            : '添加首个编程闯关课题',
      subText: context.nextMilestone
        ? `${context.nextMilestone.phase}${
            context.codingTotalCount > 0
              ? ` · 已通关 ${context.codingDoneCount}/${context.codingTotalCount}`
              : ''
          }`
        : '复述排雷结论沉淀进代码踩坑图鉴',
      ctaLabel: context.nextMilestone ? '继续攻坚' : '进入编程专栏',
      focusLabel: '10m 破冰',
      completed: codingCompleted,
      dotClass: 'bg-violet-accent',
      badgeText:
        context.nextMilestone?.status === 'in_progress'
          ? '攻坚中'
          : codingCompleted
            ? '已达标'
            : 'Boss 关',
      badgeClass:
        codingCompleted
          ? 'border-mint-accent/35 bg-mint-accent/14 text-mint-ink'
          : 'border-violet-accent/35 bg-violet-accent/14 text-violet-ink',
      Icon: context.nextMilestone ? Compass : Code2,
    },
    {
      id: 'reading',
      title: '阅读与闪记',
      primaryText: context.readingLoading
        ? '同步在读书架…'
        : context.activeBook
          ? `《${context.activeBook.title}》`
          : context.pendingInboxCount > 0
            ? `${context.pendingInboxCount} 条碎片闪记待提纯`
            : '添加第一本在读书籍',
      subText: context.activeBook
        ? `${context.activeBookChapter ? `${context.activeBookChapter} · ` : ''}进度 ${bookPct}%${
            context.pendingInboxCount > 0
              ? ` · 待挖闪记 ${context.pendingInboxCount} 条`
              : ''
          }`
        : '章节制记收获，随手收集金句与推文',
      ctaLabel: context.activeBook ? '记本章收获' : '进入阅读专栏',
      focusLabel: '10m 破冰',
      completed: readingCompleted,
      dotClass: 'bg-amber-accent',
      badgeText:
        context.pendingInboxCount > 0
          ? `${context.pendingInboxCount} 闪记`
          : readingCompleted
            ? '已达标'
            : '在读',
      badgeClass:
        readingCompleted
          ? 'border-mint-accent/35 bg-mint-accent/14 text-mint-ink'
          : 'border-amber-accent/35 bg-amber-accent/14 text-amber-ink',
      Icon: BookMarked,
    },
    {
      id: 'fitness',
      title: '健身今日排期',
      primaryText:
        effectiveSets > 0
          ? `${splitLabel}日 · 已完成 ${effectiveSets} 组`
          : context.todaySplit
            ? `已选定：${splitLabel}日训练`
            : `智能推荐：${splitLabel}日`,
      subText:
        effectiveSets > 0
          ? `补剂已打卡 ${context.supplementsCompletedCount}/2 · 自动比对 PR`
          : '依据近 7 天肌群轮换推算，避免连续疲劳',
      ctaLabel: effectiveSets > 0 ? '继续记组' : '进入健身开练',
      focusLabel: '10m 热身',
      completed: fitnessCompleted || effectiveSets > 0,
      dotClass: 'bg-mint-accent',
      badgeText:
        effectiveSets > 0
          ? `${effectiveSets} 组`
          : context.todaySplit
            ? '已排期'
            : '轮换推荐',
      badgeClass:
        fitnessCompleted || effectiveSets > 0
          ? 'border-mint-accent/35 bg-mint-accent/14 text-mint-ink'
          : 'border-amber-accent/35 bg-amber-accent/14 text-amber-ink',
      Icon: Dumbbell,
    },
  ];

  const pendingActionCount = actions.filter((a) => !a.completed).length;
  const detectedQuickDuration = quickText.trim()
    ? extractInlineDurationMinutes(quickText)
    : undefined;

  async function handleQuickSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    const summary = quickText.trim();
    if (!summary) {
      setInlineError('先写一句简短成果再入账（哪怕 4 个字也能立拿 +30 XP）');
      return;
    }

    const durationMinutes = extractInlineDurationMinutes(summary);

    setSubmitting(true);
    setInlineError(null);
    try {
      const res = await onQuickCheckin({
        pillar: quickPillar,
        summary,
        ...(durationMinutes ? { durationMinutes } : {}),
      });
      if (res.ok) {
        setQuickText('');
        setLastSavedBanner({
          title: res.title ?? summary.slice(0, 32),
          xpEarned: res.xpEarned ?? 30,
          queuedOffline: res.queuedOffline,
        });
        if (bannerTimerRef.current !== null) {
          window.clearTimeout(bannerTimerRef.current);
        }
        bannerTimerRef.current = window.setTimeout(() => {
          setLastSavedBanner(null);
          bannerTimerRef.current = null;
        }, 3200);
      } else {
        setInlineError(res.error ?? '入账失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="3 秒起手极速记账"
      className="tactile-card rounded-2xl p-3 sm:p-3.5"
    >
      {/* Compact Single-Card 10-Second Quick Checkin Bar (No duplicate 4 cards by default) */}
      <form
        onSubmit={handleQuickSubmit}
        className="space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
              <Zap className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
              <span>10 秒随手记一笔</span>
            </span>
            {detectedQuickDuration && (
              <span className="rounded-md border border-mint-accent/35 bg-mint-accent/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-mint-ink">
                自动计入 {detectedQuickDuration}m
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* 5 Pillar Dot Selector */}
            <div
              role="group"
              aria-label="选择快速记账支柱"
              className="flex flex-wrap items-center gap-1"
            >
              {QUICK_BAR_PILLAR_ORDER.filter((p) => ALL_PILLARS.includes(p)).map(
                (pillar) => {
                  const pMeta = PILLAR_META[pillar];
                  const selected = quickPillar === pillar;
                  return (
                    <button
                      key={pillar}
                      type="button"
                      disabled={submitting}
                      aria-pressed={selected}
                      onClick={() => {
                        setQuickPillar(pillar);
                        setInlineError(null);
                      }}
                      className={`v13-jelly inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-lg px-2 text-[11.5px] font-semibold disabled:opacity-50 sm:min-h-[30px] sm:px-2 ${
                        selected
                          ? `${pMeta.accentBgSoft} text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]`
                          : 'v13-tonal-chip'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${pMeta.dotColor}`}
                      />
                      <span className="truncate">{pMeta.shortLabel}</span>
                    </button>
                  );
                },
              )}
            </div>

            <button
              type="button"
              aria-expanded={showDetailedCards}
              onClick={() => setShowDetailedCards((v) => !v)}
              className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-[11px] text-ink-muted hover:text-ink sm:min-h-[30px]"
            >
              <span>
                {showDetailedCards
                  ? '收起快捷动作'
                  : `快捷动作${pendingActionCount > 0 ? ` (${pendingActionCount})` : ''}`}
              </span>
              {showDetailedCards ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={quickText}
            disabled={submitting}
            onChange={(e) => {
              setQuickText(e.target.value);
              if (inlineError) setInlineError(null);
            }}
            placeholder={QUICK_BAR_PLACEHOLDERS[quickPillar]}
            aria-label="10 秒随手记一笔内容"
            maxLength={300}
            className="input-obsidian min-h-[42px] w-full min-w-0 flex-1 rounded-xl px-3 text-sm sm:min-h-[38px] sm:text-xs"
          />

          <button
            type="submit"
            disabled={submitting || !quickText.trim()}
            className="btn-mango v13-jelly inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs font-extrabold sm:min-h-[38px]"
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>入账中…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 stroke-[2.2]" />
                <span>入账 +30 XP</span>
              </>
            )}
          </button>
        </div>

        {inlineError && (
          <div
            role="alert"
            className="flex items-center gap-1.5 text-xs font-medium text-coral-ink"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-coral-ink" />
            <span>{inlineError}</span>
          </div>
        )}

        {lastSavedBanner && !inlineError && (
          <div
            role="status"
            className={`flex flex-wrap items-center gap-2 text-xs font-semibold ${
              lastSavedBanner.queuedOffline ? 'text-amber-ink' : 'text-mint-ink'
            }`}
          >
            <CheckCircle2
              className={`h-3.5 w-3.5 shrink-0 ${
                lastSavedBanner.queuedOffline ? 'text-amber-ink' : 'text-mint-ink'
              }`}
            />
            <span className="truncate">
              {lastSavedBanner.queuedOffline
                ? `已暂存离线队列「${lastSavedBanner.title}」，联网后自动入账`
                : `已直接入账「${lastSavedBanner.title}」`}
            </span>
            {!lastSavedBanner.queuedOffline && (
              <span className="rounded-md border border-amber-accent/35 bg-amber-accent/16 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                +{lastSavedBanner.xpEarned} XP
              </span>
            )}
          </div>
        )}
      </form>

      {/* Collapsible 4-Pillar Quick Actions (Hidden by default to eliminate duplication) */}
      {showDetailedCards && (
        <div
          data-v13-fold="open"
          className="v13-spatial-fold mt-3 grid grid-cols-1 gap-2.5 border-t border-hairline pt-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {actions.map((item) => {
            const Icon = item.Icon;
            const pillarMeta = PILLAR_META[item.id];
            return (
              <div
                key={item.id}
                className="tactile-well flex min-w-0 flex-col justify-between rounded-xl p-3 transition hover:border-hairline-strong"
              >
                <div className="w-full min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink-2">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${item.dotClass}`}
                      />
                      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      <span className="truncate">{item.title}</span>
                    </span>

                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${item.badgeClass}`}
                    >
                      {item.completed && (
                        <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                      )}
                      <span>{item.badgeText}</span>
                    </span>
                  </div>

                  <p className="mt-1.5 truncate text-[13px] font-bold text-ink">
                    {item.primaryText}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                    {item.subText}
                  </p>
                </div>

                {/* 1-Tap Low-Friction Micro-Actions + Pillar Column Jump */}
                <div className="mt-2.5 space-y-1.5 border-t border-hairline pt-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onStartFocus(item.id, 10)}
                      title={`立即开启 ${pillarMeta.shortLabel} 10 分钟破冰专注`}
                      className="btn-secondary inline-flex min-h-[38px] min-w-0 items-center justify-center gap-1 rounded-[10px] px-2 text-[11px] font-bold text-ink"
                    >
                      <Play
                        className={`h-3 w-3 shrink-0 fill-current ${pillarMeta.accentText}`}
                      />
                      <span className="truncate">{item.focusLabel}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuickCapture(item.id)}
                      title={`打开「${pillarMeta.shortLabel}」3 秒直记`}
                      className="btn-secondary inline-flex min-h-[38px] min-w-0 items-center justify-center gap-1 rounded-[10px] px-2 text-[11px] font-bold text-ink"
                    >
                      <Zap className="h-3 w-3 shrink-0 text-amber-ink" />
                      <span className="truncate">3 秒直记</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className="group flex min-h-[36px] w-full items-center justify-between rounded-lg px-2 text-[11px] font-semibold text-ink-2 transition hover:bg-[var(--surface-tint-hover)] hover:text-amber-ink"
                  >
                    <span className="truncate">{item.ctaLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});
