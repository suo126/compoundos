'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bot,
  KeyRound,
  Loader2,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { CheckoutPayload, ToastTone } from '@/types/compound';
import type { InterrogationPillar } from '@/lib/prompts';
import {
  clearByokChatState,
  loadByokChatState,
  saveByokChatState,
} from '@/lib/checkout-drafts';
import { PILLAR_META } from '@/lib/ui-meta';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ByokConfig {
  provider: 'gemini' | 'openai_compat';
  apiKey: string;
  model: string;
  baseUrl: string;
}

const BYOK_STORAGE_KEY = 'compoundos_byok_ai_v1';

const DEFAULT_BYOK_CONFIG: ByokConfig = {
  provider: 'gemini',
  apiKey: '',
  model: 'gemini-2.5-flash',
  baseUrl: 'https://api.openai.com/v1',
};

function loadByokConfig(): ByokConfig {
  if (typeof window === 'undefined') return DEFAULT_BYOK_CONFIG;
  try {
    const raw = window.localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return DEFAULT_BYOK_CONFIG;
    const rawParsed = JSON.parse(raw) as unknown;
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      return DEFAULT_BYOK_CONFIG;
    }
    const parsed = rawParsed as Partial<ByokConfig>;
    return {
      provider: parsed.provider === 'openai_compat' ? 'openai_compat' : 'gemini',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model : DEFAULT_BYOK_CONFIG.model,
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl
          : DEFAULT_BYOK_CONFIG.baseUrl,
    };
  } catch {
    return DEFAULT_BYOK_CONFIG;
  }
}

