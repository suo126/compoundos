'use client';

import { memo } from 'react';
import {
  ArrowRight,
  BookA,
  BookMarked,
  Check,
  Code2,
  Compass,
  Dumbbell,
} from 'lucide-react';
import type { DashboardData, NavTab } from '@/types/compound';
import { SPLIT_META } from '@/components/fitness/fitness-meta';
import { computeBookProgressPercent } from '@/components/reading/types';
import type { SidebarContextData } from '@/components/sidebar/useSidebarContext';
import { countTodayFitnessSets } from './ui-meta';

interface TodayActionDockProps {
  dashboard: DashboardData;
  context: SidebarContextData;
  onSelectTab: (tab: NavTab) => void;
}

export const TodayActionDock = memo(function TodayActionDock({
  dashboard,
  context,
  onSelectTab,
}: TodayActionDockProps) {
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
    id: Exclude<NavTab, 'today'>;
    title: string;
    primaryText: string;
    subText: string;
    ctaLabel: string;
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
      ctaLabel: dueVocabCount > 0 ? '去刷闪卡' : '进入英语',
      completed: englishCompleted,
      dotClass: 'bg-[#4da6ff]',
      badgeText: dueVocabCount > 0 ? `${dueVocabCount} 待刷` : englishCompleted ? '已达标' : '待打卡',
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
      ctaLabel: context.nextMilestone ? '继续攻坚' : '进入编程',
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
      ctaLabel: context.activeBook ? '记本章收获' : '进入书架',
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
      ctaLabel: effectiveSets > 0 ? '继续记组' : '去开练',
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

  return (
    <section
      aria-label="今日下一步行动队列"
      className="tactile-card rounded-2xl p-4 sm:p-5"
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-bold tracking-tight text-[#f7f8fc]">
            今日行动导航
          </h2>
          <span className="rounded-lg border border-white/[0.08] bg-[#131621] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#c4cbe0]">
            {pendingActionCount === 0
              ? '4 大支柱全部就绪'
              : `剩余 ${pendingActionCount} 项待推进`}
          </span>
        </div>
        <span className="text-xs text-[#98a2be]">
          跨专栏实时汇总待办锚点，点击直达执行现场
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {actions.map((item) => {
          const Icon = item.Icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="tactile-well group flex min-h-[96px] min-w-0 flex-col justify-between rounded-xl p-3.5 text-left transition hover:border-white/[0.16] hover:bg-[#181c2b] active:translate-y-[1px]"
            >
              <div className="w-full min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#c4cbe0]">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${item.dotClass}`}
                    />
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#98a2be] transition group-hover:text-[#f7f8fc]" />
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

                <p className="mt-2 truncate text-[13.5px] font-bold text-[#f7f8fc] group-hover:text-white">
                  {item.primaryText}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] text-[#98a2be]">
                  {item.subText}
                </p>
              </div>

              <div className="mt-2.5 flex items-center justify-between pt-1 text-[11.5px] font-semibold text-[#c4cbe0] transition group-hover:text-[#ffc44d]">
                <span>{item.ctaLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
});
