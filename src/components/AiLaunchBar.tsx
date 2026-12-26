'use client';

import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  ExternalLink,
} from 'lucide-react';
import type { AiProviderId, Pillar } from '@/types/compound';
import { resolveOrderedAiProviders } from '@/lib/ai-launch';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { copyTextToClipboard } from '@/components/ui-meta';

interface AiLaunchBarProps {
  prompt: string;
  pillar: Pillar;
  /** 提示词简短标题，用于预览与无障碍提示 */
  label?: string;
  /** 点击「粘回 JSON 一键结账入库」的回调 */
  onOpenCheckout?: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onToast?: (msg: string, xp?: number) => void;
  compact?: boolean;
  defaultPreviewOpen?: boolean;
  checkoutLabel?: string;
}

/**
 * CompoundOS V8 — 可复用多 AI 一键直达器
 *
 * Safari / iOS 弹窗防拦截铁律：
 * 必须在点击事件同步栈内先执行 `window.open(...)`，再异步写入剪贴板。
 */
export function AiLaunchBar({
  prompt,
  pillar,
  label = 'AI 拷问提示词',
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

  const hasPrompt = prompt.trim().length > 0;

  async function handleLaunchProvider(provider: (typeof providers)[number]) {
    if (!hasPrompt) return;
    // Open synchronously inside the click gesture so Safari/iOS won't block the popup
    const opened = window.open(provider.url, '_blank', 'noopener,noreferrer');
    const copied = await copyTextToClipboard(prompt);
    setLastLaunched(provider.id);
    window.setTimeout(() => {
      setLastLaunched((cur) => (cur === provider.id ? null : cur));
    }, 2800);

    if (!opened) {
      onToast?.(
        copied
          ? `提示词已复制（浏览器拦截了新标签页，请手动打开 ${provider.name} 粘贴）`
          : `弹窗被拦截，请展开「${label}」手动复制`,
      );
      return;
    }
    onToast?.(
      copied
        ? `已复制提示词并打开 ${provider.name}，直接粘贴开始对话`
        : `已打开 ${provider.name}，请展开提示词手动复制`,
    );
  }

  async function handleCopyOnly() {
    if (!hasPrompt) return;
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedOnly(true);
      window.setTimeout(() => setCopiedOnly(false), 2000);
      onToast?.(`已复制「${label}」`);
    } else {
      onToast?.('复制失败，请检查剪贴板权限');
    }
  }

  return (
    <div className="space-y-2.5">
      {/* Multi-AI Provider Launch Buttons */}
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
              className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-b-2 border-b-black/45 px-3 text-xs font-bold transition active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[36px] ${
                isJustLaunched
                  ? 'border-[#2dd4a8]/60 bg-[#2dd4a8]/18 text-[#8df5d8]'
                  : provider.buttonClass
              }`}
            >
              {isJustLaunched ? (
                <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.6]" />
              ) : (
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${provider.accentDot}`}
                />
              )}
              <span>
                {isJustLaunched ? `已开 ${provider.shortName}` : provider.shortName}
              </span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
            </button>
          );
        })}

        <button
          type="button"
          disabled={!hasPrompt}
          onClick={() => void handleCopyOnly()}
          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs disabled:opacity-45 sm:min-h-[36px]"
        >
          {copiedOnly ? (
            <Check className="h-3.5 w-3.5 text-[#3de0b6]" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-[#c4cbe0]" />
          )}
          <span>{copiedOnly ? '已复制' : '仅复制'}</span>
        </button>

        {onOpenCheckout && (
          <button
            type="button"
            onClick={() => onOpenCheckout(pillar, undefined, 'gemini_json')}
            className="btn-mango inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-extrabold sm:min-h-[36px]"
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
            <span>{checkoutLabel}</span>
          </button>
        )}
      </div>

      {/* Collapsible Prompt Preview */}
      {hasPrompt && (
        <div>
          <button
            type="button"
            aria-expanded={previewOpen}
            onClick={() => setPreviewOpen((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-[11.5px] font-semibold text-[#98a2be] transition hover:bg-white/[0.04] hover:text-[#f7f8fc]"
          >
            <span>{previewOpen ? `收起${label}` : `预览${label}`}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${
                previewOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {previewOpen && (
            <pre className="tactile-well mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
              {prompt}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
