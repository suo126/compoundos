'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Database,
  ExternalLink,
  FileText,
  MinusCircle,
  RotateCcw,
  Table2,
  Webhook,
} from 'lucide-react';
import type {
  SyncChannel,
  SyncChannelResult,
  SyncStatus,
} from '@/types/compound';
import { copyTextToClipboard, isValidHttpUrl } from './ui-meta';

// ============================================================================
// Channel Metadata & Helpers
// ============================================================================

interface ChannelMeta {
  toolName: string;
  label: string;
  runningSummary: string;
  okSummary: string;
  skippedSummary: string;
  envHint: string;
}

const CHANNEL_META: Record<SyncChannel, ChannelMeta> = {
  notion: {
    toolName: 'sync→notion',
    label: 'Notion',
    runningSummary: '写入知识卡片与盲盒属性',
    okSummary: '知识卡片已归档',
    skippedSummary: '未配置服务端凭据',
    envHint:
      '排查建议：确认 NOTION_TOKEN 与 NOTION_DATABASE_ID 已配置，且 Integration 已授权目标数据库；主库数据已安全入账。',
  },
  sheets: {
    toolName: 'sync→sheets',
    label: 'Sheets',
    runningSummary: '追加结构化流水记录',
    okSummary: '流水账行已追加',
    skippedSummary: '未配置服务端凭据',
    envHint:
      '排查建议：确认 GOOGLE_CLIENT_EMAIL、GOOGLE_PRIVATE_KEY 与 GOOGLE_SHEET_ID 有效，且服务账号具备表格写入权限。',
  },
  docs: {
    toolName: 'sync→docs',
    label: 'Docs',
    runningSummary: '归档月度完整复盘',
    okSummary: '月度复盘已追加',
    skippedSummary: '未配置服务端凭据',
    envHint:
      '排查建议：确认 GOOGLE_DOCS_FOLDER_ID 与服务账号 Drive 文件夹权限；修复后下次结账会自动恢复归档。',
  },
  n8n: {
    toolName: 'sync→n8n',
    label: 'n8n',
    runningSummary: '派发异步旁路 Webhook',
    okSummary: '旁路 Webhook 已派发',
    skippedSummary: '未配置旁路地址',
    envHint:
      '排查建议：确认 N8N_WEBHOOK_URL 可达（5s 非阻塞旁路，异常不影响主库入账）。',
  },
};

const EIGHT_RAYS = Array.from({ length: 8 }, (_, index) => index);

export const CHECKOUT_THINKING_STAGES = [
  '解析 JSON',
  '写入 Supabase',
  '同步外部知识库',
] as const;

