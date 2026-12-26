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
      dotClass: 'bg-[#4da6ff]',
      badgeText:
        dueVocabCount > 0
          ? `${dueVocabCount} 待刷`
          : englishCompleted
            ? '已达标'
            : '待破冰',
      badgeClass:
        dueVocabCount > 0
          ? 'border-[#ff5c5c]/35 bg-[#ff5c5c]/15 text-[#ff9999]'
          : englishCompleted
            ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]'
            : 'border-[#4da6ff]/30 bg-[#4da6ff]/12 text-[#7cc2ff]',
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
      dotClass: 'bg-[#a78bfa]',
      badgeText:
        context.nextMilestone?.status === 'in_progress'
          ? '攻坚中'
          : codingCompleted
            ? '已达标'
            : 'Boss 关',
      badgeClass:
        codingCompleted
          ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]'
          : 'border-[#a78bfa]/35 bg-[#a78bfa]/14 text-[#c6b2ff]',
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
      dotClass: 'bg-[#ffb627]',
      badgeText:
        context.pendingInboxCount > 0
          ? `${context.pendingInboxCount} 闪记`
          : readingCompleted
            ? '已达标'
            : '在读',
      badgeClass:
        readingCompleted
          ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]'
          : 'border-[#ffb627]/35 bg-[#ffb627]/14 text-[#ffd275]',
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
      dotClass: 'bg-[#2dd4a8]',
      badgeText:
        effectiveSets > 0
          ? `${effectiveSets} 组`
          : context.todaySplit
            ? '已排期'
            : '轮换推荐',
      badgeClass:
        fitnessCompleted || effectiveSets > 0
          ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]'
          : 'border-[#ffb627]/35 bg-[#ffb627]/14 text-[#ffd275]',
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
      aria-label="今日破冰微行动"
      className="tactile-card rounded-2xl p-4 sm:p-5"
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold tracking-tight text-[#f7f8fc]">
            今日破冰微行动
          </h2>
          <span className="rounded-lg border border-[#ffb627]/30 bg-[#ffb627]/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffd275]">
            3 秒起手
          </span>
          <span className="rounded-lg border border-white/[0.08] bg-[#131621] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#c4cbe0]">
            {pendingActionCount === 0
              ? '4 大支柱全部就绪'
              : `剩余 ${pendingActionCount} 项待破冰`}
          </span>
        </div>
        <button
          type="button"
          aria-expanded={showDetailedCards}
          onClick={() => setShowDetailedCards((v) => !v)}
          className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs text-[#98a2be] hover:text-[#f7f8fc] sm:min-h-[34px]"
        >
          <span>{showDetailedCards ? '收起微行动详情' : '展开微行动详情'}</span>
          {showDetailedCards ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Inline 「10 秒随手记一笔」 Direct Quick-Capture Bar (Top of Dock for Immediate Mobile Reach) */}
      <form
        onSubmit={handleQuickSubmit}
        className="tactile-well mb-4 rounded-2xl p-3 transition focus-within:border-[#ffb627]/45 sm:p-3.5"
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
              <Zap className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
              <span>10 秒随手记一笔</span>
            </span>
            <span className="text-[11px] text-[#98a2be]">
              免弹窗免 Gemini，回车直接入账
            </span>
            {detectedQuickDuration && (
              <span className="rounded-md border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-[#3de0b6]">
                自动计入 {detectedQuickDuration}m
              </span>
            )}
          </div>

          {/* 5 Pillar Dot Selector */}
          <div
            role="group"
            aria-label="选择快速记账支柱"
            className="grid grid-cols-5 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5"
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
                    className={`inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-xl border px-1.5 text-xs font-semibold transition disabled:opacity-50 sm:min-h-[34px] sm:px-2.5 ${
                      selected
                        ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                        : 'border-white/[0.06] bg-[#191d2b] text-[#98a2be] hover:border-white/[0.14] hover:text-[#f7f8fc]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${pMeta.dotColor}`}
                    />
                    <span className="truncate">{pMeta.shortLabel}</span>
                  </button>
                );
              },
            )}
          </div>
        </div>

        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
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
            className="input-obsidian min-h-[44px] w-full min-w-0 flex-1 rounded-xl px-3.5 text-sm sm:min-h-[42px] sm:text-xs"
          />

          <button
            type="submit"
            disabled={submitting || !quickText.trim()}
            className="btn-mango inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs font-extrabold sm:min-h-[42px]"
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
            className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#ff9999]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#ff5c5c]" />
            <span>{inlineError}</span>
          </div>
        )}

        {lastSavedBanner && !inlineError && (
          <div
            role="status"
            className={`mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold ${
              lastSavedBanner.queuedOffline ? 'text-[#ffd275]' : 'text-[#3de0b6]'
            }`}
          >
            <CheckCircle2
              className={`h-3.5 w-3.5 shrink-0 ${
                lastSavedBanner.queuedOffline ? 'text-[#ffb627]' : 'text-[#2dd4a8]'
              }`}
            />
            <span className="truncate">
              {lastSavedBanner.queuedOffline
                ? `已暂存离线队列「${lastSavedBanner.title}」，联网后自动入账`
                : `已直接入账「${lastSavedBanner.title}」`}
            </span>
            {!lastSavedBanner.queuedOffline && (
              <span className="rounded-md border border-[#ffb627]/35 bg-[#ffb627]/16 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffd275]">
                +{lastSavedBanner.xpEarned} XP
              </span>
            )}
          </div>
        )}
      </form>

      {/* Compact 4-Pillar 1-Tap Micro-Win Strip (Default) or Expanded Detail Cards */}
      {!showDetailedCards ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {actions.map((item) => {
            const pillarMeta = PILLAR_META[item.id];
            return (
              <div
                key={item.id}
                className="tactile-well flex min-h-[52px] min-w-0 items-center justify-between gap-2.5 rounded-xl px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className="flex min-h-[40px] min-w-0 flex-1 flex-col justify-center items-start text-left"
                >
                  <span className="inline-flex max-w-full items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${item.dotClass}`}
                    />
                    <span className="shrink-0">{pillarMeta.shortLabel}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0 font-mono text-[10px] font-bold tabular-nums ${item.badgeClass}`}
                    >
                      {item.badgeText}
                    </span>
                  </span>
                  <span className="mt-0.5 max-w-full truncate text-[11px] text-[#98a2be]">
                    {item.primaryText}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartFocus(item.id, 10)}
                  title={`开启 ${pillarMeta.shortLabel} 10 分钟破冰专注`}
                  aria-label={`开启${pillarMeta.shortLabel} 10分钟破冰`}
                  className="btn-secondary inline-flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#f7f8fc]"
                >
                  <Play
                    className={`h-3.5 w-3.5 fill-current ${pillarMeta.accentText}`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {actions.map((item) => {
            const Icon = item.Icon;
            const pillarMeta = PILLAR_META[item.id];
            return (
              <div
                key={item.id}
                className="tactile-well flex min-w-0 flex-col justify-between rounded-xl p-3.5 transition hover:border-white/[0.15]"
              >
                <div className="w-full min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#c4cbe0]">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${item.dotClass}`}
                      />
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[#98a2be]" />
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

                  <p className="mt-2 truncate text-[13.5px] font-bold text-[#f7f8fc]">
                    {item.primaryText}
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] text-[#98a2be]">
                    {item.subText}
                  </p>
                </div>

                {/* 1-Tap Low-Friction Micro-Actions + Pillar Column Jump */}
                <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onStartFocus(item.id, 10)}
                      title={`立即开启 ${pillarMeta.shortLabel} 10 分钟破冰专注`}
                      className="btn-secondary inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-[10px] px-2 text-[11.5px] font-bold text-[#f7f8fc]"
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
                      className="btn-secondary inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-[10px] px-2 text-[11.5px] font-bold text-[#f7f8fc]"
                    >
                      <Zap className="h-3 w-3 shrink-0 text-[#ffb627]" />
                      <span className="truncate">3 秒直记</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className="group flex min-h-[40px] w-full items-center justify-between rounded-lg px-2 text-[11.5px] font-semibold text-[#c4cbe0] transition hover:bg-white/[0.05] hover:text-[#ffc44d]"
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
