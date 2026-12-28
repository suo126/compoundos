'use client';

import type { Dispatch, RefObject, SetStateAction } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BellRing,
  Check,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Loader2,
  MinusCircle,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ALL_PILLARS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type AiProviderId,
  type Pillar,
  type WorkbenchPreferences,
} from '@/types/compound';
import { AI_PROVIDER_META } from '@/lib/ai-launch';
import { resolveEnglishLabUrl } from '@/lib/english-lab';
import {
  cancelDailyReviewPush,
  saveDailyReviewPushPref,
  scheduleDailyReviewPush,
  type DailyReviewPushPref,
  type PushInspection,
} from '@/lib/push-client';
import { PILLAR_META, testTimerChime } from '@/lib/ui-meta';
import { clampFocusMinutes } from './constants';

export interface SettingsFocusSectionProps {
  focusInputs: Record<Pillar, string>;
  setFocusInputs: Dispatch<SetStateAction<Record<Pillar, string>>>;
  prefsDraft: WorkbenchPreferences;
  setPrefsDraft: Dispatch<SetStateAction<WorkbenchPreferences>>;
  englishUrl: string;
  setEnglishUrl: Dispatch<SetStateAction<string>>;
  urlInputRef: RefObject<HTMLInputElement | null>;
  error: string | null;
  clearError: () => void;
  onTestExternalUrl: (raw: string, label: string) => void;
  pushInspection: PushInspection | null;
  pushBadgeLabel: string;
  pushBadgeTone: 'ok' | 'warn' | 'err' | 'muted';
  pushHint: string | null;
  pushSubscribed: boolean;
  pushCanEnable: boolean;
  pushBusy: boolean;
  pushLoading: boolean;
  pushError: string | null;
  pushInfo: string | null;
  onEnablePush: () => Promise<void>;
  onDisablePush: () => Promise<void>;
  onSendTestPush: () => Promise<void>;
  onRefreshPush: () => Promise<void>;
  dailyReviewPush: DailyReviewPushPref;
  setDailyReviewPush: Dispatch<SetStateAction<DailyReviewPushPref>>;
  dailyReviewPushSaving: boolean;
  setDailyReviewPushSaving: Dispatch<SetStateAction<boolean>>;
  notionDueCount?: number;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

export function SettingsFocusSection({
  focusInputs,
  setFocusInputs,
  prefsDraft,
  setPrefsDraft,
  englishUrl,
  setEnglishUrl,
  urlInputRef,
  error,
  clearError,
  onTestExternalUrl,
  pushInspection,
  pushBadgeLabel,
  pushBadgeTone,
  pushHint,
  pushSubscribed,
  pushCanEnable,
  pushBusy,
  pushLoading,
  pushError,
  pushInfo,
  onEnablePush,
  onDisablePush,
  onSendTestPush,
  onRefreshPush,
  dailyReviewPush,
  setDailyReviewPush,
  dailyReviewPushSaving,
  setDailyReviewPushSaving,
  notionDueCount,
  onNotify,
}: SettingsFocusSectionProps) {
  const pushCaps = pushInspection?.capabilities ?? null;

  return (
    <div className="space-y-5">
      {/* 2A. Per-Pillar Pomodoro Default Durations */}
      <div>
        <h3 className="text-sm font-bold text-ink">
          各支柱默认番茄钟时长（分钟）
        </h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          在首页或各专栏点击「专注」时自动匹配该领域的最佳心流时长
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {ALL_PILLARS.map((pillar) => {
            const meta = PILLAR_META[pillar];
            return (
              <div key={pillar} className="tactile-well rounded-xl p-2.5">
                <label
                  htmlFor={`focus-def-${pillar}`}
                  className="flex items-center gap-1.5 text-xs font-bold text-ink"
                >
                  <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                  <span>{meta.shortLabel}</span>
                </label>
                <div className="mt-2 flex items-center gap-1">
                  <input
                    id={`focus-def-${pillar}`}
                    type="number"
                    min={5}
                    max={240}
                    value={focusInputs[pillar]}
                    onChange={(e) =>
                      setFocusInputs((prev) => ({
                        ...prev,
                        [pillar]: e.target.value,
                      }))
                    }
                    onBlur={() =>
                      setFocusInputs((prev) => ({
                        ...prev,
                        [pillar]: String(
                          clampFocusMinutes(
                            prev[pillar],
                            DEFAULT_WORKBENCH_PREFERENCES.focus_defaults[pillar],
                          ),
                        ),
                      }))
                    }
                    className="input-obsidian min-h-[40px] w-full rounded-lg px-2 font-mono text-xs font-bold tabular-nums sm:min-h-0 sm:h-8"
                  />
                  <span className="font-mono text-[11px] text-ink-muted">m</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2B. Sound & Vibration Switches */}
      <div className="border-t border-hairline pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-ink">计时音效与触感反馈</h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              同时作用于全局番茄钟与健身组间休息环形计时器
            </p>
          </div>

          <button
            type="button"
            onClick={() => testTimerChime()}
            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
          >
            <BellRing className="h-3.5 w-3.5 text-amber-ink" />
            <span>试听和弦提示音</span>
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            role="switch"
            aria-checked={prefsDraft.timer_sound_enabled}
            onClick={() =>
              setPrefsDraft((p) => ({
                ...p,
                timer_sound_enabled: !p.timer_sound_enabled,
              }))
            }
            className="tactile-well flex min-h-[54px] items-center justify-between gap-3 rounded-xl p-3 text-left transition hover:border-hairline-strong"
          >
            <div className="flex items-center gap-2.5">
              {prefsDraft.timer_sound_enabled ? (
                <Volume2 className="h-4 w-4 text-mint-ink" />
              ) : (
                <VolumeX className="h-4 w-4 text-ink-muted" />
              )}
              <div>
                <span className="block text-xs font-bold text-ink">
                  到点播放和弦铃声
                </span>
                <span className="block text-[11px] text-ink-muted">
                  Web Audio 合成，兼容 iOS 后台唤醒
                </span>
              </div>
            </div>
            <span
              className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                prefsDraft.timer_sound_enabled
                  ? 'bg-mint-accent'
                  : 'bg-surface-raised'
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  prefsDraft.timer_sound_enabled
                    ? 'translate-x-5'
                    : 'translate-x-0'
                }`}
              />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={prefsDraft.timer_vibration_enabled}
            onClick={() =>
              setPrefsDraft((p) => ({
                ...p,
                timer_vibration_enabled: !p.timer_vibration_enabled,
              }))
            }
            className="tactile-well flex min-h-[54px] items-center justify-between gap-3 rounded-xl p-3 text-left transition hover:border-hairline-strong"
          >
            <div>
              <span className="block text-xs font-bold text-ink">
                移动端震动提醒
              </span>
              <span className="block text-[11px] text-ink-muted">
                专注结束或破健身 PR 时触发触觉脉冲
              </span>
            </div>
            <span
              className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                prefsDraft.timer_vibration_enabled
                  ? 'bg-mint-accent'
                  : 'bg-surface-raised'
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  prefsDraft.timer_vibration_enabled
                    ? 'translate-x-5'
                    : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* 2C. Pillar Quick-Launch External URLs */}
      <div className="space-y-3 border-t border-hairline pt-4">
        <div>
          <h3 className="text-sm font-bold text-ink">各栏目快捷工作台外链</h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            配置后将在对应栏目顶部展示一键直达按钮
          </p>
        </div>

        {/* English URL */}
        <div className="tactile-well rounded-xl p-3">
          <label
            htmlFor="english-site-url"
            className="flex items-center gap-1.5 text-xs font-bold text-ink"
          >
            <span className="h-2 w-2 rounded-full bg-sky-accent" />
            <span>英语刷词 / 外刊精读网站</span>
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              ref={urlInputRef}
              id="english-site-url"
              type="url"
              value={englishUrl}
              onChange={(e) => {
                setEnglishUrl(e.target.value);
                if (error) clearError();
              }}
              placeholder="https://cet4.suobai.dpdns.org 或你的英语学习网站"
              className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
            />
            <button
              type="button"
              onClick={() => onTestExternalUrl(englishUrl, '英语学习网站')}
              disabled={!englishUrl.trim()}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40 sm:min-h-0 sm:h-9"
            >
              <span>测试跳转</span>
              <ExternalLink className="h-3.5 w-3.5 text-sky-ink" />
            </button>
          </div>
        </div>

        {/* Coding URL */}
        <div className="tactile-well rounded-xl p-3">
          <label
            htmlFor="coding-site-url"
            className="flex items-center gap-1.5 text-xs font-bold text-ink"
          >
            <span className="h-2 w-2 rounded-full bg-violet-accent" />
            <span>编程刷题 / 靶场外链（选填）</span>
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="coding-site-url"
              type="url"
              value={prefsDraft.coding_site_url}
              onChange={(e) => {
                setPrefsDraft((p) => ({
                  ...p,
                  coding_site_url: e.target.value,
                }));
                if (error) clearError();
              }}
              placeholder="例如 https://leetcode.cn 或 https://github.com"
              className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
            />
            <button
              type="button"
              onClick={() =>
                onTestExternalUrl(prefsDraft.coding_site_url, '编程快捷外链')
              }
              disabled={!prefsDraft.coding_site_url.trim()}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40 sm:min-h-0 sm:h-9"
            >
              <span>测试跳转</span>
              <ExternalLink className="h-3.5 w-3.5 text-violet-ink" />
            </button>
          </div>
        </div>

        {/* Reading URL */}
        <div className="tactile-well rounded-xl p-3">
          <label
            htmlFor="reading-site-url"
            className="flex items-center gap-1.5 text-xs font-bold text-ink"
          >
            <span className="h-2 w-2 rounded-full bg-amber-accent" />
            <span>阅读书库 / 笔记源外链（选填）</span>
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="reading-site-url"
              type="url"
              value={prefsDraft.reading_site_url}
              onChange={(e) => {
                setPrefsDraft((p) => ({
                  ...p,
                  reading_site_url: e.target.value,
                }));
                if (error) clearError();
              }}
              placeholder="例如 https://weread.qq.com 或 https://readwise.io"
              className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
            />
            <button
              type="button"
              onClick={() =>
                onTestExternalUrl(prefsDraft.reading_site_url, '阅读快捷外链')
              }
              disabled={!prefsDraft.reading_site_url.trim()}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40 sm:min-h-0 sm:h-9"
            >
              <span>测试跳转</span>
              <ExternalLink className="h-3.5 w-3.5 text-amber-ink" />
            </button>
          </div>
        </div>

        {/* CET-4 Lab Direct URL & Note */}
        <div className="tactile-well space-y-2.5 rounded-xl p-3">
          <label
            htmlFor="english-lab-url"
            className="flex items-center gap-1.5 text-xs font-bold text-ink"
          >
            <FlaskConical className="h-3.5 w-3.5 text-sky-ink" />
            <span>英语实验精学区（CET-4 Lab）直达网址（选填）</span>
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="english-lab-url"
              type="url"
              value={prefsDraft.english_lab_url}
              onChange={(e) => {
                setPrefsDraft((p) => ({
                  ...p,
                  english_lab_url: e.target.value,
                }));
                if (error) clearError();
              }}
              placeholder="留空则自动使用 ${english_site_url}/lab"
              className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
            />
            <button
              type="button"
              onClick={() =>
                onTestExternalUrl(
                  prefsDraft.english_lab_url ||
                    resolveEnglishLabUrl(
                      englishUrl || 'https://cet4.suobai.dpdns.org',
                      '',
                    ),
                  '英语实验精学区',
                )
              }
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              <span>测试跳转</span>
              <ExternalLink className="h-3.5 w-3.5 text-sky-ink" />
            </button>
          </div>
          <p className="font-mono text-[11px] leading-relaxed text-ink-muted">
            回退规则：留空时自动派生为{' '}
            <span className="text-sky-ink">
              {resolveEnglishLabUrl(
                englishUrl || 'https://cet4.suobai.dpdns.org',
                prefsDraft.english_lab_url,
              ) || 'https://cet4.suobai.dpdns.org/lab'}
            </span>
          </p>
          <input
            id="english-lab-note"
            type="text"
            maxLength={300}
            value={prefsDraft.english_lab_note}
            onChange={(e) =>
              setPrefsDraft((p) => ({
                ...p,
                english_lab_note: e.target.value,
              }))
            }
            placeholder="可选说明（请勿在此填写认证码/密码，认证码请在英语页本地填写）…"
            aria-label="英语实验精学区说明"
            className="input-obsidian min-h-[44px] w-full rounded-xl px-3 text-xs sm:min-h-0 sm:h-9"
          />
        </div>
      </div>

      {/* 2C-bis. Multi-AI Launcher Order & Selection */}
      <div className="border-t border-hairline pt-4">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
          <Sparkles className="h-4 w-4 text-amber-ink" />
          <span>常用 AI 一键直达配置（勾选与排序）</span>
        </h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          控制阅读、编程、英语、健身中「复制提示词并打开 AI」按钮的展示与先后顺序
        </p>

        <div className="mt-3 space-y-1.5">
          {prefsDraft.ai_providers_order.map(
            (providerId: AiProviderId, idx: number) => {
              const meta = AI_PROVIDER_META[providerId];
              const enabled =
                prefsDraft.ai_providers_enabled.includes(providerId);
              return (
                <div
                  key={providerId}
                  className="tactile-well flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => {
                      setPrefsDraft((p) => {
                        const has =
                          p.ai_providers_enabled.includes(providerId);
                        if (has && p.ai_providers_enabled.length <= 1) {
                          return p;
                        }
                        return {
                          ...p,
                          ai_providers_enabled: has
                            ? p.ai_providers_enabled.filter(
                                (id) => id !== providerId,
                              )
                            : [...p.ai_providers_enabled, providerId],
                        };
                      });
                    }}
                    className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2.5 text-left sm:min-h-[34px]"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        enabled
                          ? 'border-mint-accent bg-mint-accent text-[var(--ink-dark)]'
                          : 'border-hairline-strong bg-well'
                      }`}
                    >
                      {enabled && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${meta.accentDot}`}
                    />
                    <span className="text-xs font-bold text-ink">
                      {meta.name}
                    </span>
                    <span className="hidden truncate font-mono text-[10.5px] text-ink-muted sm:inline">
                      {meta.url}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`上移 ${meta.name}`}
                      onClick={() => {
                        setPrefsDraft((p) => {
                          const next = [...p.ai_providers_order];
                          if (idx <= 0) return p;
                          const tmp = next[idx - 1]!;
                          next[idx - 1] = next[idx]!;
                          next[idx] = tmp;
                          return { ...p, ai_providers_order: next };
                        });
                      }}
                      className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg disabled:opacity-35 sm:min-h-[30px] sm:min-w-[30px]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === prefsDraft.ai_providers_order.length - 1}
                      aria-label={`下移 ${meta.name}`}
                      onClick={() => {
                        setPrefsDraft((p) => {
                          const next = [...p.ai_providers_order];
                          if (idx >= next.length - 1) return p;
                          const tmp = next[idx + 1]!;
                          next[idx + 1] = next[idx]!;
                          next[idx] = tmp;
                          return { ...p, ai_providers_order: next };
                        });
                      }}
                      className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg disabled:opacity-35 sm:min-h-[30px] sm:min-w-[30px]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            },
          )}
        </div>
      </div>

      {/* 2D. iPhone Background Web Push */}
      <div className="border-t border-hairline pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <Smartphone className="h-4 w-4 text-mint-ink" />
              <span>iPhone 后台推送提醒</span>
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              番茄钟或组间休息结束时，即使锁屏或切到后台，也由云端精准触发系统通知（iOS 16.4+ 主屏幕 PWA）
            </p>
          </div>

          {pushBadgeTone === 'ok' ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-mint-accent/35 bg-mint-accent/14 px-2 py-0.5 text-[11px] font-semibold text-mint-ink">
              <CheckCircle2 className="h-3 w-3 text-mint-ink" />
              <span>{pushBadgeLabel}</span>
            </span>
          ) : pushBadgeTone === 'warn' ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-accent/35 bg-amber-accent/14 px-2 py-0.5 text-[11px] font-semibold text-amber-ink">
              <AlertCircle className="h-3 w-3 text-amber-ink" />
              <span>{pushBadgeLabel}</span>
            </span>
          ) : pushBadgeTone === 'err' ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-coral-accent/35 bg-coral-accent/14 px-2 py-0.5 text-[11px] font-semibold text-coral-ink">
              <AlertCircle className="h-3 w-3 text-coral-ink" />
              <span>{pushBadgeLabel}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-ink-muted">
              <MinusCircle className="h-3 w-3" />
              <span>{pushBadgeLabel}</span>
            </span>
          )}
        </div>

        <div className="tactile-well mt-3 space-y-3 rounded-2xl p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              能力检测：Service Worker{' '}
              {pushCaps ? (pushCaps.serviceWorker ? '✓' : '✕') : '…'} ·
              PushManager{' '}
              {pushCaps ? (pushCaps.pushManager ? '✓' : '✕') : '…'} ·
              Notification{' '}
              {pushCaps ? (pushCaps.notification ? '✓' : '✕') : '…'}
            </span>
            <span>
              {pushCaps?.standalone
                ? '主屏幕独立窗口'
                : pushCaps?.ios
                  ? 'iOS 浏览器标签页'
                  : '浏览器'}
              {pushInspection?.endpointTail
                ? ` · 设备尾号 ${pushInspection.endpointTail}`
                : ''}
            </span>
          </div>

          {pushError && (
            <div className="flex items-start gap-2 rounded-xl border border-coral-accent/40 bg-coral-accent/14 px-3 py-2 text-xs text-coral-ink">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-coral-ink" />
              <span className="break-words">{pushError}</span>
            </div>
          )}

          {pushInfo && (
            <div className="flex items-start gap-2 rounded-xl border border-mint-accent/35 bg-mint-accent/12 px-3 py-2 text-xs text-mint-ink">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-ink" />
              <span>{pushInfo}</span>
            </div>
          )}

          {pushHint && (
            <p className="rounded-xl border border-amber-accent/30 bg-amber-accent/10 px-3 py-2 text-[11.5px] leading-relaxed text-amber-ink">
              {pushHint}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {pushSubscribed ? (
              <>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void onSendTestPush()}
                  className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:h-9"
                >
                  {pushBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>发送一条测试推送</span>
                </button>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void onDisablePush()}
                  className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:h-9"
                >
                  <span>取消后台提醒</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={pushBusy || pushLoading || !pushCanEnable}
                onClick={() => void onEnablePush()}
                className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:h-9"
              >
                {pushBusy || pushLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BellRing className="h-3.5 w-3.5" />
                )}
                <span>开启后台提醒</span>
              </button>
            )}

            <button
              type="button"
              disabled={pushLoading}
              onClick={() => void onRefreshPush()}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-9"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-mint-ink ${
                  pushLoading ? 'animate-spin' : ''
                }`}
              />
              <span>重新检测</span>
            </button>
          </div>

          {/* Daily Fixed-Time Blind-Box Review Push Scheduler */}
          <div className="rounded-xl border border-hairline bg-well/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-bold text-ink">
                  每日固定时段 · 旧知盲盒复习推送
                </span>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  复用 Companion Durable Object 定时唤醒，点通知直达盲盒抽检
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={dailyReviewPush.time}
                  aria-label="每日盲盒提醒时间"
                  disabled={dailyReviewPushSaving}
                  onChange={(e) => {
                    const next = {
                      ...dailyReviewPush,
                      time: e.target.value || '20:30',
                    };
                    setDailyReviewPush(next);
                    saveDailyReviewPushPref(next);
                    if (next.enabled && pushSubscribed) {
                      void scheduleDailyReviewPush(next.time, notionDueCount);
                    }
                  }}
                  className="input-obsidian min-h-[44px] rounded-lg px-2.5 font-mono text-xs sm:min-h-0 sm:h-9"
                />
                <button
                  type="button"
                  disabled={dailyReviewPushSaving || !pushSubscribed}
                  onClick={async () => {
                    setDailyReviewPushSaving(true);
                    try {
                      const nextEnabled = !dailyReviewPush.enabled;
                      const nextPref = {
                        ...dailyReviewPush,
                        enabled: nextEnabled,
                      };
                      setDailyReviewPush(nextPref);
                      saveDailyReviewPushPref(nextPref);
                      if (nextEnabled) {
                        const ok = await scheduleDailyReviewPush(
                          nextPref.time,
                          notionDueCount,
                        );
                        onNotify({
                          message: ok
                            ? `已排程每日 ${nextPref.time} 旧知盲盒提醒推送`
                            : '本地已记住偏好，将在下次联网时自动排程推送',
                          tone: ok ? 'success' : 'info',
                        });
                      } else {
                        await cancelDailyReviewPush();
                        onNotify({
                          message: '已取消每日旧知盲盒定时提醒',
                          tone: 'info',
                        });
                      }
                    } finally {
                      setDailyReviewPushSaving(false);
                    }
                  }}
                  className={`min-h-[44px] touch-manipulation rounded-lg px-3 text-xs font-bold transition disabled:opacity-45 sm:min-h-0 sm:h-9 ${
                    dailyReviewPush.enabled ? 'btn-mint' : 'btn-secondary'
                  }`}
                >
                  {dailyReviewPush.enabled ? '已开启' : '开启提醒'}
                </button>
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-ink-muted">
            诚实提示：iOS 系统推送在开启侧边静音拨片时仍可能被静音，建议同时保留横幅/锁屏显示；前台运行时会继续播放网页和弦提示音，后台推送作为兜底闭环。首次使用请先在
            Safari「分享 → 添加到主屏幕」，再从主屏幕图标打开本页（需 iOS
            16.4+）。
          </p>
        </div>
      </div>
    </div>
  );
}