export function formatSyncDuration(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  if (safeMs < 1000) return `${safeMs}ms`;
  if (safeMs < 60_000) return `${(safeMs / 1000).toFixed(1)}s`;
  const minutes = Math.floor(safeMs / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function formatElapsedSeconds(ms: number): string {
  const safeMs = Math.max(0, ms);
  if (safeMs < 60_000) return `${(safeMs / 1000).toFixed(1)}s`;
  const minutes = Math.floor(safeMs / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/**
 * Hydration- & React-19-safe ticking elapsed timer.
 * Never invokes Date.now() during render or setState synchronously in an effect.
 */
export function useLiveElapsedMs(
  active: boolean,
  startedAt?: number,
): number {
  const [now, setNow] = useState<number>(() => startedAt ?? 0);

  useEffect(() => {
    if (!active || !startedAt) return;
    const intervalId = window.setInterval(() => {
      setNow(Date.now());
    }, 100);
    return () => window.clearInterval(intervalId);
  }, [active, startedAt]);

  if (!active || !startedAt) return 0;
  return Math.max(0, now - startedAt);
}

function ChannelIcon({ channel }: { channel: SyncChannel }) {
  switch (channel) {
    case 'notion':
      return <Database className="h-3 w-3" aria-hidden="true" />;
    case 'sheets':
      return <Table2 className="h-3 w-3" aria-hidden="true" />;
    case 'docs':
      return <FileText className="h-3 w-3" aria-hidden="true" />;
    case 'n8n':
      return <Webhook className="h-3 w-3" aria-hidden="true" />;
  }
}

function EightRaySpinner({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`sync-ray-spinner shrink-0 ${className}`}
      aria-hidden="true"
    >
      {EIGHT_RAYS.map((i) => (
        <line
          key={i}
          x1="8"
          y1="2.25"
          x2="8"
          y2="4.75"
          transform={`rotate(${i * 45} 8 8)`}
          style={{ animationDelay: `${(i - 8) * 100}ms` }}
        />
      ))}
    </svg>
  );
}

function ArcSpinner({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={`sync-arc-spinner shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r="5.5"
        stroke="currentColor"
        strokeWidth="1.6"
        opacity="0.22"
      />
      <path
        d="M8 2.5A5.5 5.5 0 0 1 13.5 8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AnimatedCheckIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path
        d="M3.4 8.3 6.5 11.4 12.6 4.9"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        className="sync-check-path"
      />
    </svg>
  );
}

// ============================================================================
// SyncThinkingLoader — Checkout Submit Stage Bar
// ============================================================================

export interface SyncThinkingLoaderProps {
  /** Active submission state */
  running: boolean;
  /** Epoch ms when submission started */
  startedAt?: number;
  /** Final elapsed ms once finished (when running is false) */
  elapsedMs?: number | null;
  /** Stages shown along the pipeline */
  stages?: readonly string[];
  /** Compact settled pill mode for post-submit result header */
  settled?: boolean;
}

export function SyncThinkingLoader({
  running,
  startedAt,
  elapsedMs = null,
  stages = CHECKOUT_THINKING_STAGES,
  settled = false,
}: SyncThinkingLoaderProps) {
  const liveMs = useLiveElapsedMs(running, startedAt);
  const effectiveMs = running ? liveMs : (elapsedMs ?? 0);

  if (settled && !running) {
    return (
      <div
        role="status"
        className="inline-flex items-center gap-2 rounded-full border border-[#34d399]/25 bg-[#1c1e22] px-2.5 py-1 text-[11px] text-[#bcc2ce]"
      >
        <AnimatedCheckIcon className="h-3.5 w-3.5 text-[#34d399]" />
        <span className="font-medium text-[#f2f3f5]">结算链路已完成</span>
        {effectiveMs > 0 && (
          <span className="font-mono text-[10.5px] tabular-nums text-[#8e95a2]">
            {formatSyncDuration(effectiveMs)}
          </span>
        )}
      </div>
    );
  }

  // Advance across 3 stages cleanly based on live request duration
  const activeStageIndex =
    effectiveMs < 320 ? 0 : effectiveMs < 900 ? 1 : Math.min(2, stages.length - 1);
  const currentStageLabel = stages[activeStageIndex] ?? stages[0];

  return (
    <div
      role="status"
      aria-label="结账执行进度"
      className="rounded-xl border border-white/[0.08] bg-[#1c1e22] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      {/* Top Bar: 8-ray instrument spinner + active shimmering stage + live timer */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <EightRaySpinner className="h-3.5 w-3.5 text-[#e5b15c]" />
          <span
            key={currentStageLabel}
            aria-live="polite"
            data-text={currentStageLabel}
            className="sync-stage-enter sync-shimmer-text truncate text-xs font-medium text-[#f2f3f5]"
          >
            {currentStageLabel}
          </span>
        </div>

        <span
          aria-hidden="true"
          className="shrink-0 rounded-md border border-white/[0.08] bg-[#141518] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#e5b15c]"
        >
          {formatElapsedSeconds(effectiveMs)}
        </span>
      </div>

      {/* Horizontal 3-Stage Stepper: 解析 JSON → 写入 Supabase → 同步外部知识库 */}
      <ol className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
        {stages.map((stage, idx) => {
          const isDone = idx < activeStageIndex;
          const isActive = idx === activeStageIndex;

          return (
            <li key={stage} className="inline-flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
                  isActive
                    ? 'border-[#d99b43]/40 bg-[#d99b43]/[0.11] font-medium text-[#f2f3f5]'
                    : isDone
                      ? 'border-[#34d399]/25 bg-[#34d399]/[0.07] text-[#bcc2ce]'
                      : 'border-white/[0.06] bg-[#141518] text-[#8e95a2]'
                }`}
              >
                {isDone ? (
                  <AnimatedCheckIcon className="h-3 w-3 text-[#34d399]" />
                ) : isActive ? (
                  <span
                    aria-hidden="true"
                    className="live-pulse-dot h-1.5 w-1.5 rounded-full bg-[#e5b15c] text-[#d99b43]"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-white/20"
                  />
                )}
                <span>{stage}</span>
              </span>

              {idx < stages.length - 1 && (
                <span
                  aria-hidden="true"
                  className="font-mono text-[10px] text-[#8e95a2]/70"
                >
                  →
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ============================================================================
// ToolCallCard — Single-Line Channel Sync Row
// ============================================================================

export type ToolCallRowStatus = 'running' | 'ok' | 'error' | 'skipped';

export interface ToolCallCardProps {
  channel: SyncChannel;
  status: ToolCallRowStatus;
  error?: string | null;
  reference?: string | null;
  startedAt?: number;
  durationMs?: number | null;
  defaultOpen?: boolean;
  onRetry?: () => void;
}

export function ToolCallCard({
  channel,
  status,
  error,
  reference,
  startedAt,
  durationMs = null,
  defaultOpen = false,
  onRetry,
}: ToolCallCardProps) {
  const detailsId = useId();
  const meta = CHANNEL_META[channel];
  const [overrideOpen, setOverrideOpen] = useState<boolean | null>(null);
  const [copiedDetail, setCopiedDetail] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const liveMs = useLiveElapsedMs(status === 'running', startedAt);
  const hasValidUrl = reference ? isValidHttpUrl(reference) : false;

  const isExpandable =
    status === 'error' ||
    status === 'skipped' ||
    Boolean(reference);
  const isOpen =
    isExpandable && (overrideOpen ?? (defaultOpen || status === 'error'));

  const summaryText =
    status === 'running'
      ? meta.runningSummary
      : status === 'ok'
        ? meta.okSummary
        : status === 'error'
          ? error || '同步失败'
          : error || meta.skippedSummary;

  async function handleCopyText(text: string) {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedDetail(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedDetail(false), 1500);
    }
  }

  const rowMainContent = (
    <>
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border ${
          status === 'error'
            ? 'border-[#f87171]/30 bg-[#f87171]/10 text-[#f87171]'
            : status === 'running'
              ? 'border-[#d99b43]/30 bg-[#d99b43]/10 text-[#e5b15c]'
              : status === 'ok'
                ? 'border-[#34d399]/25 bg-[#34d399]/10 text-[#34d399]'
                : 'border-white/[0.08] bg-[#1c1e22] text-[#9aa0ad]'
        }`}
      >
        <ChannelIcon channel={channel} />
      </span>

      <span className="shrink-0 font-mono text-[12px] font-medium tabular-nums text-[#f2f3f5]">
        {meta.toolName}
      </span>

      <span
        className={`hidden min-w-0 flex-1 truncate text-[11px] sm:inline ${
          status === 'error' ? 'text-[#fca5a5]' : 'text-[#8e95a2]'
        }`}
      >
        {summaryText}
      </span>

      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {status === 'running' && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[#e5b15c]">
            <ArcSpinner className="h-3 w-3 text-[#d99b43]" />
            <span>{formatSyncDuration(liveMs)}</span>
          </span>
        )}

        {status === 'ok' && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#34d399]">
            <AnimatedCheckIcon className="h-3.5 w-3.5 text-[#34d399]" />
            <span>已同步</span>
            {durationMs !== null && durationMs > 0 && (
              <span className="font-mono text-[10.5px] font-normal tabular-nums text-[#8e95a2]">
                {formatSyncDuration(durationMs)}
              </span>
            )}
          </span>
        )}

        {status === 'skipped' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[#8e95a2]">
            <MinusCircle className="h-3 w-3" aria-hidden="true" />
            <span>未配置</span>
          </span>
        )}

        {status === 'error' && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#f87171]">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>异常</span>
          </span>
        )}

        {isExpandable && (
          <ChevronDown
            className={`h-3.5 w-3.5 text-[#8e95a2] transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        )}
      </span>
    </>
  );

  return (
    <div
      data-status={status}
      className={`overflow-hidden rounded-lg border transition-colors ${
        status === 'error'
          ? 'border-[#f87171]/30 bg-[#141518]'
          : status === 'running'
            ? 'border-[#d99b43]/30 bg-[#141518]'
            : 'border-white/[0.08] bg-[#141518]'
      }`}
    >
      {/* Single-line header row (fixed compact height prevents layout shift) */}
      <div className="flex min-h-[38px] items-center">
        {isExpandable ? (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={detailsId}
            onClick={() => setOverrideOpen(!isOpen)}
            className="flex min-h-[38px] min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.03]"
          >
            {rowMainContent}
          </button>
        ) : (
          <div className="flex min-h-[38px] min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5">
            {rowMainContent}
          </div>
        )}

        {hasValidUrl && reference && (
          <a
            href={reference}
            target="_blank"
            rel="noopener noreferrer"
            title={`打开 ${meta.label} 外部链接`}
            aria-label={`打开 ${meta.label} 外部链接`}
            className="mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#9aa0ad] transition-colors hover:bg-white/[0.06] hover:text-[#f2f3f5]"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      {/* Collapsible Detail / Error & Retry Hint Drawer */}
      {isExpandable && (
        <div
          id={detailsId}
          data-open={isOpen ? 'true' : 'false'}
          className="sync-accordion"
          inert={!isOpen}
        >
          <div className="sync-accordion-inner">
            {status === 'error' ? (
              <div className="space-y-2 border-t border-[#f87171]/20 bg-[#f87171]/[0.06] px-3 py-2.5 text-[11px]">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 break-all font-mono text-[11px] leading-relaxed text-[#fca5a5]">
                    {error || `${meta.label} 通道返回未知错误`}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(error || `${meta.toolName} failed`)
                    }
                    title="复制错误详情"
                    aria-label="复制错误详情"
                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-[#1c1e22] px-2 text-[10.5px] text-[#bcc2ce] transition-colors hover:text-[#f2f3f5]"
                  >
                    {copiedDetail ? (
                      <>
                        <Check className="h-3 w-3 text-[#34d399]" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>复制</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[#bcc2ce]">
                  <p className="leading-relaxed">{meta.envHint}</p>
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-white/[0.1] bg-[#1c1e22] px-2 text-[11px] font-medium text-[#f2f3f5] transition-colors hover:bg-white/[0.08]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>重试</span>
                    </button>
                  )}
                </div>
              </div>
            ) : status === 'skipped' ? (
              <div className="border-t border-white/[0.06] bg-[#1c1e22]/55 px-3 py-2 text-[11px] text-[#8e95a2]">
                <p className="font-mono text-[10.5px] text-[#9aa0ad]">
                  {error || meta.skippedSummary}
                </p>
                <p className="mt-1 leading-relaxed">{meta.envHint}</p>
              </div>
            ) : reference ? (
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-[#1c1e22]/55 px-3 py-2 text-[11px]">
                <span className="min-w-0 truncate font-mono text-[10.5px] text-[#9aa0ad]">
                  {reference}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyText(reference)}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-[#141518] px-2 text-[10.5px] text-[#bcc2ce] transition-colors hover:text-[#f2f3f5]"
                >
                  {copiedDetail ? (
                    <>
                      <Check className="h-3 w-3 text-[#34d399]" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制引用</span>
                    </>
                  )}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// ToolCallGroup — Collapsible Group Header + Rows Container
// ============================================================================

export interface ToolCallGroupProps {
  title: string;
  secondaryTag?: string | null;
  secondaryTone?: 'muted' | 'error';
  state: 'running' | 'ok' | 'partial' | 'error' | 'idle';
  channels: readonly SyncChannel[];
  durationMs?: number | null;
  startedAt?: number;
  open: boolean;
  onToggle: () => void;
  compact?: boolean;
  children: ReactNode;
}

export function ToolCallGroup({
  title,
  secondaryTag,
  secondaryTone = 'muted',
  state,
  channels,
  durationMs = null,
  startedAt,
  open,
  onToggle,
  compact = false,
  children,
}: ToolCallGroupProps) {
  const listId = useId();
  const liveMs = useLiveElapsedMs(state === 'running', startedAt);
  const shownMs = state === 'running' ? liveMs : durationMs;

  return (
    <div
      className={`overflow-hidden rounded-xl border border-white/[0.08] bg-[#141518] ${
        compact && !open ? 'w-auto max-w-full' : 'w-full'
      }`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
        className={`flex w-full items-center justify-between gap-2.5 text-left transition-colors hover:bg-white/[0.03] ${
          compact ? 'min-h-[34px] px-2.5 py-1.5' : 'min-h-[40px] bg-[#1c1e22]/70 px-3 py-2'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {/* Leading status glyph */}
          {state === 'running' ? (
            <ArcSpinner className="h-3.5 w-3.5 text-[#d99b43]" />
          ) : state === 'ok' ? (
            <AnimatedCheckIcon className="h-3.5 w-3.5 text-[#34d399]" />
          ) : state === 'error' || state === 'partial' ? (
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0 text-[#f87171]"
              aria-hidden="true"
            />
          ) : (
            <MinusCircle
              className="h-3.5 w-3.5 shrink-0 text-[#8e95a2]"
              aria-hidden="true"
            />
          )}

          {/* Stacked micro channel icon tiles (affectUI ToolCallGroup signature) */}
          {!compact && (
            <span className="hidden items-center sm:flex" aria-hidden="true">
              {channels.map((ch, idx) => (
                <span
                  key={ch}
                  className={`flex h-5 w-5 items-center justify-center rounded-[5px] border border-white/[0.09] bg-[#141518] text-[#9aa0ad] ring-2 ring-[#1c1e22] ${
                    idx > 0 ? '-ml-1.5' : ''
                  }`}
                >
                  <ChannelIcon channel={ch} />
                </span>
              ))}
            </span>
          )}

          {/* Title + optional secondary badge */}
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span
              data-text={title}
              className={`truncate text-xs font-medium text-[#f2f3f5] ${
                state === 'running' ? 'sync-shimmer-text' : ''
              }`}
            >
              {title}
            </span>
            {secondaryTag && (
              <span
                className={`shrink-0 text-[11px] font-medium ${
                  secondaryTone === 'error'
                    ? 'text-[#f87171]'
                    : 'text-[#8e95a2]'
                }`}
              >
                {secondaryTag}
              </span>
            )}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {shownMs !== null && shownMs > 0 && (
            <span
              className={`font-mono text-[11px] tabular-nums ${
                state === 'running' ? 'text-[#e5b15c]' : 'text-[#8e95a2]'
              }`}
            >
              {formatSyncDuration(shownMs)}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 text-[#8e95a2] transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </span>
      </button>

      {/* Collapsible single-line ToolCallCard rows */}
      <div
        id={listId}
        data-open={open ? 'true' : 'false'}
        className="sync-accordion"
        inert={!open}
      >
        <div className="sync-accordion-inner">
          <div className="space-y-1.5 border-t border-white/[0.07] p-2">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// SyncStatusBadges — Drop-in Collapsible ToolCallGroup for All Callers
// ============================================================================

export interface SyncStatusBadgesProps {
  syncStatus?: SyncStatus | null;
  /** 默认展示核心三路（Notion / Sheets / Docs），开启 includeN8n 可同时显示 n8n */
  includeN8n?: boolean;
  /** compact 用于内联条（如快记/章节打卡后），detailed 用于弹窗结果页 */
  variant?: 'compact' | 'detailed';
  /** 是否处于实时同步运行态（显示旋转器与实时计时） */
  isRunning?: boolean;
  /** 运行态开始时间戳（ms） */
  startedAt?: number;
  /** 同步总耗时（ms） */
  durationMs?: number | null;
  /** 自定义分组默认展开状态 */
  defaultOpen?: boolean;
  /** 可选错误通道重试回调 */
  onRetryChannel?: (channel: SyncChannel) => void;
}

export function SyncStatusBadges({
  syncStatus,
  includeN8n = false,
  variant = 'compact',
  isRunning = false,
  startedAt,
  durationMs = null,
  defaultOpen,
  onRetryChannel,
}: SyncStatusBadgesProps) {
  const channels: SyncChannel[] = includeN8n
    ? ['notion', 'sheets', 'docs', 'n8n']
    : ['notion', 'sheets', 'docs'];

  const isCompact = variant === 'compact';
  const [open, setOpen] = useState<boolean>(
    defaultOpen ?? (isCompact ? false : true),
  );

  // Compute group header summary honestly from real channel results
  let groupTitle: string;
  let secondaryTag: string | null = null;
  let secondaryTone: 'muted' | 'error' = 'muted';
  let groupState: 'running' | 'ok' | 'partial' | 'error' | 'idle';

  if (isRunning || !syncStatus) {
    groupTitle = `外部同步 · 并发执行中 (${channels.length} 通道)`;
    groupState = 'running';
  } else {
    const items = channels.map((ch) => syncStatus[ch]);
    const okCount = items.filter((item) => item.status === 'ok').length;
    const errorCount = items.filter((item) => item.status === 'error').length;
    const skippedCount = items.filter((item) => item.status === 'skipped').length;
    const activeCount = channels.length - skippedCount;

    if (activeCount === 0) {
      groupTitle = `外部同步 · ${skippedCount} 通道未配置`;
      groupState = 'idle';
    } else if (errorCount === 0) {
      groupTitle = `外部同步 · ${okCount}/${activeCount} 已完成`;
      if (skippedCount > 0) {
        secondaryTag = `· ${skippedCount} 未配置`;
        secondaryTone = 'muted';
      }
      groupState = 'ok';
    } else if (okCount > 0) {
      groupTitle = `外部同步 · ${okCount}/${activeCount} 已完成`;
      secondaryTag = `· ${errorCount} 异常`;
      secondaryTone = 'error';
      groupState = 'partial';
    } else {
      groupTitle = `外部同步 · ${errorCount}/${activeCount} 同步异常`;
      groupState = 'error';
    }
  }

  return (
    <div className={isCompact && open ? 'w-full' : isCompact ? 'max-w-full' : 'w-full'}>
      <ToolCallGroup
        title={groupTitle}
        secondaryTag={secondaryTag}
        secondaryTone={secondaryTone}
        state={groupState}
        channels={channels}
        durationMs={durationMs}
        startedAt={startedAt}
        open={open}
        onToggle={() => setOpen((prev) => !prev)}
        compact={isCompact}
      >
        {channels.map((ch) => {
          const item: SyncChannelResult | undefined = syncStatus?.[ch];
          const rowStatus: ToolCallRowStatus =
            isRunning || !item ? 'running' : item.status;

          return (
            <ToolCallCard
              key={ch}
              channel={ch}
              status={rowStatus}
              error={item?.error}
              reference={item?.ref}
              startedAt={startedAt}
              durationMs={rowStatus === 'ok' ? durationMs : null}
              onRetry={
                onRetryChannel && rowStatus === 'error'
                  ? () => onRetryChannel(ch)
                  : undefined
              }
            />
          );
        })}
      </ToolCallGroup>
    </div>
  );
}
