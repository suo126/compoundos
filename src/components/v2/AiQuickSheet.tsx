'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Copy, RotateCcw, Send, Sparkles } from 'lucide-react';
import type { BookItem, CodingMilestone, VocabCard } from '@/types/compound';
import type { CodingDebugResult, ReadingPromptsResult } from '@/lib/ai-assist';
import {
  aiAssist,
  fetchAiStatus,
  fetchBooks,
  fetchCodingRoadmap,
  fetchVocabDecks,
  interrogate,
  type AiStatusResponse,
} from '@/lib/v2/client';
import { formatAiUsageError } from '@/lib/v2/extended';
import type { OutputSource } from '@/lib/v2/output';
import { buildQuickAskPrompt, type QuickAskMode } from '@/lib/v2/v23';
import { useV2 } from './context';
import { Button, SectionLabel, Sheet, cx } from './ui';

const REQUEST_TIMEOUT_MS = 45_000;

const MODES: ReadonlyArray<{ id: QuickAskMode; label: string; source: OutputSource }> = [
  { id: 'quick', label: '快问', source: 'gemini' },
  { id: 'reading', label: '阅读伴读', source: 'book' },
  { id: 'coding', label: '编程排错', source: 'coding' },
  { id: 'english', label: '英语造句', source: 'english' },
];

interface ModeState {
  input: string;
  reply: string;
  readingPrompts: ReadingPromptsResult['prompts'] | null;
  codingDebug: CodingDebugResult | null;
  modelUsed: string | null;
  fallbackFrom: string | null;
  error: string | null;
}

function emptyModeState(): ModeState {
  return {
    input: '',
    reply: '',
    readingPrompts: null,
    codingDebug: null,
    modelUsed: null,
    fallbackFrom: null,
    error: null,
  };
}

export function AiQuickSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return <AiQuickSheetInner onClose={onClose} />;
}

