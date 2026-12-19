'use client';

import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  MinusCircle,
} from 'lucide-react';
import type { SyncChannel, SyncStatus } from '@/types/compound';
import { isValidHttpUrl } from './ui-meta';

const CHANNEL_LABELS: Record<SyncChannel, string> = {
  notion: 'Notion',
  sheets: 'Sheets',
  docs: 'Docs',
  n8n: 'n8n',
};

interface SyncStatusBadgesProps {
  syncStatus: SyncStatus;
  /** 默认展示核心三路（Notion / Sheets / Docs），开启 includeN8n 可同时显示 n8n */
  includeN8n?: boolean;
  /** compact 用于内联条（如快记/章节打卡后），detailed 用于弹窗结果页 */
  variant?: 'compact' | 'detailed';
}

export function SyncStatusBadges({
  syncStatus,
  includeN8n = false,
  variant = 'compact',
}: SyncStatusBadgesProps) {
  const channels: SyncChannel[] = includeN8n
    ? ['notion', 'sheets', 'docs', 'n8n']
    : ['notion', 'sheets', 'docs'];

  if (variant === 'detailed') {
    return (
      <div
        className={`grid grid-cols-2 gap-2 ${
          includeN8n ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        }`}
      >
        {channels.map((ch) => {
          const item = syncStatus[ch];
          const isOk = item.status === 'ok';
          const isErr = item.status === 'error';
          const hasLink = item.ref ? isValidHttpUrl(item.ref) : false;

          return (
            <div
              key={ch}
              title={item.error ?? item.ref ?? undefined}
              className={`flex flex-col gap-1 rounded-xl border p-2.5 ${
                isOk
                  ? 'border-[#34d399]/25 bg-[#34d399]/[0.06]'
                  : isErr
                    ? 'border-[#f87171]/30 bg-[#f87171]/[0.08]'
                    : 'border-white/[0.07] bg-[#0e1014]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-medium text-[#f2f3f5]">
                  {CHANNEL_LABELS[ch]}
                </span>
                {isOk ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#34d399]" />
                ) : isErr ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#fca5a5]" />
                ) : (
                  <MinusCircle className="h-3.5 w-3.5 text-[#8e95a2]" />
                )}
              </div>
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`truncate text-[11px] ${
                    isOk
                      ? 'text-[#6ee7b7]'
                      : isErr
                        ? 'text-[#fca5a5]'
                        : 'text-[#8e95a2]'
                  }`}
                >
                  {isOk
                    ? '已同步 ✅'
                    : isErr
                      ? `⚠️ ${item.error || '同步失败'}`
                      : item.error || '未配置'}
                </span>
                {hasLink && item.ref && (
                  <a
                    href={item.ref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-[#9aa0ad] hover:text-[#f2f3f5]"
                    aria-label={`打开 ${CHANNEL_LABELS[ch]} 链接`}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {channels.map((ch) => {
        const item = syncStatus[ch];
        const isOk = item.status === 'ok';
        const isErr = item.status === 'error';
        const hasLink = item.ref ? isValidHttpUrl(item.ref) : false;

        const badgeClass = isOk
          ? 'border-[#34d399]/30 bg-[#34d399]/10 text-[#6ee7b7]'
          : isErr
            ? 'border-[#f87171]/35 bg-[#f87171]/12 text-[#fca5a5]'
            : 'border-white/[0.08] bg-white/[0.03] text-[#8e95a2]';

        const statusLabel = isOk
          ? '✅'
          : isErr
            ? `⚠️ ${item.error || '失败'}`
            : '未配置';

        const content = (
          <>
            <span className="font-medium text-[#f2f3f5]">
              {CHANNEL_LABELS[ch]}
            </span>
            <span className="max-w-[160px] truncate">{statusLabel}</span>
            {hasLink && <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-80" />}
          </>
        );

        if (hasLink && item.ref) {
          return (
            <a
              key={ch}
              href={item.ref}
              target="_blank"
              rel="noopener noreferrer"
              title={item.error ?? item.ref}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition hover:brightness-110 ${badgeClass}`}
            >
              {content}
            </a>
          );
        }

        return (
          <span
            key={ch}
            title={item.error ?? undefined}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${badgeClass}`}
          >
            {content}
          </span>
        );
      })}
    </div>
  );
}
