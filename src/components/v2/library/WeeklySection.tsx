'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import type { WeeklyInsightsResponse } from '@/types/compound';
import { fetchWeeklyInsights } from '@/lib/v2/client';
import { PILLAR_LABELS_CN, buildWeeklyMarkdown } from '@/lib/v2/extended';
import { formatMinutes } from '@/lib/v2/output';
import { V24_ASSETS } from '@/lib/v2/v24';
import { useV2 } from '../context';
import { MotivationPanel } from '../MotivationPanel';
import { AssetIcon } from '../V2Media';
import { Button, SectionLabel, Tag } from '../ui';
import { WeeklyCommitmentsSection } from './WeeklyCommitmentsSection';

export function WeeklySection() {
  const { navigate, toast } = useV2();
  const [insights, setInsights] = useState<WeeklyInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fallbackMd, setFallbackMd] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchWeeklyInsights();
    if (res.ok) {
      setInsights(res.data);
      setError(null);
    } else if (res.status !== 401) {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function copyMarkdown() {
    if (!insights) return;
    const md = buildWeeklyMarkdown(insights);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(md);
        toast('复盘 Markdown 已复制', 'success');
        return;
      }
    } catch {
      // 降级展示文本框供手动复制
    }
    setFallbackMd(md);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  if (loading && !insights) {
    return (
      <div className="space-y-8">
        <section aria-label="本周承诺" className="border-b border-v2-line pb-7">
          <WeeklyCommitmentsSection />
        </section>
        <div aria-hidden className="space-y-4">
          <div className="v2-skeleton h-6 w-44" />
          <div className="v2-skeleton h-16 w-full" />
          <div className="v2-skeleton h-24 w-full" />
        </div>
      </div>
    );
  }

  if (error && !insights) {
    return (
      <div className="space-y-8">
        <section aria-label="本周承诺" className="border-b border-v2-line pb-7">
          <WeeklyCommitmentsSection />
        </section>
        <div className="pt-2">
          <p className="text-[15px] text-v2-ink-2">周复盘没加载出来：{error}</p>
          <Button variant="secondary" className="mt-4" onClick={() => void load()}>
            重试
          </Button>
        </div>
      </div>
    );
  }

  if (!insights) {
    return (
      <div className="space-y-8">
        <section aria-label="本周承诺" className="border-b border-v2-line pb-7">
          <WeeklyCommitmentsSection />
        </section>
        <div className="pt-2">
          <p className="text-[15px] text-v2-ink-2">暂时还没有本周复盘数据。</p>
          <Button variant="secondary" className="mt-4" onClick={() => void load()}>
            重新读取
          </Button>
        </div>
      </div>
    );
  }

  const { window: win, summary, diagnosis, pillars, milestones, top_tags, highlights, weekly_review_prompt } = insights;

  return (
    <div className="space-y-8">
      {/* 本周 If-Then 承诺管理区 */}
      <section aria-label="本周承诺" className="rounded-[22px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <WeeklyCommitmentsSection />
      </section>

      {/* 7 日四栏分布与动力 */}
      <section aria-label="7 日四栏分布与动力" className="rounded-[22px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <SectionLabel>
          <span className="inline-flex items-center gap-2">
            <AssetIcon src={V24_ASSETS.vaultChart} size={24} />
            <span>7 日与动力</span>
          </span>
        </SectionLabel>
        <div className="mt-3">
          <MotivationPanel weeklyInsights={insights} />
        </div>
      </section>

      {/* 头部日期窗口 + 复制 Markdown */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="v2-num text-[13px] text-v2-ink-3">
          {win.current_start} — {win.current_end}
        </span>
        <Button size="md" variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => void copyMarkdown()}>
          复制 Markdown
        </Button>
      </div>

      {fallbackMd && (
        <div className="space-y-2">
          <textarea
            readOnly
            value={fallbackMd}
            rows={6}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="周复盘 Markdown 文本"
            className="block w-full rounded-[14px] border border-v2-line bg-v2-well p-3 text-v2-ink outline-none"
          />
          <Button size="md" variant="ghost" onClick={() => setFallbackMd(null)}>
            收起
          </Button>
        </div>
      )}

      {/* 诊断结论 */}
      <section aria-label="本周结论">
        <h2 className="v2-serif-title text-[22px] text-v2-ink">{diagnosis.headline}</h2>
        <p className="v2-serif mt-2 text-[15px] text-v2-ink-2">{diagnosis.suggestion}</p>
      </section>

      {/* 概览数字 */}
      <dl className="grid grid-cols-2 gap-y-4 border-y border-v2-line py-4 sm:grid-cols-4 sm:divide-x sm:divide-v2-line">
        <div className="sm:pr-4">
          <dt className="text-[12px] text-v2-ink-3">本周时长</dt>
          <dd className="v2-num mt-1 text-[18px] font-semibold text-v2-ink">
            {formatMinutes(summary.current_minutes)}
          </dd>
        </div>
        <div className="sm:px-4">
          <dt className="text-[12px] text-v2-ink-3">输出条数</dt>
          <dd className="v2-num mt-1 text-[18px] font-semibold text-v2-ink">{summary.current_logs} 条</dd>
        </div>
        <div className="sm:px-4">
          <dt className="text-[12px] text-v2-ink-3">活跃天数</dt>
          <dd className="v2-num mt-1 text-[18px] font-semibold text-v2-ink">{summary.active_days} 天</dd>
        </div>
        <div className="sm:pl-4">
          <dt className="text-[12px] text-v2-ink-3">连续天数</dt>
          <dd className="v2-num mt-1 text-[18px] font-semibold text-v2-ink">{summary.current_streak} 天</dd>
        </div>
      </dl>

      {/* 四支柱对比 */}
      <section aria-label="四支柱对比">
        <SectionLabel>四支柱对比</SectionLabel>
        <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
          {pillars.map((p) => {
            const pct = Math.max(0, Math.min(100, p.target_completion_pct));
            return (
              <li key={p.pillar} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-medium text-v2-ink">
                    {PILLAR_LABELS_CN[p.pillar] ?? p.pillar}
                  </span>
                  <span className="v2-num text-[13px] text-v2-ink-2">
                    本周 {p.current_minutes} 分 · 上周 {p.prev_minutes} 分 · 目标 {pct}%
                  </span>
                </div>
                <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
                  <div
                    className={pct >= 100 ? 'v2-bar-elastic h-full rounded-full bg-v2-forest' : 'v2-bar-elastic h-full rounded-full bg-v2-terra'}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 里程碑摘要 */}
      <section aria-label="里程碑摘要">
        <SectionLabel>里程碑</SectionLabel>
        <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line text-[14px]">
          <li className="flex items-center justify-between py-3">
            <span className="text-v2-ink-3">词汇</span>
            <span className="v2-num text-v2-ink">
              共 {milestones.vocab_total} 词 · 待复习 {milestones.vocab_due} 词
            </span>
          </li>
          <li className="flex items-center justify-between py-3">
            <span className="text-v2-ink-3">编程</span>
            <span className="v2-num text-v2-ink">
              完成 {milestones.coding_done}/{milestones.coding_total} 节点
            </span>
          </li>
          <li className="flex items-center justify-between py-3">
            <span className="text-v2-ink-3">阅读</span>
            <span className="v2-num text-v2-ink">
              在读 {milestones.books_reading} 本 · 已读完 {milestones.books_finished} 本
            </span>
          </li>
          <li className="flex items-center justify-between gap-4 py-3">
            <span className="shrink-0 text-v2-ink-3">健身（7 天）</span>
            <span className="v2-num truncate text-right text-v2-ink">
              {milestones.fitness_sets_7d} 组 · {milestones.fitness_prs_7d} 次 PR
              {milestones.fitness_top_pr ? ` · ${milestones.fitness_top_pr}` : ''}
            </span>
          </li>
        </ul>
      </section>

      {/* 高频标签 */}
      {top_tags.length > 0 && (
        <section aria-label="高频标签">
          <SectionLabel>高频标签</SectionLabel>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {top_tags.map((t) => (
              <Tag key={t.tag} tone="accent">
                #{t.tag} {t.count}
              </Tag>
            ))}
          </div>
        </section>
      )}

      {/* 本周高亮 */}
      {highlights.length > 0 && (
        <section aria-label="本周高亮">
          <SectionLabel>本周高亮</SectionLabel>
          <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
            {highlights.map((h) => (
              <li key={h.id}>
                <button
                  type="button"
                  onClick={() => navigate('library', { cardId: h.id, section: 'cards' })}
                  className="block w-full py-3.5 text-left"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="v2-serif-title min-w-0 flex-1 truncate text-[15px] text-v2-ink hover:text-v2-accent">
                      {h.title}
                    </span>
                    <span className="v2-num shrink-0 text-[12px] text-v2-ink-3">{h.log_date}</span>
                  </div>
                  <p className="v2-serif mt-1 line-clamp-2 text-[14px] text-v2-ink-2">{h.loot_summary}</p>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 周复盘提示词 */}
      {weekly_review_prompt && (
        <section aria-label="复盘提示词">
          <SectionLabel>复盘提示词</SectionLabel>
          <div className="v2-serif mt-2 whitespace-pre-wrap rounded-[14px] bg-v2-well p-4 text-[14px] text-v2-ink-2">
            {weekly_review_prompt}
          </div>
        </section>
      )}
    </div>
  );
}
