'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { isQuickReadingLogCard, type MentalModelCard } from '@/lib/reading-domain';
import { fetchReadingOverview } from '@/lib/v2/client';
import { filterMentalModels, getTopModelTags } from '@/lib/v2/v22';
import { V24_ASSETS } from '@/lib/v2/v24';
import { AssetIcon } from '../V2Media';
import { Button, Chip, SectionLabel, Tag, cx } from '../ui';

export function MentalModelsSection() {
  const [models, setModels] = useState<MentalModelCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [pillar, setPillar] = useState<'all' | 'reading' | 'thinking'>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showQuickLogs, setShowQuickLogs] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchReadingOverview();
    if (res.ok) {
      setModels(res.data.models ?? []);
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

  const { realModels, quickLogs } = useMemo(() => {
    const real: MentalModelCard[] = [];
    const quick: MentalModelCard[] = [];
    for (const m of models) {
      if (isQuickReadingLogCard(m)) quick.push(m);
      else real.push(m);
    }
    return { realModels: real, quickLogs: quick };
  }, [models]);

  const topTags = useMemo(() => getTopModelTags(realModels, 8), [realModels]);

  const filtered = useMemo(
    () => filterMentalModels(realModels, { query, pillar, tag }),
    [realModels, query, pillar, tag],
  );

  if (loading && models.length === 0) {
    return (
      <div aria-hidden className="space-y-3">
        <div className="v2-skeleton h-11 w-full" />
        <div className="v2-skeleton h-20 w-full" />
        <div className="v2-skeleton h-20 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5">
        <AssetIcon src={V24_ASSETS.readPrism} size={26} />
        <h2 className="text-[16px] font-semibold text-v2-ink">思维模型墙</h2>
      </div>

      {/* 搜索框 */}
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-v2-ink-3"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索思维模型标题、精粹、要点或标签"
          aria-label="搜索思维模型"
          className="h-11 w-full rounded-full border border-v2-line bg-v2-surface pl-10 pr-10 text-v2-ink shadow-[var(--v2-shadow-subtle)] outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
        />
        {query && (
          <button
            type="button"
            aria-label="清空搜索"
            onClick={() => setQuery('')}
            className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-v2-ink-3 hover:bg-v2-well"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 支柱筛选与计数 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="v2-scroll-x flex min-w-0 max-w-full gap-2 pr-4 sm:pr-0">
          <Chip selected={pillar === 'all'} onClick={() => setPillar('all')}>
            全部
          </Chip>
          <Chip selected={pillar === 'reading'} onClick={() => setPillar('reading')}>
            阅读
          </Chip>
          <Chip selected={pillar === 'thinking'} onClick={() => setPillar('thinking')}>
            思考
          </Chip>
          <span aria-hidden="true" className="w-2 shrink-0 sm:hidden" />
        </div>
        <span className="v2-num text-[13px] text-v2-ink-3">共 {filtered.length} 个模型</span>
      </div>

      {/* 高频标签 */}
      {topTags.length > 0 && (
        <div className="v2-scroll-x -mx-4 flex gap-1.5 px-4 pr-6 sm:mx-0 sm:flex-wrap sm:px-0">
          {topTags.map((t) => (
            <button
              key={t.tag}
              type="button"
              aria-pressed={tag === t.tag}
              onClick={() => setTag(tag === t.tag ? null : t.tag)}
              className={cx(
                'h-11 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors',
                tag === t.tag
                  ? 'bg-v2-accent text-v2-on-accent'
                  : 'text-v2-ink-2 hover:bg-v2-well',
              )}
            >
              #{t.tag}
            </button>
          ))}
          <span aria-hidden="true" className="w-3 shrink-0 sm:hidden" />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn"
        >
          <span>模型墙加载失败：{error}</span>
          <button type="button" onClick={() => void load()} className="font-semibold underline underline-offset-4">
            重试
          </button>
        </div>
      )}

      {realModels.length === 0 && !error ? (
        <div className="pt-8">
          <h2 className="text-[18px] font-semibold text-v2-ink">模型墙还是空的</h2>
          <p className="mt-2 text-[15px] text-v2-ink-2">
            阅读拆解或思考复盘沉淀下来后，会按思维模型整理在这里。
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <p className="pt-6 text-[15px] text-v2-ink-2">没有符合条件的思维模型。</p>
      ) : (
        <ul className="divide-y divide-v2-line border-t border-v2-line">
          {filtered.map((m) => {
            const open = Boolean(expandedIds[m.id]);
            return (
              <li key={m.id} className="py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="v2-serif-title text-[16px] text-v2-ink">{m.title}</h3>
                      <Tag tone={m.pillar === 'reading' ? 'accent' : 'neutral'}>
                        {m.pillar === 'reading' ? '阅读' : '思考'}
                      </Tag>
                      <span className="v2-num text-[12px] text-v2-ink-3">{m.log_date}</span>
                    </div>
                    <p
                      className={cx(
                        'v2-serif mt-1.5 text-[14px] text-v2-ink-2',
                        !open && 'line-clamp-2',
                      )}
                    >
                      {m.essence}
                    </p>
                  </div>
                  <Button
                    size="md"
                    variant="ghost"
                    aria-expanded={open}
                    icon={open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                    }
                    className="shrink-0 px-3"
                  >
                    {open ? '收起' : '展开'}
                  </Button>
                </div>

                {open && (
                  <div className="v2-rise mt-4 space-y-4 border-t border-v2-line pt-4">
                    {m.takeaways.length > 0 && (
                      <div>
                        <SectionLabel>核心要点</SectionLabel>
                        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[14px] leading-[1.6] text-v2-ink-2">
                          {m.takeaways.map((tk, idx) => (
                            <li key={idx} className="v2-serif">
                              {tk}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {m.counterexample && (
                      <div>
                        <SectionLabel>反例与失效边界</SectionLabel>
                        <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{m.counterexample}</p>
                      </div>
                    )}

                    {m.action_scenario && (
                      <div>
                        <SectionLabel>应用场景</SectionLabel>
                        <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{m.action_scenario}</p>
                      </div>
                    )}

                    {m.review_question && (
                      <div>
                        <SectionLabel>复习题</SectionLabel>
                        <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{m.review_question}</p>
                      </div>
                    )}

                    {m.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {m.tags.map((t) => (
                          <Tag key={t} tone="accent">
                            #{t}
                          </Tag>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {quickLogs.length > 0 && (
        <div className="border-t border-v2-line pt-3">
          <button
            type="button"
            aria-expanded={showQuickLogs}
            onClick={() => setShowQuickLogs((v) => !v)}
            className="inline-flex h-11 items-center gap-1.5 text-[13px] text-v2-ink-3 hover:text-v2-ink-2"
          >
            <span className="v2-num">另有 {quickLogs.length} 条快速阅读日志</span>
            {showQuickLogs ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {showQuickLogs && (
            <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line text-[13px] text-v2-ink-3">
              {quickLogs.map((q) => (
                <li key={q.id} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="min-w-0 truncate text-v2-ink-2">{q.title}</span>
                  <span className="v2-num shrink-0">{q.log_date}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
