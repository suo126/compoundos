'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Copy, RotateCcw, Send, Trash2 } from 'lucide-react';
import { buildInterrogationPrompt, type InterrogationPillar } from '@/lib/prompts';
import {
  fetchInterrogateStatus,
  interrogate,
  type InterrogateStatusResponse,
} from '@/lib/v2/client';
import {
  DRAFT_KEY_INTERROGATOR,
  clearDraft,
  normalizeInterrogatorDraftMap,
  readDraft,
  writeDraft,
  type InterrogatorDraftMap,
} from '@/lib/v2/draft-store';
import type { OutputSource } from '@/lib/v2/output';
import {
  buildInterrogatorDraft,
  mapOutputSourceToInterrogationPillar,
  trimInterrogatorMessages,
  type InterrogatorMessage,
} from '@/lib/v2/v22';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from './context';
import { DraftRestoreChip } from './DraftRestoreChip';
import { Button, Chip, Sheet, cx } from './ui';

const REQUEST_TIMEOUT_MS = 60_000;
const DRAFT_DEBOUNCE_MS = 300;

const PILLAR_OPTIONS: ReadonlyArray<{ id: InterrogationPillar; label: string }> = [
  { id: 'reading', label: '阅读拆解' },
  { id: 'coding', label: '编程复盘' },
  { id: 'english', label: '英语纠错' },
  { id: 'thinking', label: '灵感提纯' },
];

function readStoredMap(): { map: InterrogatorDraftMap; envelopeUpdatedAt: number | null } {
  if (typeof window === 'undefined') return { map: {}, envelopeUpdatedAt: null };
  const res = readDraft<unknown>(window.localStorage, DRAFT_KEY_INTERROGATOR);
  if (!res.ok) return { map: {}, envelopeUpdatedAt: null };
  const normalized = normalizeInterrogatorDraftMap(res.data);
  if (!normalized) return { map: {}, envelopeUpdatedAt: null };
  return { map: normalized, envelopeUpdatedAt: res.updatedAt };
}

function writeStoredEntry(
  pillar: InterrogationPillar,
  messages: InterrogatorMessage[],
  draft: string,
): void {
  if (typeof window === 'undefined') return;
  const { map } = readStoredMap();
  const hasContent = messages.length > 0 || draft.trim().length > 0;
  if (hasContent) {
    map[pillar] = { messages, draft, updatedAt: Date.now() };
  } else {
    delete map[pillar];
  }
  if (Object.keys(map).length === 0) {
    clearDraft(window.localStorage, DRAFT_KEY_INTERROGATOR);
  } else {
    writeDraft(window.localStorage, DRAFT_KEY_INTERROGATOR, map);
  }
}

export function AiInterrogatorSheet({
  open,
  onClose,
  onSentToOutput,
  seedText,
  initialSource,
  initialRef,
  initialTopic,
}: {
  open: boolean;
  onClose: () => void;
  onSentToOutput?: () => void;
  seedText?: string;
  initialSource?: OutputSource;
  initialRef?: string | null;
  initialTopic?: string | null;
}) {
  if (!open) return null;
  return (
    <AiInterrogatorSheetInner
      seedText={seedText}
      initialSource={initialSource}
      initialRef={initialRef}
      initialTopic={initialTopic}
      onClose={onClose}
      onSentToOutput={onSentToOutput}
    />
  );
}

