'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Shield } from 'lucide-react';
import { DAILY_CORE_PILLARS } from '@/types/compound';
import { PILLAR_LABELS_CN } from '@/lib/v2/extended';
import { PillarEmblemSvg } from '@/components/TactileIcons';
import { useV2 } from './context';
import { MotivationPanel } from './MotivationPanel';
import { Button, SectionLabel, Sheet, Tag, cx } from './ui';

const ATOMIC_FOUR_LAWS: ReadonlyArray<{ title: string; tip: string }> = [
  { title: '1. 让它显而易见', tip: '给每个学习时段绑一个固定触发点：晚饭后坐回桌前，直接点开输出页。' },
  { title: '2. 让它有吸引力', tip: '把每次行动看作给理想身份投 1 票，不追求完美，只追求今天在场。' },
  { title: '3. 让它简单', tip: '卡住时先按「2 分钟」破冰——读 1 页、听 1 句、记 1 个报错就行。' },
  { title: '4. 让它令人满足', tip: '学完顺手写一条输出落库，热力图和连胜会替你留住复利痕迹。' },
];

export function MotivationSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { dashboard, dashboardLoading } = useV2();
  const [lawsOpen, setLawsOpen] = useState(false);

  const stats = dashboard?.stats ?? null;
  const currentXp = stats?.current_level_xp ?? 0;
  const nextXp = Math.max(1, stats?.next_level_xp ?? 100);
  const xpPct = Math.min(100, Math.max(0, Math.round((currentXp / nextXp) * 100)));
  const xpRemaining = Math.max(0, nextXp - currentXp);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="动力与复盘"
      wide
      footer={
        <Button size="md" variant="secondary" block onClick={onClose}>
          关闭
        </Button>
      }
    >
      {dashboardLoading && !dashboard ? (
        <div aria-hidden className="space-y-4 pt-2">
          <div className="v2-skeleton h-10 w-40" />
          <div className="v2-skeleton h-20 w-full" />
          <div className="v2-skeleton h-28 w-full" />
        </div>
      ) : !dashboard || !stats ? (
        <p className="py-8 text-[14px] text-v2-ink-2">暂时还没有拿到动力与进度数据。</p>
      ) : (
        <div className="space-y-6 pt-1">
          {/* 等级与 XP */}
          <section aria-label="等级与经验" className="rounded-[20px] bg-v2-well p-4">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <span className="v2-num text-[28px] font-semibold leading-none text-v2-ink">
                  Lv.{stats.level}
                </span>
                <span className="v2-num text-[14px] text-v2-ink-2">{stats.total_xp} XP</span>
              </div>
              <span className="v2-num text-[13px] text-v2-ink-3">
                距下一级还差 {xpRemaining} XP
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="当前等级经验进度"
              aria-valuenow={xpPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-v2-surface"
            >
              <div className="v2-bar-elastic h-full rounded-full bg-v2-terra" style={{ width: `${xpPct}%` }} />
            </div>
          </section>

          {/* 连胜与护盾 */}
          <section aria-label="连胜与护盾" className="border-t border-v2-line pt-5">
            <SectionLabel>连胜</SectionLabel>
            <div className="v2-num mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] text-v2-ink-2">
              <span>
                当前连续 <strong className="font-semibold text-v2-ink">{stats.current_streak}</strong> 天
              </span>
              <span aria-hidden="true" className="text-v2-ink-3">·</span>
              <span>
                最佳 <strong className="font-semibold text-v2-ink">{stats.best_streak}</strong> 天
              </span>
              <span aria-hidden="true" className="text-v2-ink-3">·</span>
              <span className="inline-flex items-center gap-1">
                <Shield aria-hidden className="h-3.5 w-3.5 text-v2-forest" />
                连胜护盾 <strong className="font-semibold text-v2-ink">{stats.shield_remaining}</strong> 枚
              </span>
              {stats.shield_active && stats.shield_remaining > 0 && (
                <Tag tone="forest">护盾保护中</Tag>
              )}
            </div>
            {stats.last_perfect_date && (
              <p className="v2-num mt-1.5 text-[12px] text-v2-ink-3">
                最近全满贯：{stats.last_perfect_date}
              </p>
            )}
          </section>

          {/* 今日四柱打卡状态 */}
          <section aria-label="今日四柱状态" className="border-t border-v2-line pt-5">
            <SectionLabel>今日四栏</SectionLabel>
            <ul className="mt-2 divide-y divide-v2-line">
              {DAILY_CORE_PILLARS.map((pillar) => {
                const prog = dashboard.pillars[pillar];
                const focused = prog?.focused_minutes ?? 0;
                const target = Math.max(1, prog?.target_minutes ?? 60);
                const pct = Math.min(100, Math.max(0, prog?.completion_percent ?? 0));
                const statusLabel = prog?.completed
                  ? '已完成'
                  : focused > 0 || (prog?.logs_count ?? 0) > 0
                    ? '进行中'
                    : '还没动';
                return (
                  <li key={pillar} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2.5 text-[14px] font-medium text-v2-ink">
                        <PillarEmblemSvg pillar={pillar} className="h-7 w-7 rounded-[10px]" />
                        <span>{PILLAR_LABELS_CN[pillar]}</span>
                      </span>
                      <div className="flex items-baseline gap-2.5">
                        <span className="v2-num text-[13px] text-v2-ink-2">
                          {focused} / {target} 分钟
                        </span>
                        <span
                          className={cx(
                            'text-[12px] font-medium',
                            prog?.completed ? 'text-v2-forest' : 'text-v2-ink-3',
                          )}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
                      <div
                        className={cx(
                          'v2-bar-elastic h-full rounded-full',
                          prog?.completed ? 'bg-v2-forest' : 'bg-v2-terra',
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* 7 日四栏分布与最小动作 */}
          <section aria-label="7 日四栏分布" className="border-t border-v2-line pt-5">
            <SectionLabel>最近 7 天四栏分布</SectionLabel>
            <div className="mt-3">
              <MotivationPanel onCloseSheet={onClose} />
            </div>
          </section>

          {/* 原子习惯四定律轻提示（默认折叠） */}
          <section aria-label="原子习惯四定律" className="border-t border-v2-line pt-3">
            <button
              type="button"
              aria-expanded={lawsOpen}
              onClick={() => setLawsOpen((v) => !v)}
              className="flex h-11 w-full items-center justify-between gap-2 text-left text-[13px] font-semibold text-v2-ink-2 hover:text-v2-ink"
            >
              <span>原子习惯四定律提示</span>
              {lawsOpen ? (
                <ChevronUp aria-hidden className="h-4 w-4 text-v2-ink-3" />
              ) : (
                <ChevronDown aria-hidden className="h-4 w-4 text-v2-ink-3" />
              )}
            </button>
            {lawsOpen && (
              <ul className="v2-rise mt-1 divide-y divide-v2-line border-t border-v2-line">
                {ATOMIC_FOUR_LAWS.map((law) => (
                  <li key={law.title} className="py-2.5">
                    <p className="text-[13px] font-semibold text-v2-ink">{law.title}</p>
                    <p className="v2-serif mt-0.5 text-[13px] text-v2-ink-2">{law.tip}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Sheet>
  );
}