function saveByokConfig(cfg: ByokConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

interface InAppAiInterrogatorProps {
  pillar: InterrogationPillar;
  systemPrompt: string;
  onCheckoutReady: (payload: CheckoutPayload, rawReply: string) => void;
  onNotify: (payload: { message: string; tone?: ToastTone }) => void;
}

export function InAppAiInterrogator({
  pillar,
  systemPrompt,
  onCheckoutReady,
  onNotify,
}: InAppAiInterrogatorProps) {
  const [config, setConfig] = useState<ByokConfig>(() => loadByokConfig());
  const [serverGeminiReady, setServerGeminiReady] = useState(false);
  const [showKeyConfig, setShowKeyConfig] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => loadByokChatState(pillar).messages,
  );
  const [draft, setDraft] = useState<string>(
    () => loadByokChatState(pillar).draft,
  );
  const [trackedPillar, setTrackedPillar] = useState<InterrogationPillar>(pillar);
  if (trackedPillar !== pillar) {
    const restored = loadByokChatState(pillar);
    setTrackedPillar(pillar);
    setMessages(restored.messages);
    setDraft(restored.draft);
  }
  const [sending, setSending] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastModelMeta, setLastModelMeta] = useState<{
    modelUsed: string | null;
    fallbackFrom: string | null;
  } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    saveByokChatState(pillar, { messages, draft });
  }, [pillar, messages, draft]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ai/interrogate', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { ok?: boolean; server_gemini_configured?: boolean }) => {
        if (!cancelled && d?.ok && d.server_gemini_configured) {
          setServerGeminiReady(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const hasKey = Boolean(config.apiKey.trim()) || serverGeminiReady;

  function updateConfig(patch: Partial<ByokConfig>) {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveByokConfig(next);
      return next;
    });
  }

  async function callAi(
    nextMessages: ChatMessage[],
    action: 'chat' | 'checkout',
  ): Promise<void> {
    if (!hasKey) {
      setShowKeyConfig(true);
      setErrorMsg('请先填写你的 Gemini 或 OpenAI 兼容 API Key（仅存于当前浏览器本地）');
      return;
    }

    setErrorMsg(null);
    if (action === 'checkout') setCheckingOut(true);
    else setSending(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (config.apiKey.trim()) {
        headers['x-ai-api-key'] = config.apiKey.trim();
      }
      const res = await fetch('/api/ai/interrogate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          pillar,
          action,
          provider: config.provider,
          model: config.model.trim() || undefined,
          base_url: config.provider === 'openai_compat' ? config.baseUrl.trim() : undefined,
          messages: nextMessages,
          system_prompt_override: systemPrompt,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reply?: string;
        parsed_payload?: CheckoutPayload | null;
        parse_error?: string | null;
        model_used?: string | null;
        fallback_from?: string | null;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.reply) {
        setErrorMsg(data?.error ?? `AI 请求失败（HTTP ${res.status}）`);
        return;
      }

      if (data.model_used) {
        setLastModelMeta({
          modelUsed: data.model_used,
          fallbackFrom: data.fallback_from ?? null,
        });
      }
      if (data.fallback_from && data.model_used) {
        onNotify({
          message: `主力模型繁忙，已自动改用 ${data.model_used}`,
          tone: 'info',
        });
      }

      if (action === 'checkout') {
        if (data.parsed_payload) {
          onNotify({
            message: '已自动提纯为结构化复利卡片，核对无误后点击一键入库！',
            tone: 'success',
          });
          onCheckoutReady(data.parsed_payload, data.reply);
        } else {
          setMessages((prev) => [...prev, { role: 'assistant', content: data.reply! }]);
          setErrorMsg(data.parse_error ?? '模型回复未解析出标准 JSON，请再试一次或复制回复手动粘贴');
        }
        return;
      }

      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply! }]);
    } catch {
      setErrorMsg('网络异常，未能连接模型接口');
    } finally {
      setSending(false);
      setCheckingOut(false);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || checkingOut) return;
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setDraft('');
    await callAi(nextMessages, 'chat');
  }

  async function handleOneClickCheckout() {
    if (messages.length === 0 || sending || checkingOut) return;
    await callAi(messages, 'checkout');
  }

  return (
    <div className="space-y-3">
      {/* Top BYOK Status & Config Toggle */}
      <div className="tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Bot className="h-4 w-4 shrink-0 text-sky-ink" />
          <span className="font-bold text-ink">
            站内零剪贴板拷问 · {PILLAR_META[pillar].shortLabel}
          </span>
          <span
            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
              hasKey
                ? 'border-mint-accent/35 bg-mint-accent/12 text-mint-ink'
                : 'border-amber-accent/35 bg-amber-accent/12 text-amber-ink'
            }`}
          >
            {hasKey ? (config.apiKey.trim() ? 'BYOK 已就绪' : '服务端 AI 已就绪') : '待配 Key'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setDraft('');
                clearByokChatState(pillar);
              }}
              title="清空当前对话"
              aria-label="清空当前对话"
              className="btn-tertiary inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-[11px]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清空</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowKeyConfig((v) => !v)}
            className="btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[34px]"
          >
            <Settings2 className="h-3.5 w-3.5 text-amber-ink" />
            <span>{showKeyConfig ? '收起 Key 配置' : 'BYOK 配置'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible BYOK Key Form */}
      {(showKeyConfig || !hasKey) && (
        <div
          data-v13-fold="open"
          className="tactile-well v13-spatial-fold space-y-2.5 rounded-xl p-3"
        >
          <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-amber-ink">
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            <span>API Key 仅保存在本机 localStorage，绝不写入数据库</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateConfig({ provider: 'gemini', model: 'gemini-2.5-flash' })
              }
              className={`v13-jelly min-h-[40px] rounded-lg text-xs font-bold sm:min-h-[36px] ${
                config.provider === 'gemini'
                  ? 'v13-ai-chip v13-ai-gemini'
                  : 'v13-tonal-chip'
              }`}
            >
              Google Gemini
            </button>
            <button
              type="button"
              onClick={() =>
                updateConfig({
                  provider: 'openai_compat',
                  model: config.model === 'gemini-2.5-flash' ? 'gpt-4o-mini' : config.model,
                })
              }
              className={`v13-jelly min-h-[40px] rounded-lg text-xs font-bold sm:min-h-[36px] ${
                config.provider === 'openai_compat'
                  ? 'v13-ai-chip v13-ai-deepseek'
                  : 'v13-tonal-chip'
              }`}
            >
              OpenAI 兼容接口
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="password"
              value={config.apiKey}
              onChange={(e) => updateConfig({ apiKey: e.target.value })}
              placeholder={
                config.provider === 'gemini'
                  ? '输入 AIza...（留空则尝试服务端 Key）'
                  : '输入 sk-... API Key'
              }
              aria-label="模型 API Key"
              className="input-obsidian min-h-[40px] rounded-xl px-3 font-mono text-xs"
            />
            <input
              type="text"
              value={config.model}
              onChange={(e) => updateConfig({ model: e.target.value })}
              placeholder={
                config.provider === 'gemini'
                  ? '模型名称（如 gemini-2.5-flash）'
                  : '模型名称（如 gpt-4o-mini）'
              }
              aria-label="模型名称"
              className="input-obsidian min-h-[40px] rounded-xl px-3 font-mono text-xs"
            />
          </div>

          {config.provider === 'openai_compat' && (
            <input
              type="url"
              value={config.baseUrl}
              onChange={(e) => updateConfig({ baseUrl: e.target.value })}
              placeholder="https://api.openai.com/v1"
              aria-label="OpenAI 兼容 Base URL"
              className="input-obsidian min-h-[40px] w-full rounded-xl px-3 font-mono text-xs"
            />
          )}
        </div>
      )}

      {/* Conversation Transcript */}
      <div className="tactile-well max-h-60 min-h-[132px] space-y-2.5 overflow-y-auto rounded-2xl p-3">
        {messages.length === 0 ? (
          <div className="flex h-24 flex-col items-center justify-center text-center text-xs text-ink-muted">
            <Sparkles className="mb-1.5 h-5 w-5 text-amber-ink/80" />
            <p className="font-medium text-ink-2">
              把刚学到的内容、代码坑或读书笔记直接发给我
            </p>
            <p className="mt-0.5 text-[11px]">
              我会按「反流畅性错觉」追问 2~3 轮，聊完点下方「一键结构化结账」直入复利库
            </p>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={`${m.role}-${idx}`}
              className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                m.role === 'user'
                  ? 'ml-6 border border-amber-accent/25 bg-amber-accent/10 text-ink'
                  : 'mr-4 border border-hairline bg-well text-ink'
              }`}
            >
              <span className="mb-1 block text-[10.5px] font-semibold text-ink-muted">
                {m.role === 'user' ? '你' : 'CompoundOS 审讯官'}
              </span>
              {m.content}
            </div>
          ))
        )}
        <div ref={chatEndRef} />
      </div>

      {lastModelMeta?.modelUsed && (
        <p className="px-1 text-[11px] text-ink-muted">
          {lastModelMeta.fallbackFrom
            ? `主力模型繁忙，已自动改用 ${lastModelMeta.modelUsed}`
            : `本次由 ${lastModelMeta.modelUsed} 回复`}
        </p>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
        >
          {errorMsg}
        </div>
      )}

      {/* Message Input & Zero-Clipboard Checkout */}
      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={draft}
          disabled={sending || checkingOut}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`输入今天「${PILLAR_META[pillar].shortLabel}」学到的核心概念或复盘草稿…`}
          aria-label="发送给站内 AI 拷问官"
          className="input-obsidian min-h-[44px] flex-1 rounded-xl px-3 text-xs"
        />
        <button
          type="submit"
          disabled={sending || checkingOut || !draft.trim()}
          aria-label="发送消息"
          className="btn-sky inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs font-bold disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span className="hidden sm:inline">发送</span>
        </button>
      </form>

      <button
        type="button"
        disabled={messages.length === 0 || sending || checkingOut}
        onClick={() => void handleOneClickCheckout()}
        className="btn-mint v13-shimmer-border v13-jelly flex min-h-[44px] w-full items-center justify-center gap-2 text-xs font-extrabold disabled:opacity-45"
      >
        {checkingOut ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在提纯为结构化复利卡片…</span>
          </>
        ) : (
          <>
            <Wand2 className="h-4 w-4" />
            <span>一键结构化结账（零剪贴板直达预览入库）</span>
          </>
        )}
      </button>
    </div>
  );
}
