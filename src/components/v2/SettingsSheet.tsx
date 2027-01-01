'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { ArrowUpRight, Bell, Download, Lock, Moon, RefreshCw, Sun } from 'lucide-react';
import type { DailyCorePillar, DailyTargets, SystemDiagnostics } from '@/types/compound';
import {
  disableBackgroundPush,
  enableBackgroundPush,
  fetchPushConfig,
  inspectPushStatus,
  sendTestBackgroundPush,
  type PushConfigStatus,
  type PushInspection,
} from '@/lib/push-client';
import { readStoredTheme, setThemePreference, type AppTheme } from '@/lib/theme-core';
import {
  DEMO_MODE,
  fetchAiStatus,
  fetchSettings,
  fetchSettingsBackup,
  fetchSyncOutbox,
  patchSettings,
  retrySyncOutbox,
  type AiStatusResponse,
  type SyncOutboxResponse,
} from '@/lib/v2/client';
import { formatAiUsageError } from '@/lib/v2/extended';
import { useV2 } from './context';
import { Button, SectionLabel, Sheet, Tag, cx } from './ui';

const ExportMarkdownSheet = dynamic(
  () => import('./ExportMarkdownSheet').then((m) => m.ExportMarkdownSheet),
  { ssr: false },
);

const TARGET_FIELDS: ReadonlyArray<{ key: DailyCorePillar; label: string }> = [
  { key: 'english', label: '英语' },
  { key: 'coding', label: '编程' },
  { key: 'reading', label: '阅读' },
  { key: 'fitness', label: '健身' },
];

const CHANNEL_LABEL: Record<'notion' | 'sheets' | 'docs', string> = {
  notion: 'Notion',
  sheets: 'Sheets',
  docs: 'Docs',
};

