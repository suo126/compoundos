'use client';

import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookmarkPlus,
  Bug,
  Check,
  Copy,
  ListChecks,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  ALL_PILLARS,
  type AiQuickDrawerContext,
  type AiQuickDrawerTask,
  type CheckoutPayload,
  type CheckoutSourceType,
  type Pillar,
  type ToastTone,
} from '@/types/compound';
import { loadCheckoutDraft, saveCheckoutDraft } from '@/lib/checkout-drafts';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { PILLAR_META, copyTextToClipboard } from '@/lib/ui-meta';
import { ModalShell } from '@/components/ModalShell';

export type { AiQuickDrawerContext, AiQuickDrawerTask };

export interface AiQuickDrawerProps {
  open: boolean;
  initialTask?: AiQuickDrawerTask;
  initialContext?: AiQuickDrawerContext;
  onClose: () => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

const DRAWER_TABS: ReadonlyArray<{
  id: AiQuickDrawerTask;
  label: string;
}> = [
  { id: 'vault_polish', label: '润色快记' },
  { id: 'reading_prompts', label: '费曼追问' },
  { id: 'coding_breakdown', label: '编程拆解' },
  { id: 'coding_debug', label: '报错速诊' },
] as const;

interface PolishResultState {
  title: string;
  takeaways: string[];
  action_scenario: string;
  review_question: string;
  modelUsed: string | null;
  fallbackFrom: string | null;
}

interface ReadingPromptsResultState {
  prompts: Array<{ question: string }>;
  modelUsed: string | null;
  fallbackFrom: string | null;
}

interface BreakdownResultState {
  steps: Array<{ title: string; verify: string }>;
  modelUsed: string | null;
  fallbackFrom: string | null;
}

interface DebugResultState {
  root_cause: string;
  checks: string[];
  modelUsed: string | null;
  fallbackFrom: string | null;
}

function pillarToSourceType(pillar: Pillar): CheckoutSourceType {
  return pillar === 'thinking' ? 'tweet' : pillar;
}

function ModelMetaHint({
  modelUsed,
  fallbackFrom,
}: {
  modelUsed: string | null;
  fallbackFrom: string | null;
}) {
  if (!modelUsed) return null;
  return (
    <p className="text-[11px] text-ink-muted">
      {fallbackFrom
        ? `主力模型繁忙，本次由 ${modelUsed} 回答`
        : `由 ${modelUsed} 生成`}
    </p>
  );
}

export function AiQuickDrawer({
  open,
  initialTask = 'vault_polish',
  initialContext,
  onClose,
  onOpenCheckout,
  onUnauthorized,
  onToast,
}: AiQuickDrawerProps) {
  const [activeTask, setActiveTask] = useState<AiQuickDrawerTask>(initialTask);

  // 1. vault_polish state
  const [polishPillar, setPolishPillar] = useState<Pillar>(
    initialContext?.pillar ?? 'english',
  );
  const [polishRawText, setPolishRawText] = useState(
    initialContext?.rawText ?? '',
  );
  const [polishTitleHint, setPolishTitleHint] = useState(
    initialContext?.titleHint ?? '',
  );
  const [polishLoading, setPolishLoading] = useState(false);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [polishResult, setPolishResult] = useState<PolishResultState | null>(
    null,
  );
  const polishLock = useSubmitLock();

  // 2. reading_prompts state
  const [bookTitle, setBookTitle] = useState(initialContext?.bookTitle ?? '');
  const [progressMode, setProgressMode] = useState<'page' | 'chapter'>(
    initialContext?.progressMode ?? 'page',
  );
  const [fromPage, setFromPage] = useState(initialContext?.fromPage ?? '');
  const [toPage, setToPage] = useState(initialContext?.toPage ?? '');
  const [chapterLabel, setChapterLabel] = useState(
    initialContext?.chapterLabel ?? '',
  );
  const [readingNote, setReadingNote] = useState(
    initialContext?.readingNote ?? '',
  );
  const [readingLoading, setReadingLoading] = useState(false);
  const [readingError, setReadingError] = useState<string | null>(null);
  const [readingResult, setReadingResult] =
    useState<ReadingPromptsResultState | null>(null);
  const readingLock = useSubmitLock();

  // 3. coding_breakdown state
  const [codingGoal, setCodingGoal] = useState(
    initialContext?.codingGoal ?? '',
  );
  const [codingContext, setCodingContext] = useState(
    initialContext?.codingContext ?? '',
  );
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  const [breakdownResult, setBreakdownResult] =
    useState<BreakdownResultState | null>(null);
  const [copiedBreakdown, setCopiedBreakdown] = useState(false);
  const breakdownLock = useSubmitLock();

  // 4. coding_debug state
  const [errorLog, setErrorLog] = useState(initialContext?.errorLog ?? '');
  const [debugContext, setDebugContext] = useState(
    initialContext?.codingContext ?? '',
  );
  const [debugLoading, setDebugLoading] = useState(false);
  const [debugError, setDebugError] = useState<string | null>(null);
  const [debugResult, setDebugResult] = useState<DebugResultState | null>(null);
  const [copiedDebug, setCopiedDebug] = useState(false);
  const debugLock = useSubmitLock();

  const anyLoading =
    polishLoading || readingLoading || breakdownLoading || debugLoading;

  function resetResultsAndErrors() {
    setPolishError(null);
    setPolishResult(null);
    setReadingError(null);
    setReadingResult(null);
    setBreakdownError(null);
    setBreakdownResult(null);
    setDebugError(null);
    setDebugResult(null);
    setCopiedBreakdown(false);
    setCopiedDebug(false);
  }

  function handleClose() {
    resetResultsAndErrors();
    onClose();
  }

  // ==========================================================================
  // 1. vault_polish
  // ==========================================================================

  async function handleRunPolish() {
    if (!polishLock.tryLock()) return;
    const raw = polishRawText.trim();
    if (!raw) {
      polishLock.release();
      return;
    }

    setPolishLoading(true);
    setPolishError(null);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'vault_polish',
          pillar: polishPillar,
          raw_text: raw.slice(0, 4000),
          ...(polishTitleHint.trim()
            ? { title_hint: polishTitleHint.trim().slice(0, 200) }
            : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: {
              title: string;
              takeaways: string[];
              action_scenario: string;
              review_question: string;
            };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !data.result) {
        setPolishError(
          data && !data.ok && data.error
            ? data.error
            : `AI 润色失败（HTTP ${res.status}），请重试`,
        );
        return;
      }

      setPolishResult({
        title: data.result.title,
        takeaways: data.result.takeaways,
        action_scenario: data.result.action_scenario,
        review_question: data.result.review_question,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setPolishError('网络异常，暂时无法连接 AI 润色服务');
    } finally {
      polishLock.release();
      setPolishLoading(false);
    }
  }

  function handleSendPolishToCheckout() {
    if (!polishResult) return;
    const raw = polishRawText.trim();
    const existing = loadCheckoutDraft(polishPillar);
    const payload: CheckoutPayload = {
      pillar: polishPillar,
      source_type: pillarToSourceType(polishPillar),
      title: polishResult.title,
      loot_summary: raw.slice(0, 120) || polishResult.title,
      takeaways: [...polishResult.takeaways],
      action_scenario: polishResult.action_scenario,
      review_question: polishResult.review_question,
      tags: existing?.draftPayload?.tags ?? [],
      full_notes: raw,
    };

    saveCheckoutDraft(polishPillar, {
      quickSummary: existing?.quickSummary || raw.slice(0, 500),
      quickTitle: existing?.quickTitle || polishResult.title,
      quickNotes: existing?.quickNotes ?? '',
      quickDuration: existing?.quickDuration ?? '',
      quickTagsText: existing?.quickTagsText ?? '',
      rawInput: '',
      geminiDuration: existing?.geminiDuration ?? '',
      draftTagsText: payload.tags.join(' '),
      draftPayload: payload,
      dirtyFields: [],
      updatedAt: new Date().toISOString(),
    });

    handleClose();
    onOpenCheckout(polishPillar, undefined, 'gemini_json');
  }

  // ==========================================================================
  // 2. reading_prompts
  // ==========================================================================

  async function handleRunReadingPrompts() {
    if (!readingLock.tryLock()) return;
    const cleanTitle = bookTitle.trim();
    if (!cleanTitle) {
      setReadingError('请先输入书名');
      readingLock.release();
      return;
    }

    let progressPayload:
      | { mode: 'page'; from_page: number; to_page?: number }
      | { mode: 'chapter'; chapter_label: string };

    if (progressMode === 'page') {
      const fromNum = Number(fromPage.trim());
      const toNum = toPage.trim() ? Number(toPage.trim()) : undefined;
      if (
        !Number.isInteger(fromNum) ||
        fromNum < 1 ||
        fromNum > 5000
      ) {
        setReadingError('请填写有效的起始页码（1–5000 的整数）');
        readingLock.release();
        return;
      }
      if (
        toNum !== undefined &&
        (!Number.isInteger(toNum) || toNum < fromNum || toNum > 5000)
      ) {
        setReadingError('结束页码需大于等于起始页码且不超过 5000');
        readingLock.release();
        return;
      }
      progressPayload = {
        mode: 'page',
        from_page: fromNum,
        ...(toNum !== undefined ? { to_page: toNum } : {}),
      };
    } else {
      const cleanChapter = chapterLabel.trim();
      if (!cleanChapter) {
        setReadingError('请填写当前章节名称');
        readingLock.release();
        return;
      }
      progressPayload = {
        mode: 'chapter',
        chapter_label: cleanChapter.slice(0, 120),
      };
    }

    setReadingLoading(true);
    setReadingError(null);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'reading_prompts',
          book_title: cleanTitle.slice(0, 200),
          progress: progressPayload,
          ...(readingNote.trim()
            ? { note: readingNote.trim().slice(0, 800) }
            : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: { prompts: Array<{ question: string }> };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !Array.isArray(data.result?.prompts)) {
        setReadingError(
          data && !data.ok && data.error
            ? data.error
            : `生成费曼追问失败（HTTP ${res.status}），请重试`,
        );
        return;
      }

      setReadingResult({
        prompts: data.result.prompts,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setReadingError('网络异常，暂时无法连接费曼追问服务');
    } finally {
      readingLock.release();
      setReadingLoading(false);
    }
  }

  function handleSaveReadingPromptDraft(question: string) {
    const existing = loadCheckoutDraft('reading');
    const cleanTitle = bookTitle.trim() || '当前在读书籍';
    const progressTag =
      progressMode === 'page'
        ? toPage.trim() && toPage.trim() !== fromPage.trim()
          ? `第 ${fromPage.trim()}–${toPage.trim()} 页`
          : fromPage.trim()
            ? `第 ${fromPage.trim()} 页`
            : ''
        : chapterLabel.trim();

    const draftSummary = `《${cleanTitle}》${progressTag ? `（${progressTag}）` : ''}：${question}`;

    saveCheckoutDraft('reading', {
      quickSummary: draftSummary.slice(0, 500),
      quickTitle: existing?.quickTitle || `《${cleanTitle}》费曼追问`,
      quickNotes: [existing?.quickNotes, readingNote.trim()]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2000),
      quickDuration: existing?.quickDuration ?? '',
      quickTagsText: existing?.quickTagsText || '阅读 费曼追问',
      rawInput: question,
      geminiDuration: existing?.geminiDuration ?? '',
      draftTagsText: existing?.draftTagsText ?? '阅读 费曼追问',
      draftPayload: existing?.draftPayload ?? null,
      dirtyFields: existing?.dirtyFields ?? [],
      updatedAt: new Date().toISOString(),
    });
    onToast('已存入阅读结账草稿', undefined, 'success');
  }

  // ==========================================================================
  // 3. coding_breakdown
  // ==========================================================================

  async function handleRunBreakdown() {
    if (!breakdownLock.tryLock()) return;
    const goalText = codingGoal.trim();
    if (!goalText) {
      breakdownLock.release();
      return;
    }

    setBreakdownLoading(true);
    setBreakdownError(null);
    setCopiedBreakdown(false);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'coding_breakdown',
          goal: goalText.slice(0, 500),
          ...(codingContext.trim()
            ? { context: codingContext.trim().slice(0, 1500) }
            : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: { steps: Array<{ title: string; verify: string }> };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !Array.isArray(data.result?.steps)) {
        setBreakdownError(
          data && !data.ok && data.error
            ? data.error
            : `目标拆解失败（HTTP ${res.status}），请重试`,
        );
        return;
      }

      setBreakdownResult({
        steps: data.result.steps,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setBreakdownError('网络异常，暂时无法连接编程拆解服务');
    } finally {
      breakdownLock.release();
      setBreakdownLoading(false);
    }
  }

  function formatBreakdownText(): string {
    if (!breakdownResult) return '';
    const header = `目标：${codingGoal.trim()}`;
    const lines = breakdownResult.steps.map(
      (step, idx) => `${idx + 1}. ${step.title}（验收：${step.verify}）`,
    );
    return `${header}\n${lines.join('\n')}`;
  }

  async function handleCopyBreakdown() {
    const ok = await copyTextToClipboard(formatBreakdownText());
    if (ok) {
      setCopiedBreakdown(true);
      onToast('已复制拆解清单', undefined, 'success');
      window.setTimeout(() => setCopiedBreakdown(false), 1800);
    }
  }

  function handleSendBreakdownToDraft() {
    const text = formatBreakdownText().slice(0, 500);
    if (!text) return;
    handleClose();
    onOpenCheckout('coding', text, 'quick_loot');
  }

  // ==========================================================================
  // 4. coding_debug
  // ==========================================================================

  async function handleRunDebug() {
    if (!debugLock.tryLock()) return;
    const logText = errorLog.trim();
    if (!logText) {
      debugLock.release();
      return;
    }

    setDebugLoading(true);
    setDebugError(null);
    setCopiedDebug(false);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'coding_debug',
          error_log: logText.slice(0, 6000),
          ...(debugContext.trim()
            ? { context: debugContext.trim().slice(0, 800) }
            : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: { root_cause: string; checks: string[] };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !data.result) {
        setDebugError(
          data && !data.ok && data.error
            ? data.error
            : `报错速诊失败（HTTP ${res.status}），请重试`,
        );
        return;
      }

      setDebugResult({
        root_cause: data.result.root_cause,
        checks: data.result.checks,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setDebugError('网络异常，暂时无法连接报错速诊服务');
    } finally {
      debugLock.release();
      setDebugLoading(false);
    }
  }

  function formatDebugText(): string {
    if (!debugResult) return '';
    const prefix = debugContext.trim()
      ? `报错排雷 · ${debugContext.trim()}`
      : '报错排雷速诊';
    const checksText = debugResult.checks
      .map((c, idx) => `${idx + 1}. ${c}`)
      .join('；');
    return `${prefix}｜根因方向：${debugResult.root_cause}｜排查动作：${checksText}`;
  }

  async function handleCopyDebug() {
    const ok = await copyTextToClipboard(formatDebugText());
    if (ok) {
      setCopiedDebug(true);
      onToast('已复制排查清单', undefined, 'success');
      window.setTimeout(() => setCopiedDebug(false), 1800);
    }
  }

  function handleSendDebugToDraft() {
    const text = formatDebugText().slice(0, 500);
    if (!text) return;
    handleClose();
    onOpenCheckout('coding', text, 'quick_loot');
  }

  return (
    <ModalShell
      open={open}
      onClose={handleClose}
      closeDisabled={anyLoading}
      ariaLabel="AI 快捷助手"
      backdropClassName="fixed inset-0 z-50 flex items-end justify-center bg-[var(--modal-backdrop)] backdrop-blur-[2px] p-0 sm:items-stretch sm:justify-end sm:p-3"
      panelClassName="surface-elevated flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:max-h-[calc(100dvh-1.5rem)] sm:max-w-md sm:rounded-[24px]"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-teal text-[#FCE1A6] shadow-[0_4px_12px_-4px_rgba(29,62,66,0.35)] dark:border dark:border-amber-accent/35 dark:bg-amber-accent/18 dark:text-amber-ink"
          >
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-ink">
              AI 快捷助手
            </h2>
            <p className="truncate text-[11px] text-ink-muted">
              先预览再确认，绝不静默写入知识库
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={anyLoading}
          onClick={handleClose}
          aria-label="关闭 AI 快捷助手"
          title="关闭"
          className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-ink-2 disabled:opacity-45 sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 4-Tab Segmented Switcher */}
      <div className="shrink-0 px-4 pt-3 sm:px-5">
        <div
          role="tablist"
          aria-label="AI 快捷任务切换"
          className="tactile-well grid grid-cols-4 gap-1 rounded-2xl p-1"
        >
          {DRAWER_TABS.map((t) => {
            const active = activeTask === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={anyLoading}
                onClick={() => setActiveTask(t.id)}
                className={`v13-jelly flex min-h-[38px] min-w-0 items-center justify-center rounded-xl px-1 text-[11.5px] font-bold disabled:opacity-50 sm:h-8 sm:min-h-0 ${
                  active
                    ? 'segmented-pill-active text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {/* ================================================================ */}
        {/* TAB 1: 润色快记 (vault_polish)                                   */}
        {/* ================================================================ */}
        {activeTask === 'vault_polish' && (
          <div className="space-y-3.5">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-ink">
                所属支柱
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {ALL_PILLARS.map((p) => {
                  const meta = PILLAR_META[p];
                  const active = polishPillar === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPolishPillar(p)}
                      className={`v13-jelly flex min-h-[38px] min-w-0 items-center justify-center gap-1 rounded-xl px-1 text-xs font-semibold sm:h-8 sm:min-h-0 ${
                        active
                          ? `${meta.accentBgSoft} text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                          : 'v13-tonal-chip'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                      />
                      <span className="truncate">{meta.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="ai-drawer-polish-title"
                className="mb-1 block text-xs font-semibold text-ink-2"
              >
                标题参考（选填）
              </label>
              <input
                id="ai-drawer-polish-title"
                type="text"
                maxLength={200}
                value={polishTitleHint}
                onChange={(e) => setPolishTitleHint(e.target.value)}
                placeholder="留空由 AI 自动提炼精炼标题…"
                className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="ai-drawer-polish-raw"
                  className="text-xs font-semibold text-ink"
                >
                  原始记录 <span className="text-amber-ink">*</span>
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
                  {polishRawText.length}/4000
                </span>
              </div>
              <textarea
                id="ai-drawer-polish-raw"
                rows={4}
                maxLength={4000}
                value={polishRawText}
                onChange={(e) => setPolishRawText(e.target.value)}
                placeholder="粘贴你的零散笔记、语感摘录、排雷心得或推文启发，提纯成结构化复习卡…"
                className="input-obsidian w-full resize-y rounded-xl px-3 py-2.5 text-xs leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={!polishRawText.trim() || polishLoading}
              onClick={() => void handleRunPolish()}
              className="btn-mint v13-jelly flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold disabled:opacity-45 sm:min-h-[38px]"
            >
              {polishLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在润色成复习卡…</span>
                </>
              ) : (
                <>
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>润色成复习卡</span>
                </>
              )}
            </button>

            {polishError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
              >
                <div className="flex min-w-0 flex-1 items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">{polishError}</span>
                </div>
                <button
                  type="button"
                  disabled={polishLoading}
                  onClick={() => void handleRunPolish()}
                  className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>重试</span>
                </button>
              </div>
            )}

            {polishResult && (
              <div className="tactile-well space-y-3 rounded-2xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-mint-ink">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>复习卡预览</span>
                  </span>
                  <ModelMetaHint
                    modelUsed={polishResult.modelUsed}
                    fallbackFrom={polishResult.fallbackFrom}
                  />
                </div>

                <p className="break-words text-sm font-bold text-ink">
                  {polishResult.title}
                </p>

                <ul className="space-y-1.5">
                  {polishResult.takeaways.map((item, idx) => (
                    <li
                      key={`${idx}-${item.slice(0, 12)}`}
                      className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2"
                    >
                      <span className="font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                        {idx + 1}.
                      </span>
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1.5 border-t border-hairline pt-2.5 text-xs text-ink-2">
                  <p className="break-words">
                    <span className="font-semibold text-ink">迁移场景：</span>
                    {polishResult.action_scenario}
                  </p>
                  <p className="break-words">
                    <span className="font-semibold text-ink">自测考题：</span>
                    {polishResult.review_question}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSendPolishToCheckout}
                  className="btn-primary v13-jelly flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold sm:min-h-[36px]"
                >
                  <span>送入结账核对</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 2: 费曼追问 (reading_prompts)                                */}
        {/* ================================================================ */}
        {activeTask === 'reading_prompts' && (
          <div className="space-y-3.5">
            <div>
              <label
                htmlFor="ai-drawer-book-title"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                书名 <span className="text-amber-ink">*</span>
              </label>
              <input
                id="ai-drawer-book-title"
                type="text"
                maxLength={200}
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
                placeholder="例如：影响力、掌控习惯、深度工作…"
                className="input-obsidian h-10 w-full rounded-xl px-3 text-xs font-semibold sm:h-9"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  当前进度
                </span>
                <div className="tactile-well inline-flex gap-1 rounded-xl p-0.5">
                  <button
                    type="button"
                    onClick={() => setProgressMode('page')}
                    className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold sm:min-h-[26px] ${
                      progressMode === 'page'
                        ? 'segmented-pill-active text-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    页码
                  </button>
                  <button
                    type="button"
                    onClick={() => setProgressMode('chapter')}
                    className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-bold sm:min-h-[26px] ${
                      progressMode === 'chapter'
                        ? 'segmented-pill-active text-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    章节
                  </button>
                </div>
              </div>

              {progressMode === 'page' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="ai-drawer-from-page"
                      className="mb-1 block text-[11px] text-ink-muted"
                    >
                      起始页 <span className="text-amber-ink">*</span>
                    </label>
                    <input
                      id="ai-drawer-from-page"
                      type="number"
                      min={1}
                      max={5000}
                      value={fromPage}
                      onChange={(e) => setFromPage(e.target.value)}
                      placeholder="如 183"
                      className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs tabular-nums sm:h-9"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ai-drawer-to-page"
                      className="mb-1 block text-[11px] text-ink-muted"
                    >
                      结束页（选填）
                    </label>
                    <input
                      id="ai-drawer-to-page"
                      type="number"
                      min={1}
                      max={5000}
                      value={toPage}
                      onChange={(e) => setToPage(e.target.value)}
                      placeholder="如 210"
                      className="input-obsidian h-10 w-full rounded-xl px-3 font-mono text-xs tabular-nums sm:h-9"
                    />
                  </div>
                </div>
              ) : (
                <input
                  type="text"
                  maxLength={120}
                  aria-label="当前阅读章节"
                  value={chapterLabel}
                  onChange={(e) => setChapterLabel(e.target.value)}
                  placeholder="例如：第 4 章 社会认同"
                  className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="ai-drawer-reading-note"
                className="mb-1 block text-xs font-semibold text-ink-2"
              >
                原始想法或困惑（选填）
              </label>
              <textarea
                id="ai-drawer-reading-note"
                rows={2}
                maxLength={800}
                value={readingNote}
                onChange={(e) => setReadingNote(e.target.value)}
                placeholder="记录一两句让你反直觉、或想验证的观点…"
                className="input-obsidian w-full resize-y rounded-xl px-3 py-2 text-xs leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={!bookTitle.trim() || readingLoading}
              onClick={() => void handleRunReadingPrompts()}
              className="btn-mint v13-jelly flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold disabled:opacity-45 sm:min-h-[38px]"
            >
              {readingLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在生成 3 个费曼追问…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>生成 3 个费曼追问</span>
                </>
              )}
            </button>

            {readingError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
              >
                <div className="flex min-w-0 flex-1 items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">{readingError}</span>
                </div>
                <button
                  type="button"
                  disabled={readingLoading}
                  onClick={() => void handleRunReadingPrompts()}
                  className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>重试</span>
                </button>
              </div>
            )}

            {readingResult && readingResult.prompts.length > 0 && (
              <div className="space-y-2.5">
                <ModelMetaHint
                  modelUsed={readingResult.modelUsed}
                  fallbackFrom={readingResult.fallbackFrom}
                />

                {readingResult.prompts.map((item, idx) => (
                  <div
                    key={`${idx}-${item.question.slice(0, 16)}`}
                    className="tactile-well space-y-2.5 rounded-2xl p-3"
                  >
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-accent/18 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                        {idx + 1}
                      </span>
                      <p className="min-w-0 flex-1 break-words text-xs leading-relaxed text-ink">
                        {item.question}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 border-t border-hairline pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          handleClose();
                          onOpenCheckout('reading', item.question, 'gemini_json');
                        }}
                        className="btn-secondary inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl px-2 text-[11px] font-bold text-ink sm:min-h-[30px]"
                      >
                        <MessageSquareQuote className="h-3 w-3 text-sky-ink" />
                        <span>送入拷问</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveReadingPromptDraft(item.question)}
                        className="btn-tertiary inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl px-2 text-[11px] font-semibold text-ink-2 sm:min-h-[30px]"
                      >
                        <BookmarkPlus className="h-3 w-3 text-mint-ink" />
                        <span>存为草稿</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 3: 编程拆解 (coding_breakdown)                               */}
        {/* ================================================================ */}
        {activeTask === 'coding_breakdown' && (
          <div className="space-y-3.5">
            <div>
              <label
                htmlFor="ai-drawer-coding-goal"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                开发目标 <span className="text-amber-ink">*</span>
              </label>
              <textarea
                id="ai-drawer-coding-goal"
                rows={3}
                maxLength={500}
                value={codingGoal}
                onChange={(e) => setCodingGoal(e.target.value)}
                placeholder="例如：给列表页增加前端 SWR 缓存与手动刷新按钮…"
                className="input-obsidian w-full resize-y rounded-xl px-3 py-2 text-xs leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="ai-drawer-coding-context"
                className="mb-1 block text-xs font-semibold text-ink-2"
              >
                当前课题 / 技术栈背景（选填）
              </label>
              <input
                id="ai-drawer-coding-context"
                type="text"
                maxLength={1500}
                value={codingContext}
                onChange={(e) => setCodingContext(e.target.value)}
                placeholder="例如：Next.js App Router + TypeScript"
                className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
              />
            </div>

            <button
              type="button"
              disabled={!codingGoal.trim() || breakdownLoading}
              onClick={() => void handleRunBreakdown()}
              className="btn-mint v13-jelly flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold disabled:opacity-45 sm:min-h-[38px]"
            >
              {breakdownLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在拆解成 3 步…</span>
                </>
              ) : (
                <>
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>拆解成 3 步</span>
                </>
              )}
            </button>

            {breakdownError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
              >
                <div className="flex min-w-0 flex-1 items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">{breakdownError}</span>
                </div>
                <button
                  type="button"
                  disabled={breakdownLoading}
                  onClick={() => void handleRunBreakdown()}
                  className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>重试</span>
                </button>
              </div>
            )}

            {breakdownResult && (
              <div className="tactile-well space-y-3 rounded-2xl p-3.5">
                <ModelMetaHint
                  modelUsed={breakdownResult.modelUsed}
                  fallbackFrom={breakdownResult.fallbackFrom}
                />

                <ol className="space-y-2">
                  {breakdownResult.steps.map((step, idx) => (
                    <li
                      key={`${idx}-${step.title.slice(0, 14)}`}
                      className="rounded-xl bg-surface p-2.5"
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono text-[11px] font-bold tabular-nums text-violet-ink">
                          0{idx + 1}
                        </span>
                        <span className="break-words text-xs font-bold text-ink">
                          {step.title}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-[11.5px] leading-relaxed text-ink-2">
                        验收：{step.verify}
                      </p>
                    </li>
                  ))}
                </ol>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyBreakdown()}
                    className="btn-secondary inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold sm:min-h-[34px]"
                  >
                    {copiedBreakdown ? (
                      <Check className="h-3.5 w-3.5 text-mint-ink" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedBreakdown ? '已复制' : '复制清单'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendBreakdownToDraft}
                    className="btn-primary inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl text-xs font-bold sm:min-h-[34px]"
                  >
                    <span>填入快记草稿</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 4: 报错速诊 (coding_debug)                                   */}
        {/* ================================================================ */}
        {activeTask === 'coding_debug' && (
          <div className="space-y-3.5">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="ai-drawer-error-log"
                  className="text-xs font-semibold text-ink"
                >
                  报错日志 <span className="text-amber-ink">*</span>
                </label>
                <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
                  {errorLog.length}/6000
                </span>
              </div>
              <textarea
                id="ai-drawer-error-log"
                rows={4}
                maxLength={6000}
                value={errorLog}
                onChange={(e) => setErrorLog(e.target.value)}
                placeholder="粘贴终端堆栈、TypeScript 报错、构建失败或控制台异常…"
                className="input-obsidian w-full resize-y rounded-xl px-3 py-2 font-mono text-xs leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="ai-drawer-debug-context"
                className="mb-1 block text-xs font-semibold text-ink-2"
              >
                触发上下文（选填）
              </label>
              <input
                id="ai-drawer-debug-context"
                type="text"
                maxLength={800}
                value={debugContext}
                onChange={(e) => setDebugContext(e.target.value)}
                placeholder="例如：部署 Cloudflare Workers 构建阶段…"
                className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
              />
            </div>

            <button
              type="button"
              disabled={!errorLog.trim() || debugLoading}
              onClick={() => void handleRunDebug()}
              className="btn-mint v13-jelly flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold disabled:opacity-45 sm:min-h-[38px]"
            >
              {debugLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在速诊报错…</span>
                </>
              ) : (
                <>
                  <Bug className="h-3.5 w-3.5" />
                  <span>速诊这段报错</span>
                </>
              )}
            </button>

            {debugError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
              >
                <div className="flex min-w-0 flex-1 items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">{debugError}</span>
                </div>
                <button
                  type="button"
                  disabled={debugLoading}
                  onClick={() => void handleRunDebug()}
                  className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>重试</span>
                </button>
              </div>
            )}

            {debugResult && (
              <div className="tactile-well space-y-3 rounded-2xl p-3.5">
                <ModelMetaHint
                  modelUsed={debugResult.modelUsed}
                  fallbackFrom={debugResult.fallbackFrom}
                />

                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-coral-ink">
                    根因方向
                  </p>
                  <p className="break-words text-xs leading-relaxed text-ink">
                    {debugResult.root_cause}
                  </p>
                </div>

                <div className="space-y-1.5 border-t border-hairline pt-2.5">
                  <p className="text-[11px] font-bold text-ink-2">
                    排查动作清单
                  </p>
                  <ul className="space-y-1.5">
                    {debugResult.checks.map((chk, idx) => (
                      <li
                        key={`${idx}-${chk.slice(0, 14)}`}
                        className="flex items-start gap-2 text-xs leading-relaxed text-ink"
                      >
                        <span className="font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                          {idx + 1}.
                        </span>
                        <span className="min-w-0 break-words">{chk}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyDebug()}
                    className="btn-secondary inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold sm:min-h-[34px]"
                  >
                    {copiedDebug ? (
                      <Check className="h-3.5 w-3.5 text-mint-ink" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedDebug ? '已复制' : '复制排查清单'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendDebugToDraft}
                    className="btn-primary inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl text-xs font-bold sm:min-h-[34px]"
                  >
                    <span>填入踩坑草稿</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Fixed Privacy Notice Footer */}
      <div className="shrink-0 border-t border-hairline bg-well/60 px-4 py-2.5 pb-safe sm:px-5">
        <p className="text-[11px] leading-relaxed text-ink-muted">
          请勿发送密码、证件号等隐私（上游日志滚动留存 2 天）
        </p>
      </div>
    </ModalShell>
  );
}
