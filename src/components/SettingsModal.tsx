'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  MinusCircle,
  Save,
  Settings,
  SlidersHorizontal,
  Webhook,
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
    desc: '结账卡片自动写入数据库，驱动「3 分钟旧知盲盒」艾宾浩斯间隔复习。',
  },
  {
    channel: 'sheets',
    name: 'Google Sheets 流水账',
    envKeys: 'GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY + GOOGLE_SHEET_ID',
    desc: '每次结账自动追加一行结构化记录（日期/支柱/标题/战利品/XP）。',
  },
  {
    channel: 'docs',
    name: 'Google Docs 完整复盘归档',
    envKeys: 'GOOGLE_DOCS_FOLDER_ID',
    desc: '将完整 Markdown 复盘笔记归档至指定 Drive 文件夹，形成永久外脑文档。',
  },
  {
    channel: 'n8n',
    name: 'n8n 自动化 Webhook',
    envKeys: 'N8N_WEBHOOK_URL',
    desc: '结账完成后异步 POST 标准 CheckoutPayload，可串联微信/TG/飞书/Anki 工作流。',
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
      onNotify({ message: '设置已保存并同步至指挥舱', tone: 'success' });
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
      aria-label="指挥舱设置与通道状态"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-zinc-800/90 sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200">
              <Settings className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100 sm:text-base">
                指挥舱设置与四端底座
              </h2>
              <p className="text-[11px] text-zinc-500">
                配置英语背单词外链、每日目标分钟与通道接入指引
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 pb-safe">
          <form onSubmit={handleSave} className="space-y-5">
            {/* English Vocab Website URL */}
            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="english-site-url"
                  className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200"
                >
                  <Globe className="h-3.5 w-3.5 text-sky-400" />
                  <span>英语背单词网站 URL</span>
                </label>
                {loading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500" />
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
                  placeholder="https://你的背单词网站或词汇本地址"
                  className="h-10 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none focus:ring-1 focus:ring-sky-500/25"
                />
                <button
                  type="button"
                  onClick={handleTestUrl}
                  disabled={!canTestUrl}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/12 px-3.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>立即测试跳转</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-2 text-[11px] text-zinc-500">
                保存后，点击英语工作台「去四级网站刷词 ↗」将直接在新标签页打开该地址。
              </p>
            </div>

            {/* Daily Targets */}
            <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-4">
              <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
                <span>每日四大支柱目标时长（分钟）</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {CORE_PILLAR_ORDER.map((pillar) => {
                  const meta = PILLAR_META[pillar];
                  return (
                    <div
                      key={pillar}
                      className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-2.5"
                    >
                      <label
                        htmlFor={`target-${pillar}`}
                        className={`block text-[11px] font-medium ${meta.accentText}`}
                      >
                        {meta.label}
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
                          className="h-8 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 font-mono text-xs font-semibold text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                        />
                        <span className="font-mono text-[11px] text-zinc-500">
                          {meta.targetSuffix}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 text-xs font-semibold text-zinc-950 shadow-[0_6px_20px_-6px_rgba(245,158,11,0.45)] transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>保存设置中…</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>保存配置</span>
                </>
              )}
            </button>
          </form>

          {/* 4-Channel Integration Status & Setup Guide */}
          <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Webhook className="h-3.5 w-3.5 text-emerald-400" />
                <span>三端底座 &amp; n8n Webhook 接入指引</span>
              </div>
              <span className="font-mono text-[10px] text-zinc-500">
                服务端 .env.local 配置
              </span>
            </div>

            <div className="space-y-2.5">
              {INTEGRATION_GUIDES.map((guide) => {
                const live = lastSyncStatus?.[guide.channel];
                return (
                  <div
                    key={guide.channel}
                    className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-100">
                        {guide.name}
                      </span>

                      {live ? (
                        live.status === 'ok' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            最近同步成功
                          </span>
                        ) : live.status === 'error' ? (
                          <span
                            title={live.error ?? undefined}
                            className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/12 px-2 py-0.5 text-[10px] font-medium text-rose-300"
                          >
                            <AlertCircle className="h-3 w-3" />
                            最近同步异常
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                            <MinusCircle className="h-3 w-3" />
                            未配置（自动跳过）
                          </span>
                        )
                      ) : (
                        <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-500">
                          首次结账后回报状态
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                      {guide.desc}
                    </p>
                    <p className="mt-1.5 break-all rounded-md bg-zinc-950/90 px-2 py-1 font-mono text-[10px] text-zinc-500">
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