function AiQuickSheetInner({ onClose }: { onClose: () => void }) {
  const { dashboard, navigate, setOutputPreset, toast, setAiBusy } = useV2();

  const [mode, setMode] = useState<QuickAskMode>('quick');
  const [deep, setDeep] = useState(false);
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [busyMode, setBusyMode] = useState<string | null>(null);
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null);

  const [byMode, setByMode] = useState<Record<QuickAskMode, ModeState>>({
    quick: emptyModeState(),
    reading: emptyModeState(),
    coding: emptyModeState(),
    english: emptyModeState(),
  });

  // 懒加载上下文（每个模式只拉一次）
  const [booksLoaded, setBooksLoaded] = useState(false);
  const [activeBook, setActiveBook] = useState<BookItem | null>(null);
  const [roadmapLoaded, setRoadmapLoaded] = useState(false);
  const [activeNode, setActiveNode] = useState<CodingMilestone | null>(null);
  const [vocabLoaded, setVocabLoaded] = useState(false);
  const [contextWords, setContextWords] = useState<VocabCard[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const lastActionRef = useRef<(() => void) | null>(null);

  // 拉取站内 AI 网关状态
  useEffect(() => {
    let cancelled = false;
    void fetchAiStatus()
      .then((res) => {
        if (!cancelled && res.ok) setStatus(res.data);
      })
      .catch(() => {
        // 状态加载失败静默，不阻塞使用
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 按模式懒加载上下文
  useEffect(() => {
    let cancelled = false;
    if (mode === 'reading' && !booksLoaded) {
      void fetchBooks()
        .then((res) => {
          if (cancelled) return;
          if (res.ok) {
            const reading = res.data.books.filter((b) => b.status === 'reading');
            reading.sort((a, b) => {
              const pa = a.current_page / Math.max(1, a.total_pages);
              const pb = b.current_page / Math.max(1, b.total_pages);
              return pb - pa;
            });
            setActiveBook(reading[0] ?? null);
          }
          setBooksLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setBooksLoaded(true);
        });
    } else if (mode === 'coding' && !roadmapLoaded) {
      void fetchCodingRoadmap()
        .then((res) => {
          if (cancelled) return;
          if (res.ok) {
            const sorted = [...res.data.milestones].sort((a, b) => a.sort_order - b.sort_order);
            const found =
              sorted.find((m) => m.status === 'in_progress') ??
              sorted.find((m) => m.status === 'todo') ??
              null;
            setActiveNode(found);
          }
          setRoadmapLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setRoadmapLoaded(true);
        });
    } else if (mode === 'english' && !vocabLoaded) {
      void fetchVocabDecks({ limit: 200 })
        .then((res) => {
          if (cancelled) return;
          if (res.ok) {
            const today = res.data.today;
            const due = res.data.cards.filter(
              (c) => !c.next_review_date || c.next_review_date <= today,
            );
            const picked = due.length > 0 ? due.slice(0, 8) : res.data.cards.slice(0, 8);
            setContextWords(picked);
          }
          setVocabLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setVocabLoaded(true);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [mode, booksLoaded, roadmapLoaded, vocabLoaded]);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      setAiBusy(false);
    };
  }, [setAiBusy]);

  const current = byMode[mode];
  const gatewayUnconfigured = status !== null && !status.configured;

  const updateMode = (target: QuickAskMode, patch: Partial<ModeState>) => {
    setByMode((prev) => ({
      ...prev,
      [target]: { ...prev[target], ...patch },
    }));
  };

  const currentSystemPrompt = useMemo(() => {
    if (mode === 'reading') {
      return buildQuickAskPrompt('reading', {
        bookTitle: activeBook?.title,
        page: activeBook?.current_page,
        totalPages: activeBook?.total_pages,
      });
    }
    if (mode === 'coding') {
      return buildQuickAskPrompt('coding', {
        nodePhase: activeNode?.phase,
        nodeTitle: activeNode?.title,
      });
    }
    if (mode === 'english') {
      return buildQuickAskPrompt('english', {
        words: contextWords,
        siteUrl: dashboard?.english_site_url,
      });
    }
    return buildQuickAskPrompt('quick');
  }, [mode, activeBook, activeNode, contextWords, dashboard?.english_site_url]);

  function beginRequest(tag: string) {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    setBusyMode(tag);
    setAiBusy(true);
    return {
      signal: controller.signal,
      done: () => {
        window.clearTimeout(timeoutId);
        if (abortRef.current === controller) abortRef.current = null;
        setBusyMode(null);
        setAiBusy(false);
      },
    };
  }

  async function runChat(
    target: QuickAskMode,
    pillar: 'thinking' | 'reading' | 'coding' | 'english',
    userContent: string,
    reqMode: 'fast' | 'reasoning',
  ) {
    if (busyMode || gatewayUnconfigured) return;
    const clean = userContent.trim();
    if (!clean) return;

    lastActionRef.current = () => void runChat(target, pillar, clean, reqMode);
    updateMode(target, { error: null });
    const req = beginRequest(`${target}:chat`);

    const res = await interrogate(
      {
        pillar,
        action: 'chat',
        mode: reqMode,
        messages: [{ role: 'user', content: clean }],
        system_prompt_override: currentSystemPrompt,
      },
      req.signal,
    );
    req.done();

    if (!res.ok) {
      updateMode(target, {
        error: res.code === 'TIMEOUT' ? 'AI 响应超时，请点重试' : res.error,
      });
      return;
    }

    updateMode(target, {
      reply: res.data.reply,
      codingDebug: target === 'coding' ? null : byMode[target].codingDebug,
      modelUsed: res.data.model_used,
      fallbackFrom: res.data.fallback_from,
      error: null,
    });
  }

  async function runReadingPrompts() {
    if (!activeBook || busyMode || gatewayUnconfigured) return;
    lastActionRef.current = () => void runReadingPrompts();
    updateMode('reading', { error: null });
    const req = beginRequest('reading:prompts');

    const res = await aiAssist(
      {
        task: 'reading_prompts',
        book_title: activeBook.title,
        progress: {
          mode: 'page',
          from_page: Math.max(1, activeBook.current_page || 1),
        },
        ...(byMode.reading.input.trim() ? { note: byMode.reading.input.trim().slice(0, 800) } : {}),
      },
      req.signal,
    );
    req.done();

    if (!res.ok) {
      updateMode('reading', {
        error: res.code === 'TIMEOUT' ? '生成伴读问题超时，请点重试' : res.error,
      });
      return;
    }
    if (res.data.task === 'reading_prompts') {
      updateMode('reading', {
        readingPrompts: res.data.result.prompts,
        modelUsed: res.data.model_used,
        fallbackFrom: res.data.fallback_from,
        error: null,
      });
    }
  }

  async function runCodingDebug() {
    const errorLog = byMode.coding.input.trim();
    if (!errorLog || busyMode || gatewayUnconfigured) return;
    lastActionRef.current = () => void runCodingDebug();
    updateMode('coding', { error: null });
    const req = beginRequest('coding:debug');

    const ctxText = activeNode ? `${activeNode.phase} · ${activeNode.title}` : undefined;
    const res = await aiAssist(
      {
        task: 'coding_debug',
        error_log: errorLog,
        ...(ctxText ? { context: ctxText } : {}),
      },
      req.signal,
    );
    req.done();

    if (!res.ok) {
      updateMode('coding', {
        error: res.code === 'TIMEOUT' ? '诊断报错超时，请点重试' : res.error,
      });
      return;
    }
    if (res.data.task === 'coding_debug') {
      updateMode('coding', {
        codingDebug: res.data.result,
        reply: '',
        modelUsed: res.data.model_used,
        fallbackFrom: res.data.fallback_from,
        error: null,
      });
    }
  }

  async function copyExternalPrompt() {
    const combined = current.input.trim()
      ? `${currentSystemPrompt}\n\n---\n\n${current.input.trim()}`
      : currentSystemPrompt;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(combined);
        toast('已复制提示词，可粘贴到外部 AI', 'success');
        return;
      }
    } catch {
      // 降级展示文本框
    }
    setFallbackPrompt(combined);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  const formattedReply = useMemo(() => {
    if (mode === 'coding' && current.codingDebug) {
      const checks = current.codingDebug.checks.map((c, i) => `${i + 1}. ${c}`).join('\n');
      return `根因判断：${current.codingDebug.root_cause}\n\n排查清单：\n${checks}`;
    }
    if (current.reply) return current.reply;
    if (mode === 'reading' && current.readingPrompts && current.readingPrompts.length > 0) {
      return current.readingPrompts.map((p, i) => `${i + 1}. ${p.question}`).join('\n');
    }
    return '';
  }, [mode, current]);

  async function copyReply() {
    if (!formattedReply) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(formattedReply);
        toast('已复制 AI 回复', 'success');
        return;
      }
    } catch {
      // ignore
    }
    setFallbackPrompt(formattedReply);
    toast('已展开文本供全选复制');
  }

  function saveAsDraft() {
    if (!formattedReply) return;
    const meta = MODES.find((m) => m.id === mode) ?? MODES[0]!;
    const userPart = current.input.trim();
    const text = userPart
      ? `${userPart}\n\n— AI 速问 · ${meta.label} —\n${formattedReply}`
      : `— AI 速问 · ${meta.label} —\n${formattedReply}`;

    let refVal: string = meta.label;
    if (mode === 'reading' && activeBook) refVal = activeBook.title;
    else if (mode === 'coding' && activeNode) refVal = activeNode.title;

    setOutputPreset({
      text: text.slice(0, 4000),
      source: meta.source,
      ref: refVal,
    });
    onClose();
    navigate('output');
    toast('已带到输出页，改一改再保存', 'success');
  }

  const hasResult = Boolean(formattedReply);

  return (
    <Sheet open onClose={onClose} title="AI 速问" wide>
      <div className="space-y-4 pt-1">
        {/* 四模式切换 */}
        <div
          role="tablist"
          aria-label="AI 速问模式"
          className="flex flex-wrap gap-2"
        >
          {MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(m.id)}
                className={cx(
                  'v2-tactile-btn inline-flex h-11 shrink-0 items-center rounded-full border px-3.5 text-[14px] font-medium',
                  active
                    ? 'border-transparent bg-v2-ink text-v2-bg'
                    : 'border-v2-line bg-v2-surface text-v2-ink-2 hover:border-v2-line-strong hover:text-v2-ink',
                )}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* 顶部网关状态行 */}
        {status && status.configured && (
          <p className="v2-num text-[12px] text-v2-ink-3">
            站内 AI 网关 · 快 {status.model_fast} · 深 {status.model_reasoning}
            {status.usage ? (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                剩余 {status.usage.remaining ?? '–'}/{status.usage.daily_limit ?? '–'} pts · 今日{' '}
                {status.usage.today_requests ?? 0} 次
              </>
            ) : status.usage_error ? (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                {formatAiUsageError(status.usage_error)}
              </>
            ) : null}
          </p>
        )}

        {/* 网关未配置提示 */}
        {gatewayUnconfigured && (
          <div role="status" className="space-y-2.5 rounded-[12px] bg-v2-warn-soft p-3.5 text-[13px] text-v2-warn">
            <p>站内 AI 网关暂未配置，仍可复制提示词去外部 AI</p>
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void copyExternalPrompt()}
            >
              复制提示词
            </Button>
          </div>
        )}

        {/* 模式 1：快问 */}
        {mode === 'quick' && (
          <div className="space-y-3">
            <textarea
              value={current.input}
              onChange={(e) => updateMode('quick', { input: e.target.value })}
              rows={4}
              maxLength={1500}
              aria-label="快问内容"
              placeholder="想到什么就问什么，比如：复利效应和飞轮效应有什么区别？"
              className="v2-serif block w-full resize-none rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={deep}
                  onClick={() => setDeep((v) => !v)}
                  className={cx(
                    'inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors',
                    deep
                      ? 'border-v2-accent bg-v2-accent-soft text-v2-accent-ink'
                      : 'border-v2-line bg-v2-surface text-v2-ink-2 hover:bg-v2-well',
                  )}
                >
                  <span>{deep ? '深度' : '快模式'}</span>
                </button>
                {deep && <span className="text-[12px] text-v2-ink-3">慢一些，想更深</span>}
              </div>
              <Button
                size="md"
                loading={busyMode === 'quick:chat'}
                disabled={!current.input.trim() || Boolean(busyMode) || gatewayUnconfigured}
                icon={<Send className="h-4 w-4" />}
                onClick={() => void runChat('quick', 'thinking', current.input, deep ? 'reasoning' : 'fast')}
              >
                问 AI
              </Button>
            </div>
          </div>
        )}

        {/* 模式 2：阅读伴读 */}
        {mode === 'reading' && (
          <div className="space-y-3">
            <p className="v2-num text-[13px] text-v2-ink-2">
              {activeBook
                ? `在读：《${activeBook.title}》 · 第 ${activeBook.current_page} / ${activeBook.total_pages} 页`
                : '书架还没有在读的书'}
            </p>
            <textarea
              value={current.input}
              onChange={(e) => updateMode('reading', { input: e.target.value })}
              rows={3}
              maxLength={1500}
              aria-label="阅读伴读提问"
              placeholder="问这本书：这一章想说什么？/ 帮我联系到我记过的卡片…"
              className="v2-serif block w-full resize-none rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="md"
                loading={busyMode === 'reading:chat'}
                disabled={Boolean(busyMode) || gatewayUnconfigured}
                icon={<Send className="h-4 w-4" />}
                onClick={() =>
                  void runChat(
                    'reading',
                    'reading',
                    current.input.trim() || '帮我讲讲这本书这一页的核心机制与一个反问',
                    'fast',
                  )
                }
              >
                问 AI
              </Button>
              <Button
                size="md"
                variant="secondary"
                loading={busyMode === 'reading:prompts'}
                disabled={!activeBook || Boolean(busyMode) || gatewayUnconfigured}
                icon={<Sparkles className="h-4 w-4" />}
                onClick={() => void runReadingPrompts()}
              >
                生成 3 个伴读问题
              </Button>
            </div>
            {current.readingPrompts && current.readingPrompts.length > 0 && (
              <div className="space-y-1.5 border-t border-v2-line pt-3">
                <SectionLabel>点一条填入提问</SectionLabel>
                <ul className="divide-y divide-v2-line">
                  {current.readingPrompts.map((p, idx) => (
                    <li key={idx}>
                      <button
                        type="button"
                        onClick={() => updateMode('reading', { input: p.question })}
                        className="v2-serif block min-h-[44px] w-full py-2.5 text-left text-[14px] text-v2-ink hover:text-v2-accent"
                      >
                        {idx + 1}. {p.question}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* 模式 3：编程排错 */}
        {mode === 'coding' && (
          <div className="space-y-3">
            <p className="text-[13px] text-v2-ink-2">
              {activeNode
                ? `当前节点：${activeNode.phase} · ${activeNode.title}`
                : '路线图还没有进行中的节点'}
            </p>
            <textarea
              value={current.input}
              onChange={(e) => updateMode('coding', { input: e.target.value })}
              rows={4}
              maxLength={4000}
              aria-label="编程报错或卡点"
              placeholder="贴上报错日志 / 卡住的现象…"
              className="v2-serif block w-full resize-none rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="md"
                loading={busyMode === 'coding:debug'}
                disabled={!current.input.trim() || Boolean(busyMode) || gatewayUnconfigured}
                onClick={() => void runCodingDebug()}
              >
                诊断报错
              </Button>
              <Button
                size="md"
                variant="secondary"
                loading={busyMode === 'coding:chat'}
                disabled={!current.input.trim() || Boolean(busyMode) || gatewayUnconfigured}
                onClick={() => void runChat('coding', 'coding', current.input, 'fast')}
              >
                当问题问 AI
              </Button>
            </div>
          </div>
        )}

        {/* 模式 4：英语造句 */}
        {mode === 'english' && (
          <div className="space-y-3">
            <p className="text-[13px] text-v2-ink-2">
              {contextWords.length > 0
                ? `词卡上下文：${contextWords.map((w) => w.word).join(', ')}（${contextWords.length} 词）`
                : '词卡上下文：暂无词卡，直接写英文句子即可批改'}
            </p>
            <textarea
              value={current.input}
              onChange={(e) => updateMode('english', { input: e.target.value })}
              rows={4}
              maxLength={1500}
              aria-label="英语造句内容"
              placeholder="Write your sentence: 用今天的词写一句…"
              className="v2-serif block w-full resize-none rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            <div className="flex justify-end">
              <Button
                size="md"
                loading={busyMode === 'english:chat'}
                disabled={!current.input.trim() || Boolean(busyMode) || gatewayUnconfigured}
                onClick={() => void runChat('english', 'english', current.input, 'fast')}
              >
                批改
              </Button>
            </div>
          </div>
        )}

        {/* 错误提示与重试 */}
        {current.error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-v2-warn-soft px-3.5 py-2.5 text-[13px] text-v2-warn"
          >
            <span className="flex items-center gap-2">
              <AlertCircle aria-hidden className="h-4 w-4 shrink-0" />
              <span>{current.error}</span>
            </span>
            <Button
              size="md"
              variant="secondary"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={Boolean(busyMode)}
              onClick={() => lastActionRef.current?.()}
            >
              重试
            </Button>
          </div>
        )}

        {/* 纸质回复区块 */}
        {(current.reply || (mode === 'coding' && current.codingDebug)) && (
          <div className="v2-rise space-y-3 rounded-[12px] bg-v2-well p-4">
            {mode === 'coding' && current.codingDebug ? (
              <div className="max-h-[280px] space-y-3 overflow-y-auto">
                <div>
                  <SectionLabel>根因判断</SectionLabel>
                  <p className="v2-serif mt-1 text-[14px] text-v2-ink">
                    {current.codingDebug.root_cause}
                  </p>
                </div>
                <div className="border-t border-v2-line pt-3">
                  <SectionLabel>排查清单</SectionLabel>
                  <ul className="mt-1.5 space-y-1.5">
                    {current.codingDebug.checks.map((c, idx) => (
                      <li key={idx} className="v2-serif flex gap-2 text-[14px] text-v2-ink-2">
                        <span aria-hidden className="text-v2-accent">›</span>
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="v2-serif max-h-[280px] overflow-y-auto whitespace-pre-wrap text-[14px] text-v2-ink">
                {current.reply}
              </div>
            )}

            {(current.modelUsed || current.fallbackFrom) && (
              <p className="v2-num text-[11px] text-v2-ink-3">
                模型：{current.modelUsed ?? '默认'}
                {current.fallbackFrom ? `（从 ${current.fallbackFrom} 回退）` : ''}
              </p>
            )}
          </div>
        )}

        {/* 底部操作：存为草稿 + 复制回复 */}
        {hasResult && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-v2-line pt-3">
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void copyReply()}
            >
              复制回复
            </Button>
            <Button
              size="md"
              icon={<ArrowRight className="h-4 w-4" />}
              onClick={saveAsDraft}
            >
              存为草稿
            </Button>
          </div>
        )}

        {/* 剪贴板降级展示区 */}
        {fallbackPrompt && (
          <div className="space-y-2 border-t border-v2-line pt-3">
            <textarea
              readOnly
              value={fallbackPrompt}
              rows={4}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="待复制文本"
              className="block w-full rounded-[10px] border border-v2-line-strong bg-v2-surface p-2.5 text-v2-ink outline-none"
            />
            <Button size="md" variant="ghost" onClick={() => setFallbackPrompt(null)}>
              收起
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
