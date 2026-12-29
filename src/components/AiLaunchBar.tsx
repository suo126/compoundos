'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  ExternalLink,
  X,
} from 'lucide-react';
import type { AiProviderId, Pillar, ToastTone } from '@/types/compound';
import { resolveOrderedAiProviders, type AiProviderMeta } from '@/lib/ai-launch';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { copyTextToClipboard } from '@/lib/ui-meta';
import { AiBrandGlyph } from '@/components/motion/MetricIcons';

interface AiLaunchBarProps {
  prompt: string;
  pillar: Pillar;
  /** 提示词简短标题，用于预览与无障碍提示 */
  label?: string;
  /** 可选顶行说明：传入时与「预览提示词」共享同一行，节省整行垂直高度 */
  headerText?: string;
  /** 点击「粘回 JSON 一键结账入库」的回调 */
  onOpenCheckout?: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onToast?: (msg: string, xp?: number, tone?: ToastTone) => void;
  compact?: boolean;
  defaultPreviewOpen?: boolean;
  checkoutLabel?: string;
}

interface LaunchFallbackNotice {
  provider: AiProviderMeta;
  reason: 'popup_blocked' | 'copy_failed';
}

/**
 * CompoundOS V8 — 可复用多 AI 一键直达器
 *
 * 剪贴板焦点铁律：
 * 必须先在当前聚焦态完成提示词复制，再打开目标 AI 标签页；
 * 若浏览器拦截新标签或复制失败，立刻展示直达 <a> 兜底按钮与明确提示。
 */
