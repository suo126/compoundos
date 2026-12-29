'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  MinusCircle,
  RefreshCw,
} from 'lucide-react';
import type { SyncChannel, SystemDiagnostics, ToastTone } from '@/types/compound';
import { INTEGRATION_CHANNELS, type ChannelBadge } from './constants';
import { SyncOutboxManager } from './SyncOutboxManager';

interface AiStatusUsage {
  remaining: number | null;
  daily_limit: number | null;
  used: number | null;
  rpm_limit: number | null;
  reset_at: string | null;
  today_requests: number | null;
  today_tokens: number | null;
}

interface AiStatusResponse {
  ok: true;
  configured: boolean;
  provider_label: string;
  model_fast: string;
  model_reasoning: string;
  fallback_models: string[];
  usage: AiStatusUsage | null;
}

function formatBeijingHHMM(isoStr: string | null): string {
  if (!isoStr) return '--:--';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return '--:--';
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dt);
    return formatted.startsWith('24:') ? `00:${formatted.slice(3)}` : formatted;
  } catch {
    return '--:--';
  }
}

function formatNumberCompact(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
}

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
    tone?: ToastTone;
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
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [aiStatusLoading, setAiStatusLoading] = useState(true);

  const fetchAiStatus = useCallback(async () => {
    setAiStatusLoading(true);
    try {
      const res = await fetch('/api/ai/status', { cache: 'no-store' });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as AiStatusResponse | null;
      if (res.ok && data && data.ok) {
        setAiStatus(data);
      } else {
        setAiStatus(null);
      }
    } catch {
      setAiStatus(null);
    } finally {
      setAiStatusLoading(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ai/status', { cache: 'no-store' })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) {
          onUnauthorized?.();
          return;
        }
        const data = (await res.json().catch(() => null)) as AiStatusResponse | null;
        if (!cancelled) {
          setAiStatus(res.ok && data && data.ok ? data : null);
        }
      })
      .catch(() => {
        if (!cancelled) setAiStatus(null);
      })
      .finally(() => {
        if (!cancelled) setAiStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onUnauthorized]);

  function handleProbeAll() {
    onProbe();
    void fetchAiStatus();
  }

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
          disabled={probing || aiStatusLoading}
          onClick={handleProbeAll}
          className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-mint-ink ${
              probing || aiStatusLoading ? 'animate-spin' : ''
            }`}
          />
          <span>{probing || aiStatusLoading ? '检测中…' : '重新检测'}</span>
        </button>
      </div>

      {/* 服务端 AI 网关状态卡 */}
      <div className="tactile-well space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Cpu className="h-4 w-4 shrink-0 text-mint-ink" />
            <span className="text-xs font-bold text-ink">服务端 AI 网关</span>
            {aiStatus?.provider_label && (
              <span className="truncate rounded-md bg-surface px-2 py-0.5 text-[11px] text-ink-muted">
                {aiStatus.provider_label}
              </span>
            )}
          </div>

          {aiStatusLoading && !aiStatus ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-ink-muted">
              <MinusCircle className="h-3 w-3" />
              <span>检测中…</span>
            </span>
          ) : aiStatus?.configured ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-mint-accent/35 bg-mint-accent/14 px-2 py-0.5 text-[11px] font-semibold text-mint-ink">
              <CheckCircle2 className="h-3 w-3 text-mint-ink" />
              <span>已连通</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-accent/35 bg-amber-accent/14 px-2 py-0.5 text-[11px] font-semibold text-amber-ink">
              <AlertCircle className="h-3 w-3 text-amber-ink" />
              <span>未配置</span>
            </span>
          )}
        </div>

        {!aiStatusLoading && aiStatus && !aiStatus.configured && (
          <p className="text-xs leading-relaxed text-amber-ink">
            服务端尚未配置 AI Key，仍可手动记录
          </p>
        )}

        <div className="space-y-2 border-t border-hairline pt-3 text-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-ink-muted">主力模型</span>
            <span className="min-w-0 break-all text-right font-mono text-[11.5px] font-semibold text-ink">
              {aiStatus
                ? `${aiStatus.model_reasoning}（深度任务） · ${aiStatus.model_fast}（快润色）`
                : '—'}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-ink-muted">回退链</span>
            <span className="min-w-0 break-all text-right font-mono text-[11.5px] text-ink-2">
              {aiStatus && aiStatus.fallback_models.length > 0
                ? aiStatus.fallback_models.join(' → ')
                : '—'}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-ink-muted">今日剩余</span>
            <span className="min-w-0 break-words text-right font-mono text-[11.5px] tabular-nums text-ink-2">
              {!aiStatus || !aiStatus.configured
                ? '—'
                : aiStatus.usage
                  ? `${formatNumberCompact(aiStatus.usage.remaining)} / ${formatNumberCompact(aiStatus.usage.daily_limit)} pts · ${formatNumberCompact(aiStatus.usage.rpm_limit)} RPM · 北京时间 ${formatBeijingHHMM(aiStatus.usage.reset_at)} 重置`
                  : '用量暂不可用'}
            </span>
          </div>
        </div>

        <p className="border-t border-hairline pt-2.5 text-[11px] leading-relaxed text-ink-muted">
          请勿发送密码、证件号等隐私（上游日志滚动留存 2 天）
        </p>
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