export function SettingsSheet({
  open,
  onClose,
  onLocked,
}: {
  open: boolean;
  onClose: () => void;
  onLocked: () => void;
}) {
  const { data, toast } = useV2();
  const [theme, setTheme] = useState<AppTheme>('light');

  // 8a AI 网关
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // 8b iPhone 后台推送
  const [pushInspection, setPushInspection] = useState<PushInspection | null>(null);
  const [pushConfig, setPushConfig] = useState<PushConfigStatus | null>(null);
  const [pushBusy, setPushBusy] = useState<'toggle' | 'test' | null>(null);

  // 8c 同步队列与联动
  const [outbox, setOutbox] = useState<SyncOutboxResponse | null>(null);
  const [outboxLoading, setOutboxLoading] = useState(false);
  const [retryingOutbox, setRetryingOutbox] = useState(false);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);

  // 8d 目标与备份
  const [targets, setTargets] = useState<DailyTargets>({
    english: 60,
    coding: 60,
    reading: 60,
    fitness: 60,
  });
  const [savingTargets, setSavingTargets] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [exportMdOpen, setExportMdOpen] = useState(false);

  const loadAi = useCallback(async () => {
    setAiLoading(true);
    setAiError(null);
    const res = await fetchAiStatus();
    if (res.ok) setAiStatus(res.data);
    else setAiError(res.error);
    setAiLoading(false);
  }, []);

  const loadOutbox = useCallback(async () => {
    setOutboxLoading(true);
    const res = await fetchSyncOutbox();
    if (res.ok) setOutbox(res.data);
    setOutboxLoading(false);
  }, []);

  const loadSettingsData = useCallback(async () => {
    const res = await fetchSettings();
    if (res.ok) {
      setTargets(res.data.settings.daily_targets);
      setDiagnostics(res.data.diagnostics ?? null);
    }
  }, []);

  const loadPush = useCallback(async () => {
    if (DEMO_MODE) return;
    const [ins, cfg] = await Promise.all([inspectPushStatus(), fetchPushConfig()]);
    setPushInspection(ins);
    setPushConfig(cfg);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      setTheme(readStoredTheme(window.localStorage));
      void loadAi();
      void loadOutbox();
      void loadSettingsData();
      void loadPush();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, loadAi, loadOutbox, loadSettingsData, loadPush]);

  function choose(next: AppTheme) {
    setTheme(setThemePreference(next, window.localStorage, document));
  }

  async function lock() {
    try {
      await fetch('/api/auth', { method: 'DELETE' });
    } catch {
      // ignore
    }
    onClose();
    onLocked();
  }

  async function handleTogglePush() {
    if (DEMO_MODE || pushBusy) return;
    const subscribed = Boolean(pushInspection?.subscribed && pushInspection.permission === 'granted');
    setPushBusy('toggle');
    const res = subscribed ? await disableBackgroundPush() : await enableBackgroundPush();
    setPushBusy(null);
    if (!res.ok) {
      toast(res.error, 'error');
    } else {
      toast(res.message, 'success');
    }
    await loadPush();
  }

  async function handleTestPush() {
    if (DEMO_MODE || pushBusy) return;
    setPushBusy('test');
    const res = await sendTestBackgroundPush();
    setPushBusy(null);
    toast(res.ok ? res.message : res.error, res.ok ? 'success' : 'error');
  }

  async function handleRetryOutbox() {
    if (retryingOutbox) return;
    setRetryingOutbox(true);
    const res = await retrySyncOutbox();
    setRetryingOutbox(false);
    if (!res.ok) {
      toast(`重放失败：${res.error}`, 'error');
      return;
    }
    toast(res.data.resolved > 0 ? `已重放 ${res.data.resolved} 条` : '没有可补发的条目', 'success');
    void loadOutbox();
  }

  async function handleSaveTargets(e: FormEvent) {
    e.preventDefault();
    if (savingTargets) return;
    const clamped: DailyTargets = {
      english: Math.max(1, Math.min(600, Math.round(Number(targets.english) || 60))),
      coding: Math.max(1, Math.min(600, Math.round(Number(targets.coding) || 60))),
      reading: Math.max(1, Math.min(600, Math.round(Number(targets.reading) || 60))),
      fitness: Math.max(1, Math.min(600, Math.round(Number(targets.fitness) || 60))),
    };
    setSavingTargets(true);
    const res = await patchSettings({ daily_targets: clamped });
    setSavingTargets(false);
    if (!res.ok) {
      toast(`保存目标失败：${res.error}`, 'error');
      return;
    }
    setTargets(res.data.settings.daily_targets);
    toast('目标已保存', 'success');
  }

  async function handleExportBackup() {
    if (exportingBackup) return;
    setExportingBackup(true);
    const res = await fetchSettingsBackup();
    setExportingBackup(false);
    if (!res.ok) {
      toast(`导出备份失败：${res.error}`, 'error');
      return;
    }
    const today = data?.today ?? res.data.date ?? new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `compoundos-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('已导出备份', 'success');
  }

  // Push UI derived state
  const pushSubscribed = !DEMO_MODE && Boolean(pushInspection?.subscribed && pushInspection.permission === 'granted');
  const pushServerReady = !DEMO_MODE && Boolean(pushConfig && pushConfig.ok && pushConfig.enabled);
  const pushBrowserSupported = !DEMO_MODE && Boolean(pushInspection?.capabilities.supported && !pushInspection.capabilities.installRequired);
  const pushCanToggle = !DEMO_MODE && pushBrowserSupported && (pushSubscribed || pushServerReady);
  const pushStatusLabel = DEMO_MODE
    ? '演示模式'
    : !pushInspection
      ? '检测中…'
      : !pushInspection.capabilities.supported || pushInspection.capabilities.installRequired
        ? '浏览器不支持'
        : !pushServerReady && !pushSubscribed
          ? '服务端未配置'
          : pushSubscribed
            ? '已开启'
            : '未订阅';
  const pushReason = DEMO_MODE
    ? '演示模式下不连接系统推送。'
    : pushInspection?.capabilities.reason
      ? pushInspection.capabilities.reason
      : !pushServerReady && pushConfig && !pushSubscribed
        ? '服务端尚未配置 VAPID 推送密钥。'
        : null;

  const integrations: Array<{ label: string; ok: boolean }> = diagnostics
    ? [
        { label: 'Supabase', ok: diagnostics.supabase_configured },
        { label: 'Notion', ok: diagnostics.notion_configured },
        { label: 'Google Sheets', ok: diagnostics.google_sheets_configured },
        { label: 'Google Docs', ok: diagnostics.google_docs_configured },
        { label: 'n8n', ok: diagnostics.n8n_configured },
      ]
    : [];

  return (
    <>
    <Sheet open={open} onClose={onClose} title="设置" wide>
      <div className="flex flex-col gap-7 pt-2">
        {/* 外观 */}
        <section>
          <SectionLabel>外观</SectionLabel>
          <div role="radiogroup" aria-label="外观" className="mt-2 grid grid-cols-2 gap-2 rounded-[14px] bg-v2-well p-1">
            {(
              [
                { id: 'light', label: '浅色', Icon: Sun },
                { id: 'dark', label: '深色', Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={theme === id}
                onClick={() => choose(id)}
                className={cx(
                  'flex h-11 items-center justify-center gap-2 rounded-[10px] text-[15px] font-medium transition-colors',
                  theme === id ? 'bg-v2-surface text-v2-ink shadow-[var(--v2-shadow-subtle)]' : 'text-v2-ink-2',
                )}
              >
                <Icon aria-hidden className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </section>

        {/* 8a AI 网关 */}
        <section aria-label="AI 网关" className="border-t border-v2-line pt-6">
          <SectionLabel
            action={
              <button
                type="button"
                onClick={() => void loadAi()}
                disabled={aiLoading}
                className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-v2-ink-2 hover:bg-v2-well"
              >
                <RefreshCw aria-hidden className={cx('h-3.5 w-3.5', aiLoading && 'animate-spin')} />
                重试
              </button>
            }
          >
            AI 网关
          </SectionLabel>
          {aiLoading && !aiStatus ? (
            <div className="mt-3 space-y-2">
              <div className="v2-skeleton h-5 w-40" />
              <div className="v2-skeleton h-5 w-56" />
            </div>
          ) : aiError && !aiStatus ? (
            <p className="mt-3 text-[14px] text-v2-warn">状态读取失败：{aiError}</p>
          ) : aiStatus ? (
            <dl className="mt-2 divide-y divide-v2-line text-[14px]">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-v2-ink-3">连接状态</dt>
                <dd className="flex items-center gap-2 text-v2-ink">
                  <span className="truncate text-[13px] text-v2-ink-2">{aiStatus.provider_label}</span>
                  <Tag tone={aiStatus.configured ? 'accent' : 'warn'}>
                    {aiStatus.configured ? '已连接' : '未配置'}
                  </Tag>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-v2-ink-3">主力 / 快模型</dt>
                <dd className="truncate text-right text-v2-ink">
                  {aiStatus.model_reasoning}
                  {aiStatus.model_fast !== aiStatus.model_reasoning ? ` / ${aiStatus.model_fast}` : ''}
                </dd>
              </div>
              {aiStatus.fallback_models.length > 0 && (
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-v2-ink-3">回退模型</dt>
                  <dd className="truncate text-right text-[13px] text-v2-ink-2">
                    {aiStatus.fallback_models.join(' · ')}
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3 py-2.5">
                <dt className="shrink-0 text-v2-ink-3">今日用量</dt>
                <dd className="min-w-0 text-right">
                  {aiStatus.usage ? (
                    <>
                      <div className="v2-num font-medium text-v2-ink">
                        剩余 {aiStatus.usage.remaining ?? '–'} / {aiStatus.usage.daily_limit ?? '–'} pts
                      </div>
                      <div className="v2-num mt-0.5 text-[12px] text-v2-ink-3">
                        今日请求 {aiStatus.usage.today_requests ?? 0} 次 · {aiStatus.usage.today_tokens ?? 0} tokens
                      </div>
                    </>
                  ) : (
                    <span className="text-[13px] text-v2-ink-2">{formatAiUsageError(aiStatus.usage_error)}</span>
                  )}
                </dd>
              </div>
            </dl>
          ) : null}
        </section>

        {/* 8b iPhone 后台推送 */}
        <section aria-label="iPhone 后台推送" className="border-t border-v2-line pt-6">
          <SectionLabel>iPhone 后台推送</SectionLabel>
          <div className="mt-2 divide-y divide-v2-line">
            <div className="flex min-h-[52px] items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <span className="block text-[15px] font-medium text-v2-ink">后台定时提醒</span>
                <span className="block text-[13px] text-v2-ink-3">状态：{pushStatusLabel}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pushSubscribed}
                aria-label="开启 iPhone 后台推送"
                disabled={!pushCanToggle || pushBusy !== null}
                onClick={() => void handleTogglePush()}
                className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full disabled:opacity-45"
              >
                <span
                  className={cx(
                    'relative block h-6 w-10 rounded-full transition-colors',
                    pushSubscribed ? 'bg-v2-accent' : 'bg-v2-line-strong',
                  )}
                >
                  <span
                    className={cx(
                      'absolute top-0.5 h-5 w-5 rounded-full bg-v2-surface shadow transition-[left] duration-200',
                      pushSubscribed ? 'left-[18px]' : 'left-0.5',
                    )}
                  />
                </span>
              </button>
            </div>
            {pushReason && (
              <p className="py-2.5 text-[13px] text-v2-ink-3">{pushReason}</p>
            )}
            <div className="py-3">
              <Button
                size="md"
                variant="secondary"
                icon={<Bell className="h-4 w-4" />}
                disabled={DEMO_MODE || !pushSubscribed || pushBusy !== null}
                loading={pushBusy === 'test'}
                onClick={() => void handleTestPush()}
              >
                发送测试推送
              </Button>
            </div>
          </div>
        </section>

        {/* 8c 同步队列与联动 */}
        <section aria-label="同步队列与联动" className="border-t border-v2-line pt-6">
          <SectionLabel
            action={
              <Button
                size="md"
                variant="secondary"
                className="px-3.5"
                disabled={!outbox || outbox.pending_count === 0 || retryingOutbox}
                loading={retryingOutbox}
                onClick={() => void handleRetryOutbox()}
              >
                重试补发
              </Button>
            }
          >
            同步队列与联动
          </SectionLabel>
          <div className="mt-2 space-y-3">
            {outboxLoading && !outbox ? (
              <div className="v2-skeleton h-5 w-44" />
            ) : outbox ? (
              <>
                <p className="v2-num text-[14px] text-v2-ink-2">
                  待补发 <span className="font-semibold text-v2-ink">{outbox.pending_count}</span>
                  <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
                  已放弃 <span className="font-semibold text-v2-ink">{outbox.abandoned_count}</span>
                </p>
                {outbox.items.length > 0 && (
                  <ul className="divide-y divide-v2-line border-y border-v2-line">
                    {outbox.items.slice(0, 3).map((item) => (
                      <li key={item.id} className="py-2.5">
                        <div className="flex items-center gap-2">
                          <Tag tone={item.status === 'abandoned' ? 'warn' : 'neutral'}>
                            {CHANNEL_LABEL[item.channel]}
                          </Tag>
                          <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-v2-ink">
                            {item.title}
                          </span>
                          <span className="v2-num shrink-0 text-[12px] text-v2-ink-3">
                            试 {item.attempts} 次
                          </span>
                        </div>
                        {item.last_error && (
                          <p className="mt-1 truncate text-[12px] text-v2-ink-3">{item.last_error}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : null}

            {integrations.length > 0 && (
              <ul className="divide-y divide-v2-line border-t border-v2-line text-[14px]">
                {integrations.map((it) => (
                  <li key={it.label} className="flex items-center justify-between py-2.5">
                    <span className="text-v2-ink-2">{it.label}</span>
                    <span className={cx('text-[13px] font-medium', it.ok ? 'text-v2-accent-ink' : 'text-v2-ink-3')}>
                      {it.ok ? '已连接' : '未配置'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* 8d 目标与备份 */}
        <section aria-label="目标与备份" className="border-t border-v2-line pt-6">
          <SectionLabel>目标与备份</SectionLabel>
          <form onSubmit={(e) => void handleSaveTargets(e)} className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {TARGET_FIELDS.map(({ key, label }) => (
                <label key={key} className="block">
                  <span className="text-[12px] text-v2-ink-3">{label}（分/天）</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={600}
                    value={targets[key]}
                    onChange={(e) =>
                      setTargets((prev) => ({ ...prev, [key]: Number(e.target.value) || 0 }))
                    }
                    className="v2-num mt-1 h-11 w-full rounded-[12px] border border-v2-line-strong bg-v2-well px-3 text-v2-ink outline-none focus:border-v2-accent"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="submit" size="md" loading={savingTargets}>
                保存目标
              </Button>
              <Button
                size="md"
                variant="secondary"
                icon={<Download className="h-4 w-4" />}
                loading={exportingBackup}
                onClick={() => void handleExportBackup()}
              >
                导出 JSON 备份
              </Button>
              <Button
                size="md"
                variant="secondary"
                icon={<Download className="h-4 w-4" />}
                onClick={() => setExportMdOpen(true)}
              >
                导出知识库 (Markdown)
              </Button>
            </div>
          </form>
        </section>

        {/* 旧版入口 & 锁定 */}
        <section className="divide-y divide-v2-line border-t border-v2-line pt-2">
          <a
            href="/legacy"
            className="flex min-h-14 items-center gap-3 py-3 transition-colors hover:text-v2-accent"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-v2-ink">旧版完整工作台</span>
              <span className="block text-[13px] text-v2-ink-3">英语 / 编程 / 阅读 / 周复盘等 v1 页面</span>
            </span>
            <ArrowUpRight aria-hidden className="h-4 w-4 text-v2-ink-3" />
          </a>
          {!DEMO_MODE && (
            <button
              type="button"
              onClick={() => void lock()}
              className="flex min-h-14 w-full items-center gap-3 py-3 text-left transition-colors hover:text-v2-accent"
            >
              <span className="flex-1 text-[15px] font-medium text-v2-ink">锁定</span>
              <Lock aria-hidden className="h-4 w-4 text-v2-ink-3" />
            </button>
          )}
        </section>
        {DEMO_MODE && <p className="text-[13px] text-v2-ink-3">演示模式：数据是假的，不会写入数据库。</p>}
      </div>
    </Sheet>
    {exportMdOpen && <ExportMarkdownSheet open onClose={() => setExportMdOpen(false)} />}
    </>
  );
}
