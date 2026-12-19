'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MinusCircle,
  Save,
  X,
} from 'lucide-react';
import {
  DEFAULT_DAILY_TARGETS,
  type ApiErrorResponse,
  type DailyCorePillar,
  type DailyTargets,
  type GetSettingsResponse,
  type PatchSettingsRequest,
  type PatchSettingsResponse,
  type SyncChannel,
  type SyncStatus,
} from '@/types/compound';
import { CORE_PILLAR_ORDER, PILLAR_META, isValidHttpUrl } from './ui-meta';

interface SettingsModalProps {
  open: boolean;
  focusEnglishUrl?: boolean;
  initialEnglishUrl: string;
  initialTargets: DailyTargets;
  lastSyncStatus: SyncStatus | null;
  onClose: () => void;
  onSettingsSaved: () => Promise<void>;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

const INTEGRATION_GUIDES: Array<{
  channel: SyncChannel;
  name: string;
  envKeys: string;
  desc: string;
}> = [
  {
    channel: 'notion',
    name: 'Notion 知识卡片库',
    envKeys: 'NOTION_TOKEN + NOTION_DATABASE_ID',
    desc: '结账卡片自动写入数据库，驱动「3 分钟旧知盲盒」间隔复习。',
  },
  {
    channel: 'sheets',
    name: 'Google Sheets 流水账',
    envKeys: 'GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY + GOOGLE_SHEET_ID',
    desc: '每次结账自动追加一行结构化记录（日期/支柱/标题/摘要/XP）。',
  },
  {
    channel: 'docs',
    name: 'Google Docs 完整复盘归档',
    envKeys: 'GOOGLE_DOCS_FOLDER_ID',
    desc: '将完整 Markdown 复盘笔记归档至指定 Drive 文件夹。',
  },
  {
    channel: 'n8n',
    name: 'n8n 自动化 Webhook',
    envKeys: 'N8N_WEBHOOK_URL',
    desc: '结账完成后异步 POST 标准载荷，串联微信/TG/飞书/Anki 工作流。',
  },
];

export function SettingsModal({
  open,
  focusEnglishUrl = false,
  initialEnglishUrl,
  initialTargets,
  lastSyncStatus,
  onClose,
  onSettingsSaved,
  onUnauthorized,
  onNotify,
}: SettingsModalProps) {
  const [englishUrl, setEnglishUrl] = useState(initialEnglishUrl);
  const [targetInputs, setTargetInputs] = useState<Record<DailyCorePillar, string>>({
    english: String(initialTargets.english),
    coding: String(initialTargets.coding),
    reading: String(initialTargets.reading),
    fitness: String(initialTargets.fitness),
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    async function fetchLatestSettings() {
      try {
        const res = await fetch('/api/settings', { cache: 'no-store' });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | GetSettingsResponse
          | ApiErrorResponse
          | null;
        if (!cancelled && res.ok && data && data.ok) {
          setEnglishUrl(data.settings.english_site_url ?? '');
          const mergedTargets: DailyTargets = {
            ...DEFAULT_DAILY_TARGETS,
            ...data.settings.daily_targets,
          };
          setTargetInputs({
            english: String(mergedTargets.english),
            coding: String(mergedTargets.coding),
            reading: String(mergedTargets.reading),
            fitness: String(mergedTargets.fitness),
          });
        }
      } catch {
        // Keep initial dashboard values
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void fetchLatestSettings();

    if (focusEnglishUrl) {
      window.setTimeout(() => {
        urlInputRef.current?.focus();
      }, 120);
    }

    return () => {
      cancelled = true;
    };
  }, [open, focusEnglishUrl, onUnauthorized]);

  if (!open) return null;

  const canTestUrl = isValidHttpUrl(englishUrl);

  function handleTestUrl() {
    if (!canTestUrl) {
      setError('请输入以 https:// 或 http:// 开头的有效网址后再测试跳转');
      return;
    }
    window.open(englishUrl.trim(), '_blank', 'noopener,noreferrer');
  }

  function clampTargetMinutes(raw: string, fallback: number): number {
    const num = Number(raw);
    if (!raw.trim() || !Number.isFinite(num)) return fallback;
    return Math.max(5, Math.min(300, Math.round(num)));
  }

  function updateTargetInput(pillar: DailyCorePillar, raw: string) {
    setTargetInputs((prev) => ({
      ...prev,
      [pillar]: raw,
    }));
  }

  function normalizeTargetOnBlur(pillar: DailyCorePillar) {
    setTargetInputs((prev) => ({
      ...prev,
      [pillar]: String(clampTargetMinutes(prev[pillar], initialTargets[pillar])),
    }));
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;

    const trimmedUrl = englishUrl.trim();
    if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      setError('英语网站 URL 必须以 http:// 或 https:// 开头');
      return;
    }

    const normalizedTargets: DailyTargets = {
      english: clampTargetMinutes(targetInputs.english, initialTargets.english),
      coding: clampTargetMinutes(targetInputs.coding, initialTargets.coding),
      reading: clampTargetMinutes(targetInputs.reading, initialTargets.reading),
      fitness: clampTargetMinutes(targetInputs.fitness, initialTargets.fitness),
    };

    setSaving(true);
    setError(null);

    try {
      const body: PatchSettingsRequest = {
        ...(trimmedUrl ? { english_site_url: trimmedUrl } : {}),
        daily_targets: normalizedTargets,
      };
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | PatchSettingsResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setError(
          data && !data.ok && data.error
            ? data.error
            : '保存设置失败，请稍后重试',
        );
        return;
      }

      await onSettingsSaved();
      onNotify({ message: '设置已保存', tone: 'success' });
      onClose();
    } catch {
      setError('网络连接异常，设置未能保存');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="工作台设置与通道状态"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl ring-1 ring-white/[0.08] sm:rounded-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#f2f3f5] sm:text-[15px]">
              工作台设置
            </h2>
            <p className="text-[11px] text-[#6c727f]">
              英语刷词外链、每日目标时长与外部同步通道
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 pb-safe">
          <form onSubmit={handleSave} className="space-y-5">
            {/* English Vocab Website URL */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="english-site-url"
                  className="text-xs font-medium text-[#d4d7de]"
                >
                  英语背单词网站 URL
                </label>
                {loading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#6c727f]" />
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  ref={urlInputRef}
                  id="english-site-url"
                  type="url"
                  value={englishUrl}
                  onChange={(e) => {
                    setEnglishUrl(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="https://你的背单词网站地址"
                  className="h-10 flex-1 rounded-lg bg-[#0c0d0f] px-3 font-mono text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                />
                <button
                  type="button"
                  onClick={handleTestUrl}
                  disabled={!canTestUrl}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1c1e22] px-3.5 text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <span>测试跳转</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-[#6c727f]">
                保存后在英语工作台点击「去四级网站刷词」直接打开该地址。
              </p>
            </div>

            {/* Daily Targets */}
            <div className="border-t border-white/[0.06] pt-4">
              <p className="mb-2.5 text-xs font-medium text-[#d4d7de]">
                每日四大支柱目标时长（分钟）
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {CORE_PILLAR_ORDER.map((pillar) => {
                  const meta = PILLAR_META[pillar];
                  return (
                    <div
                      key={pillar}
                      className="rounded-lg bg-[#0c0d0f]/80 p-2.5"
                    >
                      <label
                        htmlFor={`target-${pillar}`}
                        className="flex items-center gap-1.5 text-[11px] font-medium text-[#a1a6b0]"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`} />
                        <span>{meta.shortLabel}</span>
                      </label>
                      <div className="mt-1.5 flex items-center gap-1">
                        <input
                          id={`target-${pillar}`}
                          type="number"
                          min={5}
                          max={300}
                          value={targetInputs[pillar]}
                          onChange={(e) => updateTargetInput(pillar, e.target.value)}
                          onBlur={() => normalizeTargetOnBlur(pillar)}
                          className="h-8 w-full rounded-md bg-[#141518] px-2 text-xs font-semibold tabular-nums text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                        />
                        <span className="text-[11px] text-[#6c727f]">
                          {meta.targetSuffix}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-lg bg-[#d97777]/12 px-3 py-2 text-xs text-[#e29797]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#f2f3f5] text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.99] disabled:opacity-45"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>保存中…</span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  <span>保存配置</span>
                </>
              )}
            </button>
          </form>

          {/* 4-Channel Integration Status & Setup Guide */}
          <div className="border-t border-white/[0.06] pt-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-[#d4d7de]">
                外部同步通道指引
              </span>
              <span className="font-mono text-[10px] text-[#6c727f]">
                服务端环境变量
              </span>
            </div>

            <div className="divide-y divide-white/[0.05] rounded-xl bg-[#0c0d0f]/75 px-3.5">
              {INTEGRATION_GUIDES.map((guide) => {
                const live = lastSyncStatus?.[guide.channel];
                return (
                  <div key={guide.channel} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#f2f3f5]">
                        {guide.name}
                      </span>

                      {live ? (
                        live.status === 'ok' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#84be9b]">
                            <CheckCircle2 className="h-3 w-3" />
                            同步成功
                          </span>
                        ) : live.status === 'error' ? (
                          <span
                            title={live.error ?? undefined}
                            className="inline-flex items-center gap-1 text-[11px] text-[#e29797]"
                          >
                            <AlertCircle className="h-3 w-3" />
                            同步异常
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#6c727f]">
                            <MinusCircle className="h-3 w-3" />
                            未配置
                          </span>
                        )
                      ) : (
                        <span className="text-[11px] text-[#5c616b]">
                          首次结账后检测
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-[11px] leading-relaxed text-[#8a8f98]">
                      {guide.desc}
                    </p>
                    <p className="mt-1 break-all font-mono text-[10px] text-[#5c616b]">
                      {guide.envKeys}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