export function AiLaunchBar({
  prompt,
  pillar,
  label = 'AI 拷问提示词',
  headerText,
  onOpenCheckout,
  onToast,
  compact = false,
  defaultPreviewOpen = false,
  checkoutLabel = '粘回 JSON 一键结账入库',
}: AiLaunchBarProps) {
  const prefs = useWorkbenchPreferences();
  const providers = resolveOrderedAiProviders(prefs);

  const [lastLaunched, setLastLaunched] = useState<AiProviderId | null>(null);
  const [copiedOnly, setCopiedOnly] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(defaultPreviewOpen);
  const [fallbackNotice, setFallbackNotice] =
    useState<LaunchFallbackNotice | null>(null);

  const hasPrompt = prompt.trim().length > 0;

  async function handleLaunchProvider(provider: AiProviderMeta) {
    if (!hasPrompt) return;
    setFallbackNotice(null);

    // 1) Copy FIRST while current document still has focus so navigator.clipboard.writeText succeeds
    const copied = await copyTextToClipboard(prompt);
    if (!copied) {
      setPreviewOpen(true);
      setFallbackNotice({ provider, reason: 'copy_failed' });
      onToast?.(`复制失败，请手动复制后再打开 ${provider.name}`, undefined, 'error');
      return;
    }

    // 2) Open target AI tab after clipboard write resolves
    const opened = window.open(provider.url, '_blank', 'noopener,noreferrer');
    setLastLaunched(provider.id);
    window.setTimeout(() => {
      setLastLaunched((cur) => (cur === provider.id ? null : cur));
    }, 2800);

    if (!opened) {
      setFallbackNotice({ provider, reason: 'popup_blocked' });
      onToast?.(
        `提示词已复制（浏览器拦截了新标签页，请点下方直达链接打开 ${provider.name}）`,
        undefined,
        'warning',
      );
      return;
    }

    onToast?.(`已复制提示词并打开 ${provider.name}，直接粘贴开始对话`, undefined, 'success');
  }

  async function handleCopyOnly() {
    if (!hasPrompt) return;
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedOnly(true);
      setFallbackNotice(null);
      window.setTimeout(() => setCopiedOnly(false), 2000);
      onToast?.(`已复制「${label}」`, undefined, 'success');
    } else {
      setPreviewOpen(true);
      onToast?.('复制失败，请手动复制', undefined, 'error');
    }
  }

  return (
    <div className={compact ? 'space-y-1.5 wide:space-y-2' : 'space-y-2.5'}>
      {/* Optional Inline Header + Preview Toggle Row (saves an orphan vertical row on compact tabs) */}
      {headerText && (
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[11px] font-medium text-ink-2">
            {headerText}
          </p>
          {hasPrompt && (
            <button
              type="button"
              aria-expanded={previewOpen}
              onClick={() => setPreviewOpen((v) => !v)}
              className="inline-flex min-h-[36px] shrink-0 touch-manipulation items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:min-h-[24px]"
            >
              <span>{previewOpen ? '收起提示词' : '预览提示词'}</span>
              <ChevronDown
                aria-hidden="true"
                className={`h-3 w-3 transition-transform ${
                  previewOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}
        </div>
      )}

      {/* Multi-AI Provider Launch Buttons — V13 Tonal Surface Brand Chips */}
      <div
        role="group"
        aria-label="选择 AI 平台一键复制并打开"
        className={`flex flex-wrap items-center ${compact ? 'gap-1.5' : 'gap-2'}`}
      >
        {providers.map((provider) => {
          const isJustLaunched = lastLaunched === provider.id;
          return (
            <button
              key={provider.id}
              type="button"
              disabled={!hasPrompt}
              onClick={() => void handleLaunchProvider(provider)}
              title={`复制提示词并打开 ${provider.name}`}
              className={`v13-jelly inline-flex min-h-[40px] min-w-[40px] shrink-0 touch-manipulation select-none items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-45 ${
                compact
                  ? 'rounded-lg sm:min-h-[32px] wide:min-h-[34px]'
                  : 'sm:min-h-[36px]'
              } ${
                isJustLaunched
                  ? 'v13-ai-chip v13-ai-launched'
                  : provider.buttonClass
              }`}
            >
              {isJustLaunched ? (
                <Check
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 stroke-[2.6]"
                />
              ) : (
                <AiBrandGlyph
                  provider={provider.id}
                  className="h-3.5 w-3.5 shrink-0"
                />
              )}
              <span>
                {isJustLaunched ? `已开 ${provider.shortName}` : provider.shortName}
              </span>
              <ExternalLink
                aria-hidden="true"
                className="h-3 w-3 shrink-0 opacity-70"
              />
            </button>
          );
        })}

        <button
          type="button"
          disabled={!hasPrompt}
          onClick={() => void handleCopyOnly()}
          title={`复制「${label}」`}
          className={`v13-ai-chip v13-ai-copy v13-jelly inline-flex min-h-[40px] min-w-[40px] shrink-0 touch-manipulation select-none items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs disabled:opacity-45 ${
            compact
              ? 'rounded-lg sm:min-h-[32px] wide:min-h-[34px]'
              : 'sm:min-h-[36px]'
          }`}
        >
          {copiedOnly ? (
            <Check aria-hidden="true" className="h-3.5 w-3.5 text-mint-ink" />
          ) : (
            <Copy aria-hidden="true" className="h-3.5 w-3.5 opacity-80" />
          )}
          <span>{copiedOnly ? '已复制' : '仅复制'}</span>
        </button>

        {onOpenCheckout && (
          <button
            type="button"
            onClick={() => onOpenCheckout(pillar, undefined, 'gemini_json')}
            className={`btn-mango v13-shimmer-border v13-jelly inline-flex min-h-[40px] min-w-[40px] shrink-0 touch-manipulation select-none items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-extrabold ${
              compact
                ? 'rounded-lg sm:min-h-[32px] wide:min-h-[34px]'
                : 'sm:min-h-[36px]'
            }`}
          >
            <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>{checkoutLabel}</span>
          </button>
        )}
      </div>

      {/* Fallback Direct Link Banner (Popup Blocked or Copy Failed) */}
      {fallbackNotice && (
        <div
          role={fallbackNotice.reason === 'copy_failed' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            fallbackNotice.reason === 'copy_failed'
              ? 'border-coral-accent/40 bg-coral-accent/12 text-coral-ink'
              : 'border-amber-accent/35 bg-amber-accent/12 text-amber-ink'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-snug">
              {fallbackNotice.reason === 'copy_failed'
                ? `复制失败，请从下方「${label}」手动复制后直达 ${fallbackNotice.provider.name}`
                : `提示词已复制，新标签被浏览器拦截，请点右侧直达 ${fallbackNotice.provider.name}`}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href={fallbackNotice.provider.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setFallbackNotice(null)}
              className="btn-secondary inline-flex min-h-[38px] touch-manipulation items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-bold text-ink sm:min-h-[30px]"
            >
              <span>直达 {fallbackNotice.provider.name}</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
            </a>
            <button
              type="button"
              onClick={() => setFallbackNotice(null)}
              aria-label="关闭提示"
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-current opacity-75 hover:bg-[var(--surface-tint-hover)] hover:opacity-100 sm:min-h-[30px] sm:min-w-[30px]"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Prompt Preview */}
      {hasPrompt && (
        <div>
          {!headerText && (
            <button
              type="button"
              aria-expanded={previewOpen}
              onClick={() => setPreviewOpen((v) => !v)}
              className={`inline-flex min-h-[44px] touch-manipulation items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-semibold text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:px-2 ${
                compact
                  ? 'sm:min-h-[24px] wide:min-h-[28px]'
                  : 'sm:min-h-[32px]'
              }`}
            >
              <span>{previewOpen ? `收起${label}` : `预览${label}`}</span>
              <ChevronDown
                aria-hidden="true"
                className={`h-3.5 w-3.5 transition-transform ${
                  previewOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          {previewOpen && (
            <pre
              data-v13-fold="open"
              className="tactile-well v13-spatial-fold mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 font-mono text-[11px] leading-relaxed text-ink-2"
            >
              {prompt}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
