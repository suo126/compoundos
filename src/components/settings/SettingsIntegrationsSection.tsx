'use client';

import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  MinusCircle,
  RefreshCw,
} from 'lucide-react';
import type { SyncChannel, SystemDiagnostics } from '@/types/compound';
import { INTEGRATION_CHANNELS, type ChannelBadge } from './constants';
import { SyncOutboxManager } from './SyncOutboxManager';

export interface SettingsIntegrationsSectionProps {
  diagnostics: SystemDiagnostics | null;
  probing: boolean;
  copiedEnvKey: string | null;
  resolveChannelBadge: (id: 'supabase' | SyncChannel) => ChannelBadge;
  onProbe: () => void;
  onCopyEnvKeys: (envKeys: string) => Promise<void>;
  onUnauthorized?: () => void;
  onNotify?: (payload: {
    message: string;
    tone?: 'success' | 'info' | 'error';
  }) => void;
  onSyncResolved?: () => void;
}

export function SettingsIntegrationsSection({
  diagnostics,
  probing,
  copiedEnvKey,
  resolveChannelBadge,
  onProbe,
  onCopyEnvKeys,
  onUnauthorized,
  onNotify,
  onSyncResolved,
}: SettingsIntegrationsSectionProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink">
            数据底座与四路同步健康诊断
          </h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            实时检测服务端环境变量配置与最近一次结账多写状态
          </p>
        </div>

        <button
          type="button"
          disabled={probing}
          onClick={onProbe}
          className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-mint-ink ${
              probing ? 'animate-spin' : ''
            }`}
          />
          <span>{probing ? '检测中…' : '重新检测'}</span>
        </button>
      </div>

      <div className="tactile-well divide-y divide-hairline rounded-2xl px-4">
        {INTEGRATION_CHANNELS.map((ch) => {
          const badge = resolveChannelBadge(ch.id);
          const isCopied = copiedEnvKey === ch.envKeys;

          return (
            <div key={ch.id} className="py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink">{ch.name}</span>

                {badge.tone === 'ok' ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-mint-accent/35 bg-mint-accent/14 px-2 py-0.5 text-[11px] font-semibold text-mint-ink">
                    <CheckCircle2 className="h-3 w-3 text-mint-ink" />
                    <span>{badge.label}</span>
                  </span>
                ) : badge.tone === 'warn' ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-accent/35 bg-amber-accent/14 px-2 py-0.5 text-[11px] font-semibold text-amber-ink">
                    <AlertCircle className="h-3 w-3 text-amber-ink" />
                    <span>{badge.label}</span>
                  </span>
                ) : badge.tone === 'err' ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-coral-accent/35 bg-coral-accent/14 px-2 py-0.5 text-[11px] font-semibold text-coral-ink">
                    <AlertCircle className="h-3 w-3 text-coral-ink" />
                    <span>{badge.label}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-ink-muted">
                    <MinusCircle className="h-3 w-3" />
                    <span>{badge.label}</span>
                  </span>
                )}
              </div>

              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                {ch.desc}
              </p>

              {badge.detail && (
                <p className="mt-1 break-all text-[11px] text-amber-ink">
                  {badge.detail}
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <code className="break-all rounded bg-surface px-2 py-1 font-mono text-[10.5px] text-ink-muted">
                  {ch.envKeys}
                </code>
                <button
                  type="button"
                  onClick={() => void onCopyEnvKeys(ch.envKeys)}
                  className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-[11px] sm:min-h-0 sm:h-7"
                >
                  {isCopied ? (
                    <>
                      <Check className="h-3 w-3 text-mint-ink" />
                      <span className="text-mint-ink">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>复制变量名</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {diagnostics && (
        <div className="tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs text-ink-2">
          <span>时间与日历结算口径</span>
          <span className="font-mono text-[11px] text-ink-muted">
            展示 {diagnostics.display_timezone} · 服务端{' '}
            {diagnostics.server_timezone}
          </span>
        </div>
      )}

      {/* P0-08: 同步死信与本机离线失败箱统一管理区 */}
      <SyncOutboxManager
        onUnauthorized={onUnauthorized}
        onNotify={onNotify}
        onSyncResolved={onSyncResolved}
      />
    </div>
  );
}
