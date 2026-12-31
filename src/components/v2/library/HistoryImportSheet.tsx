'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Upload } from 'lucide-react';
import {
  parseHistoricalCodingText,
  type HistoricalImportChannelKey,
  type HistoricalImportChannelSummary,
  type HistoricalImportItemResult,
  type NormalizedHistoricalCodingItem,
} from '@/lib/coding-utils';
import { HISTORICAL_CODING_EXTRACT_PROMPT } from '@/lib/prompts';
import { importCodingHistory } from '@/lib/v2/client';
import { chunkImportItems } from '@/lib/v2/v22';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from '../context';
import { Button, SectionLabel, Sheet, Tag, cx } from '../ui';

interface AggregatedReceipt {
  importedCount: number;
  failedCount: number;
  roadmapSyncedCount: number;
  channelSummary: HistoricalImportChannelSummary;
  results: HistoricalImportItemResult[];
}

const CHANNEL_LABELS: ReadonlyArray<{ key: HistoricalImportChannelKey; label: string }> = [
  { key: 'supabase', label: '数据库' },
  { key: 'notion', label: 'Notion' },
  { key: 'sheets', label: 'Sheets' },
  { key: 'docs', label: 'Docs' },
  { key: 'roadmap', label: '路线图' },
];

function emptySummary(): HistoricalImportChannelSummary {
  return {
    supabase: { ok: 0, skipped: 0, error: 0 },
    notion: { ok: 0, skipped: 0, error: 0 },
    sheets: { ok: 0, skipped: 0, error: 0 },
    docs: { ok: 0, skipped: 0, error: 0 },
    roadmap: { ok: 0, skipped: 0, error: 0 },
  };
}

function localTodayStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function HistoryImportSheet({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  if (!open) return null;
  return <HistoryImportSheetInner onClose={onClose} onImported={onImported} />;
}

function HistoryImportSheetInner({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: () => void;
}) {
  const { data, toast } = useV2();
  const [rawText, setRawText] = useState('');
  const [debouncedText, setDebouncedText] = useState('');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [syncToRoadmap, setSyncToRoadmap] = useState(false);
  const [roadmapPhase, setRoadmapPhase] = useState('');
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<AggregatedReceipt | null>(null);
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null);
  const importLock = useSubmitLock();

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedText(rawText), 400);
    return () => window.clearTimeout(t);
  }, [rawText]);

  const parsed = useMemo(() => {
    if (!debouncedText.trim()) return null;
    return parseHistoricalCodingText(debouncedText);
  }, [debouncedText]);

  const validItems: NormalizedHistoricalCodingItem[] = useMemo(
    () => (parsed && parsed.ok ? parsed.items : []),
    [parsed],
  );

  const invalidItems = useMemo(
    () => (parsed && parsed.ok ? parsed.invalidItems : []),
    [parsed],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSelectedIndices(validItems.map((_, idx) => idx));
    }, 0);
    return () => window.clearTimeout(t);
  }, [validItems]);

  async function copyExtractPrompt() {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(HISTORICAL_CODING_EXTRACT_PROMPT);
        toast('已复制历史编程提取提示词', 'success');
        return;
      }
    } catch {
      // 降级展开文本框
    }
    setFallbackPrompt(HISTORICAL_CODING_EXTRACT_PROMPT);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  function parseNow() {
    setDebouncedText(rawText);
  }

  function toggleIndex(idx: number) {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx].sort((a, b) => a - b),
    );
  }

  function toggleAll() {
    if (selectedIndices.length === validItems.length) {
      setSelectedIndices([]);
    } else {
      setSelectedIndices(validItems.map((_, idx) => idx));
    }
  }

  async function handleImport() {
    if (importing || selectedIndices.length === 0 || !importLock.tryLock()) return;
    const chosen = selectedIndices
      .map((idx) => validItems[idx])
      .filter((x): x is NormalizedHistoricalCodingItem => Boolean(x));
    if (chosen.length === 0) {
      importLock.release();
      return;
    }

    const chunks = chunkImportItems(chosen, 10);
    const logDate = data?.today || localTodayStr();

    setImporting(true);
    try {
      const agg: AggregatedReceipt = {
        importedCount: 0,
        failedCount: 0,
        roadmapSyncedCount: 0,
        channelSummary: emptySummary(),
        results: [],
      };

      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i]!;
        if (chunks.length > 1) {
          setProgressText(`正在导入第 ${i + 1}/${chunks.length} 批…`);
        }
        const res = await importCodingHistory({
          items: chunk,
          log_date: logDate,
          ...(syncToRoadmap ? { sync_to_roadmap: true } : {}),
          ...(syncToRoadmap && roadmapPhase.trim() ? { roadmap_phase: roadmapPhase.trim() } : {}),
        });

        if (!res.ok) {
          agg.failedCount += chunk.length;
          agg.channelSummary.supabase.error += chunk.length;
          for (const item of chunk) {
            agg.results.push({
              lesson_title: item.lesson_title,
              ok: false,
              error: res.error,
              channels: {
                supabase: { status: 'error', error: res.error, ref: null },
                notion: { status: 'skipped', error: null, ref: null },
                sheets: { status: 'skipped', error: null, ref: null },
                docs: { status: 'skipped', error: null, ref: null },
                roadmap: { status: 'skipped', error: null, ref: null },
              },
            });
          }
          continue;
        }

        agg.importedCount += res.data.imported_count ?? res.data.importedCount ?? 0;
        agg.failedCount += res.data.failed_count ?? res.data.failedCount ?? 0;
        agg.roadmapSyncedCount += res.data.roadmap_synced_count ?? 0;
        for (const { key } of CHANNEL_LABELS) {
          const src = res.data.channel_summary?.[key];
          if (src) {
            agg.channelSummary[key].ok += src.ok;
            agg.channelSummary[key].skipped += src.skipped;
            agg.channelSummary[key].error += src.error;
          }
        }
        if (Array.isArray(res.data.results)) {
          agg.results.push(...res.data.results);
        }
      }

      setReceipt(agg);

      if (agg.importedCount > 0) {
        toast(`已导入 ${agg.importedCount} 条历史记录`, 'success');
        onImported();
      } else {
        toast('历史记录导入失败，请查看错误详情', 'error');
      }
    } finally {
      setImporting(false);
      setProgressText(null);
      importLock.release();
    }
  }

  function resetForAnother() {
    setRawText('');
    setDebouncedText('');
    setSelectedIndices([]);
    setReceipt(null);
  }

  const failedResults = receipt?.results.filter((r) => !r.ok) ?? [];

  return (
    <Sheet
      open
      onClose={onClose}
      title="导入历史编程记录"
      wide
      footer={
        receipt ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button size="md" variant="secondary" onClick={resetForAnother}>
              继续导入
            </Button>
            <Button size="md" onClick={onClose}>
              完成
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="v2-num text-[13px] text-v2-ink-3">
              {progressText ?? `已选 ${selectedIndices.length} / ${validItems.length} 条`}
            </span>
            <Button
              size="md"
              icon={<Upload className="h-4 w-4" />}
              loading={importing}
              disabled={selectedIndices.length === 0}
              onClick={() => void handleImport()}
            >
              导入选中 {selectedIndices.length} 条
            </Button>
          </div>
        )
      }
    >
      {receipt ? (
        <div className="space-y-5 pt-1">
          <div className="rounded-[14px] border border-v2-line bg-v2-well p-4">
            <p className="v2-num text-[16px] font-semibold text-v2-ink">
              成功导入 {receipt.importedCount} 条
              {receipt.failedCount > 0 ? ` · 失败 ${receipt.failedCount} 条` : ''}
            </p>
            {receipt.roadmapSyncedCount > 0 && (
              <p className="v2-num mt-1 text-[13px] text-v2-accent-ink">
                已点亮 {receipt.roadmapSyncedCount} 个里程碑
              </p>
            )}
          </div>

          <section aria-label="各通道同步结果" className="space-y-2">
            <SectionLabel>通道同步回执</SectionLabel>
            <ul className="divide-y divide-v2-line border-y border-v2-line text-[13px]">
              {CHANNEL_LABELS.map(({ key, label }) => {
                const c = receipt.channelSummary[key];
                return (
                  <li key={key} className="flex items-center justify-between py-2.5">
                    <span className="font-medium text-v2-ink">{label}</span>
                    <span className="v2-num text-v2-ink-2">
                      成功 {c.ok} · 跳过 {c.skipped}
                      {c.error > 0 ? (
                        <span className="ml-1.5 font-medium text-v2-danger">失败 {c.error}</span>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          {failedResults.length > 0 && (
            <section aria-label="失败详情" className="space-y-2">
              <SectionLabel>失败条目</SectionLabel>
              <ul className="space-y-1.5 rounded-[12px] bg-v2-warn-soft p-3.5 text-[13px] text-v2-warn">
                {failedResults.map((r, i) => (
                  <li key={`${r.lesson_title}-${i}`}>
                    {r.lesson_title}：{r.error ?? '写入失败'}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <div className="space-y-5 pt-1">
          <div className="space-y-2.5">
            <p className="text-[14px] text-v2-ink-2">
              把历史编程对话交给 AI 提取后，把返回的 JSON 粘贴到下面。
            </p>
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void copyExtractPrompt()}
            >
              复制提取提示词
            </Button>
            {fallbackPrompt && (
              <div className="space-y-2">
                <textarea
                  readOnly
                  value={fallbackPrompt}
                  rows={5}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="历史编程提取提示词"
                  className="block w-full rounded-[12px] border border-v2-line-strong bg-v2-well p-3 text-v2-ink outline-none"
                />
                <Button size="md" variant="ghost" onClick={() => setFallbackPrompt(null)}>
                  收起
                </Button>
              </div>
            )}
          </div>

          <section aria-label="粘贴历史 JSON" className="space-y-2.5 border-t border-v2-line pt-4">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>粘贴 JSON 数组</SectionLabel>
              <Button size="md" variant="ghost" onClick={parseNow} disabled={!rawText.trim()}>
                解析预览
              </Button>
            </div>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={6}
              aria-label="历史编程 JSON 输入"
              placeholder={'```json\n[\n  { "lesson_title": "...", "loot_summary": "...", "takeaways": ["..."] }\n]\n```'}
              className="block w-full resize-y rounded-[12px] border border-v2-line-strong bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            {parsed && !parsed.ok && (
              <p role="alert" className="rounded-[12px] bg-v2-warn-soft px-3.5 py-2.5 text-[13px] text-v2-warn">
                {parsed.error}
              </p>
            )}
          </section>

          {invalidItems.length > 0 && (
            <div role="alert" className="space-y-1 rounded-[12px] bg-v2-warn-soft p-3.5 text-[13px] text-v2-warn">
              <p className="font-semibold">以下条目格式有误，已跳过：</p>
              <ul className="space-y-0.5">
                {invalidItems.map((inv) => (
                  <li key={inv.index}>
                    第 {inv.index + 1} 条：{inv.error}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {validItems.length > 0 && (
            <section aria-label="解析预览列表" className="space-y-2.5 border-t border-v2-line pt-4">
              <SectionLabel
                action={
                  <Button size="md" variant="ghost" onClick={toggleAll} className="px-3">
                    {selectedIndices.length === validItems.length ? '全不选' : '全选'}
                  </Button>
                }
              >
                解析预览（<span className="v2-num">{validItems.length}</span> 条）
              </SectionLabel>
              <ul className="divide-y divide-v2-line border-y border-v2-line">
                {validItems.map((item, idx) => {
                  const checked = selectedIndices.includes(idx);
                  return (
                    <li key={`${item.lesson_title}-${idx}`} className="flex items-start gap-3 py-3">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={`选择 ${item.lesson_title}`}
                        onClick={() => toggleIndex(idx)}
                        className="flex h-11 w-11 -ml-2 -mt-2 shrink-0 items-center justify-center rounded-full hover:bg-v2-well"
                      >
                        <span
                          className={cx(
                            'flex h-5 w-5 items-center justify-center rounded-[6px] border transition-colors',
                            checked
                              ? 'border-v2-accent bg-v2-accent text-v2-on-accent'
                              : 'border-v2-line-strong bg-v2-surface',
                          )}
                        >
                          {checked && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                        </span>
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="v2-serif-title text-[15px] text-v2-ink">{item.lesson_title}</p>
                        <p className="v2-serif mt-0.5 text-[13px] text-v2-ink-2">{item.loot_summary}</p>
                        {item.takeaways[0] && item.takeaways[0] !== item.loot_summary && (
                          <p className="mt-1 truncate text-[12px] text-v2-ink-3">
                            要点：{item.takeaways[0]}
                          </p>
                        )}
                        {item.tags.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {item.tags.slice(0, 3).map((t) => (
                              <Tag key={t}>{t}</Tag>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* 路线图同步选项 */}
              <div className="space-y-3 pt-2">
                <div className="flex min-h-[44px] items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-v2-ink">同时点亮路线图里程碑</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={syncToRoadmap}
                    aria-label="同时点亮路线图里程碑"
                    onClick={() => setSyncToRoadmap((v) => !v)}
                    className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full"
                  >
                    <span
                      className={cx(
                        'relative block h-6 w-10 rounded-full transition-colors',
                        syncToRoadmap ? 'bg-v2-accent' : 'bg-v2-line-strong',
                      )}
                    >
                      <span
                        className={cx(
                          'absolute top-0.5 h-5 w-5 rounded-full bg-v2-surface shadow transition-[left] duration-200',
                          syncToRoadmap ? 'left-[18px]' : 'left-0.5',
                        )}
                      />
                    </span>
                  </button>
                </div>
                {syncToRoadmap && (
                  <input
                    value={roadmapPhase}
                    onChange={(e) => setRoadmapPhase(e.target.value)}
                    maxLength={80}
                    placeholder="如：第二阶段 · React 工程化（可选）"
                    aria-label="路线图所属阶段"
                    className="h-11 w-full rounded-[12px] border border-v2-line-strong bg-v2-well px-3.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
                  />
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