function AiInterrogatorSheetInner({
  onClose,
  onSentToOutput,
  seedText,
  initialSource,
  initialRef,
  initialTopic,
}: {
  onClose: () => void;
  onSentToOutput?: () => void;
  seedText?: string;
  initialSource?: OutputSource;
  initialRef?: string | null;
  initialTopic?: string | null;
}) {
  const { navigate, setOutputPreset, toast } = useV2();
  const initialPillar = mapOutputSourceToInterrogationPillar(initialSource);

  const [pillar, setPillar] = useState<InterrogationPillar>(initialPillar);
  const [messages, setMessages] = useState<InterrogatorMessage[]>([]);
  const [draft, setDraft] = useState<string>(() => seedText?.trim() ?? '');
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  const [status, setStatus] = useState<InterrogateStatusResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [inlineError, setInlineError] = useState<{ message: string; canRetry: boolean } | null>(
    null,
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const submitLock = useSubmitLock();

  const latestRef = useRef({ pillar, messages, draft });
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);
  const lastSerializedRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    latestRef.current = { pillar, messages, draft };
  }, [pillar, messages, draft]);

  const flushDraft = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const cur = latestRef.current;
    writeStoredEntry(cur.pillar, cur.messages, cur.draft);
    lastSerializedRef.current = JSON.stringify({
      pillar: cur.pillar,
      messages: cur.messages,
      draft: cur.draft,
    });
  }, []);

  // 首次挂载恢复该 pillar 的对话与草稿（兼容 legacy 格式）
  useEffect(() => {
    hydratedRef.current = false;
    dirtyRef.current = false;
    const t = window.setTimeout(() => {
      const { map, envelopeUpdatedAt } = readStoredMap();
      const stored = map[initialPillar];
      const cleanSeed = seedText?.trim() ?? '';
      const hasStoredMessages = Array.isArray(stored?.messages) && stored.messages.length > 0;
      const hasStoredDraft = Boolean(stored?.draft?.trim());
      if (stored && (hasStoredMessages || hasStoredDraft)) {
        const nextMessages = stored.messages;
        const nextDraft = hasStoredDraft ? stored.draft : cleanSeed;
        setMessages(nextMessages);
        setDraft(nextDraft);
        setRestoredAt(stored.updatedAt ?? envelopeUpdatedAt ?? Date.now());
        lastSerializedRef.current = JSON.stringify({
          pillar: initialPillar,
          messages: nextMessages,
          draft: nextDraft,
        });
      } else {
        lastSerializedRef.current = JSON.stringify({
          pillar: initialPillar,
          messages: [],
          draft: cleanSeed,
        });
      }
      hydratedRef.current = true;
    }, 0);
    return () => window.clearTimeout(t);
  }, [initialPillar, seedText]);

  const systemPrompt = useMemo(
    () =>
      buildInterrogationPrompt(pillar, {
        sourceName: initialRef ?? undefined,
        topic: initialTopic ?? undefined,
      }),
    [pillar, initialRef, initialTopic],
  );

  // 检查站内 AI 网关可用性
  useEffect(() => {
    let cancelled = false;
    void fetchInterrogateStatus()
      .then((res) => {
        if (!cancelled && res.ok) setStatus(res.data);
      })
      .catch(() => {
        // 静默忽略
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 组件卸载时取消进行中的请求
  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, []);

  // 300ms 防抖持久化当前角度的对话与草稿
  useEffect(() => {
    if (!hydratedRef.current) return;
    const serialized = JSON.stringify({ pillar, messages, draft });
    if (serialized === lastSerializedRef.current) return;
    dirtyRef.current = true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushDraft();
    }, DRAFT_DEBOUNCE_MS);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [pillar, messages, draft, flushDraft]);

  // 切后台 / 离页 / 卸载同步落盘
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    const onPageHide = () => flushDraft();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      flushDraft();
    };
  }, [flushDraft]);

  // 自动滚动到最新回复
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  // 输入框自增高（最多 4 行）
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(128, Math.max(48, el.scrollHeight))}px`;
  }, [draft]);

  const gatewayUnavailable =
    status !== null && !status.ai_gateway_configured && !status.server_gemini_configured;
  const hasAssistantReply = messages.some((m) => m.role === 'assistant');

  function handleSelectPillar(nextPillar: InterrogationPillar) {
    // 切换角度只影响后续请求的 system prompt，不清空当前历史
    setPillar(nextPillar);
    setInlineError(null);
  }

  async function dispatchMessages(nextMessages: InterrogatorMessage[]) {
    if (sending || gatewayUnavailable) return;
    if (!submitLock.tryLock()) return;
    const wireMessages = trimInterrogatorMessages(nextMessages, 24);
    if (wireMessages.length === 0) {
      submitLock.release();
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    setSending(true);
    setInlineError(null);
    try {
      const res = await interrogate(
        {
          pillar,
          action: 'chat',
          messages: wireMessages,
          system_prompt_override: systemPrompt,
        },
        controller.signal,
      );
      window.clearTimeout(timeoutId);
      if (abortRef.current !== controller) return;
      abortRef.current = null;
      setSending(false);

      if (!res.ok) {
        const isTimeout = res.code === 'TIMEOUT' || res.status === 408 || res.status === 504;
        setInlineError({
          message: isTimeout ? 'AI 想太久没回，点此重试' : res.error,
          canRetry: true,
        });
        return;
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: res.data.reply }]);
    } catch {
      window.clearTimeout(timeoutId);
      if (abortRef.current !== controller) return;
      abortRef.current = null;
      setSending(false);
      setInlineError({
        message: 'AI 想太久没回，点此重试',
        canRetry: true,
      });
    } finally {
      submitLock.release();
    }
  }

  function handleSend() {
    const clean = draft.trim();
    if (!clean || sending || gatewayUnavailable || submitLock.isLocked()) return;
    const nextMessages: InterrogatorMessage[] = [...messages, { role: 'user', content: clean }];
    setMessages(nextMessages);
    setDraft('');
    void dispatchMessages(nextMessages);
  }

  function handleRetryLast() {
    if (sending || messages.length === 0 || submitLock.isLocked()) return;
    void dispatchMessages(messages);
  }

  function handleClear() {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyRef.current = false;
    setSending(false);
    setMessages([]);
    setDraft('');
    setRestoredAt(null);
    setInlineError(null);
    setConfirmClear(false);
    writeStoredEntry(pillar, [], '');
    lastSerializedRef.current = JSON.stringify({ pillar, messages: [], draft: '' });
  }

  async function copyExternalPrompt() {
    const combined = draft.trim()
      ? `${systemPrompt}\n\n---\n\n${draft.trim()}`
      : systemPrompt;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(combined);
        toast('已复制提示词，可去外部 AI 继续拷问', 'success');
        return;
      }
    } catch {
      // 降级展开文本框
    }
    setFallbackPrompt(combined);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  function handleDropToDraft() {
    if (!hasAssistantReply) return;
    const built = buildInterrogatorDraft(messages, {
      pillar,
      topic: initialTopic,
      ref: initialRef,
      source: initialSource,
    });
    setOutputPreset({
      text: built.text,
      source: built.source,
      ref: built.ref || undefined,
    });
    onClose();
    onSentToOutput?.();
    navigate('output');
    toast('已带到输出页，改一改再保存', 'success');
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="多轮拷问"
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          {confirmClear ? (
            <div className="flex items-center gap-1.5">
              <Button size="md" variant="danger" onClick={handleClear}>
                确认清空
              </Button>
              <Button size="md" variant="ghost" onClick={() => setConfirmClear(false)}>
                算了
              </Button>
            </div>
          ) : (
            <Button
              size="md"
              variant="ghost"
              icon={<Trash2 className="h-4 w-4" />}
              disabled={messages.length === 0 && !draft.trim()}
              onClick={() => setConfirmClear(true)}
            >
              清空
            </Button>
          )}
          <Button
            size="md"
            icon={<ArrowRight className="h-4 w-4" />}
            disabled={!hasAssistantReply}
            onClick={handleDropToDraft}
          >
            落为知识卡草稿
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pt-1">
        {/* 角度选择 */}
        <div className="flex flex-wrap gap-2">
          {PILLAR_OPTIONS.map((opt) => (
            <Chip
              key={opt.id}
              selected={pillar === opt.id}
              onClick={() => handleSelectPillar(opt.id)}
            >
              {opt.label}
            </Chip>
          ))}
        </div>

        {/* 站内 AI 网关未配置提示 */}
        {gatewayUnavailable && (
          <div role="status" className="space-y-2.5 rounded-[12px] bg-v2-warn-soft p-3.5 text-[13px] text-v2-warn">
            <p>站内 AI 网关暂未配置，可复制提示词去外部 AI。</p>
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void copyExternalPrompt()}
            >
              复制提示词
            </Button>
            {fallbackPrompt && (
              <div className="space-y-2 pt-1">
                <textarea
                  readOnly
                  value={fallbackPrompt}
                  rows={4}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="拷问提示词文本"
                  className="block w-full rounded-[14px] border border-v2-line bg-v2-surface p-2.5 text-v2-ink outline-none"
                />
                <Button size="md" variant="ghost" onClick={() => setFallbackPrompt(null)}>
                  收起
                </Button>
              </div>
            )}
          </div>
        )}

        {/* 恢复草稿提示 */}
        {restoredAt !== null && (
          <div className="flex justify-end -my-2">
            <DraftRestoreChip updatedAt={restoredAt} onClear={handleClear} />
          </div>
        )}

        {/* 对话历史区 */}
        <div
          aria-label="拷问对话记录"
          className="max-h-[340px] min-h-[160px] space-y-3 overflow-y-auto rounded-[18px] border border-v2-line bg-v2-bg p-3.5"
        >
          {messages.length === 0 ? (
            <p className="v2-serif py-8 text-center text-[14px] text-v2-ink-3">
              先用自己的话写出理解，点击「开始拷问」，AI 会顺着漏洞追问下去。
            </p>
          ) : (
            <ul className="space-y-3">
              {messages.map((msg, idx) => (
                <li
                  key={`${msg.role}-${idx}`}
                  className={cx('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}
                >
                  <div
                    className={cx(
                      'v2-serif max-w-[88%] whitespace-pre-wrap rounded-[16px] px-3.5 py-2.5 text-[14px]',
                      msg.role === 'user'
                        ? 'bg-v2-terra-soft text-v2-accent-ink'
                        : 'bg-v2-surface text-v2-ink shadow-[var(--v2-shadow-subtle)]',
                    )}
                  >
                    {msg.content}
                  </div>
                </li>
              ))}
              {sending && (
                <li className="flex justify-start">
                  <div className="rounded-[16px] bg-v2-surface px-3.5 py-2.5 text-[13px] text-v2-ink-3 shadow-[var(--v2-shadow-subtle)]">
                    AI 正在追问…
                  </div>
                </li>
              )}
            </ul>
          )}
          <div ref={listEndRef} />
        </div>

        {/* 内联错误与重试 */}
        {inlineError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-v2-warn-soft px-3.5 py-2.5 text-[13px] text-v2-warn"
          >
            <span className="flex items-center gap-2">
              <AlertCircle aria-hidden className="h-4 w-4 shrink-0" />
              <span>{inlineError.message}</span>
            </span>
            {inlineError.canRetry && (
              <Button
                size="md"
                variant="secondary"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                disabled={sending}
                onClick={handleRetryLast}
              >
                重试
              </Button>
            )}
          </div>
        )}

        {/* 输入框与发送 */}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={sending || gatewayUnavailable}
            rows={2}
            maxLength={4000}
            aria-label="拷问对话输入"
            placeholder={messages.length === 0 ? '写下你的理解或摘录，开始第一轮拷问…' : '继续回应 AI 的追问…'}
            className="v2-serif min-h-[48px] flex-1 resize-none rounded-[16px] border border-v2-line bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra disabled:opacity-50"
          />
          <Button
            size="md"
            loading={sending}
            disabled={!draft.trim() || gatewayUnavailable}
            icon={<Send className="h-4 w-4" />}
            onClick={handleSend}
            className="shrink-0"
          >
            {sending ? '追问中' : messages.length === 0 ? '开始拷问' : '发送'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
