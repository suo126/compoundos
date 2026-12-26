'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ModalShell } from './ModalShell';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  Link2,
  Loader2,
  Lock,
  MinusCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Target,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ALL_PILLARS,
  DEFAULT_DAILY_TARGETS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type AiProviderId,
  type ApiErrorResponse,
  type AuthResponse,
  type DailyCorePillar,
  type DailyTargets,
  type FitnessDefaultScheme,
  type GetReviewsResponse,
  type GetSettingsResponse,
  type PatchSettingsRequest,
  type PatchSettingsResponse,
  type Pillar,
  type SettingsSectionTab,
  type SyncChannel,
  type SyncStatus,
  type SystemDiagnostics,
  type WorkbenchPreferences,
} from '@/types/compound';
import { AI_PROVIDER_META } from '@/lib/ai-launch';
import { resolveEnglishLabUrl } from '@/lib/english-lab';
import { clearEnglishLabLocalAuth } from '@/lib/v8-storage';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  invalidateApiCache,
} from '@/lib/client-cache';
import {
  getClientWorkbenchPreferences,
  resetLocalTimersStorage,
  sanitizeWorkbenchPreferences,
  saveLocalCoreSettingsOverride,
  saveLocalWorkbenchPreferences,
} from '@/lib/preferences';
import {
  PUSH_TAG_FITNESS_REST,
  PUSH_TAG_POMODORO,
  cancelDailyReviewPush,
  cancelTimerPush,
  disableBackgroundPush,
  enableBackgroundPush,
  fetchPushConfig,
  inspectPushStatus,
  loadDailyReviewPushPref,
  saveDailyReviewPushPref,
  scheduleDailyReviewPush,
  sendTestBackgroundPush,
  syncCurrentSubscriptionToServer,
  type DailyReviewPushPref,
  type PushInspection,
} from '@/lib/push-client';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  copyTextToClipboard,
  getTodaySGT,
  isValidHttpUrl,
  testTimerChime,
} from './ui-meta';

interface SettingsModalProps {
  open: boolean;
  initialSection?: SettingsSectionTab;
  focusEnglishUrl?: boolean;
  initialEnglishUrl: string;
  initialTargets: DailyTargets;
  lastSyncStatus: SyncStatus | null;
  onClose: () => void;
  onSettingsSaved: () => Promise<void>;
  onUnauthorized: () => void;
  onLocked?: () => void;
  onResetPomodoro?: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

const SECTION_TABS: ReadonlyArray<{
  id: SettingsSectionTab;
  label: string;
  shortLabel: string;
  desc: string;
  icon: typeof Target;
}> = [
  {
    id: 'targets',
    label: '目标与规则',
    shortLabel: '目标规则',
    desc: '每日四支柱时长配比、健身分化与英语默认参数',
    icon: Target,
  },
  {
    id: 'focus',
    label: '专注与外链',
    shortLabel: '专注外链',
    desc: '各支柱番茄钟时长、和弦铃声震动与工作台快捷外链',
    icon: Timer,
  },
  {
    id: 'integrations',
    label: '同步与连接',
    shortLabel: '同步诊断',
    desc: 'Supabase / Notion / Google / n8n 连通诊断与变量速查',
    icon: Link2,
  },
  {
    id: 'data',
    label: '数据与安全',
    shortLabel: '数据安全',
    desc: 'JSON 全量快照备份、Anki 导出、缓存维护与 PIN 会话锁',
    icon: Database,
  },
] as const;

const TARGET_TEMPLATES: ReadonlyArray<{
  id: string;
  label: string;
  subtitle: string;
  targets: DailyTargets;
}> = [
  {
    id: 'light',
    label: '轻量维持 · 2h/天',
    subtitle: '各 30m',
    targets: { english: 30, coding: 30, reading: 30, fitness: 30 },
  },
  {
    id: 'balanced',
    label: '标准复利 · 4h/天',
    subtitle: '各 60m',
    targets: { english: 60, coding: 60, reading: 60, fitness: 60 },
  },
  {
    id: 'builder',
    label: '工程冲刺 · 4.5h/天',
    subtitle: '编程 90m',
    targets: { english: 45, coding: 90, reading: 45, fitness: 90 },
  },
];

const REST_SECOND_PRESETS = [60, 90, 120, 180] as const;
const WEEKLY_MUSCLE_SETS_PRESETS = [8, 12, 16] as const;
const DRAW_COUNT_PRESETS: ReadonlyArray<4 | 6 | 8> = [4, 6, 8];

const PILLAR_BAR_COLORS: Record<DailyCorePillar, string> = {
  english: 'bg-[#4da6ff]',
  coding: 'bg-[#a78bfa]',
  reading: 'bg-[#ffb627]',
  fitness: 'bg-[#2dd4a8]',
};

interface IntegrationChannelMeta {
  id: 'supabase' | SyncChannel;
  name: string;
  envKeys: string;
  desc: string;
}

const INTEGRATION_CHANNELS: readonly IntegrationChannelMeta[] = [
  {
    id: 'supabase',
    name: 'Supabase 核心数据库',
    envKeys: 'SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY',
    desc: '持久化四大支柱专注记录、战利品流水、分池词卡、路线图、书架与力量训练日志。',
  },
  {
    id: 'notion',
    name: 'Notion 知识卡片与盲盒库',
    envKeys: 'NOTION_TOKEN + NOTION_DATABASE_ID',
    desc: '结账卡片自动写入数据库，并按 1/3/7/14/30 天间隔驱动首页「3 分钟旧知盲盒」。',
  },
  {
    id: 'sheets',
    name: 'Google Sheets 双表流水账',
    envKeys: 'GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY + GOOGLE_SHEET_ID',
    desc: '每次结账并发追加至 Daily_Logs 流水表与 Knowledge_Index 镜像索引表。',
  },
  {
    id: 'docs',
    name: 'Google Docs 月度冷存档',
    envKeys: 'GOOGLE_DOCS_FOLDER_ID',
    desc: '按月自动创建或追加至「CompoundOS_冷存档_YYYY-MM」文档，归档完整 Markdown 笔记。',
  },
  {
    id: 'n8n',
    name: 'n8n 自动化 Webhook',
    envKeys: 'N8N_WEBHOOK_URL',
    desc: '结账完成后异步推送标准 JSON 载荷，可串联 Telegram / 飞书 / 邮件推送工作流。',
  },
];

function normalizeOptionalUrlForCheck(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return trimmed;
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function SettingsModal({
  open,
  initialSection = 'targets',
  focusEnglishUrl = false,
  initialEnglishUrl,
  initialTargets,
  lastSyncStatus,
  onClose,
  onSettingsSaved,
  onUnauthorized,
  onLocked,
  onResetPomodoro,
  onNotify,
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionTab>(
    focusEnglishUrl ? 'focus' : initialSection,
  );

  // Core settings state
  const [englishUrl, setEnglishUrl] = useState(initialEnglishUrl);
  const [targetInputs, setTargetInputs] = useState<Record<DailyCorePillar, string>>({
    english: String(initialTargets.english),
    coding: String(initialTargets.coding),
    reading: String(initialTargets.reading),
    fitness: String(initialTargets.fitness),
  });

  // Extended V5 Workbench Preferences state
  const [prefsDraft, setPrefsDraft] = useState<WorkbenchPreferences>(() =>
    getClientWorkbenchPreferences(),
  );
  const [focusInputs, setFocusInputs] = useState<Record<Pillar, string>>(() => {
    const p = getClientWorkbenchPreferences();
    return {
      english: String(p.focus_defaults.english),
      coding: String(p.focus_defaults.coding),
      reading: String(p.focus_defaults.reading),
      fitness: String(p.focus_defaults.fitness),
      thinking: String(p.focus_defaults.thinking),
    };
  });
  const [englishQuickWordsInput, setEnglishQuickWordsInput] = useState(() =>
    String(getClientWorkbenchPreferences().english_quick_words),
  );
  const [englishQuickMinutesInput, setEnglishQuickMinutesInput] = useState(() =>
    String(getClientWorkbenchPreferences().english_quick_minutes),
  );

  // Diagnostics & Auth state
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [notionProbe, setNotionProbe] = useState<{
    checked: boolean;
    ok: boolean;
    dueCount: number;
    warning: string | null;
  } | null>(null);
  const [authInfo, setAuthInfo] = useState<{
    pinRequired: boolean;
    authenticated: boolean;
    expiresAt: string | null;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingAnki, setExportingAnki] = useState(false);
  const [restoringJson, setRestoringJson] = useState(false);
  const [restorePreview, setRestorePreview] = useState<{
    fileName: string;
    totalRows: number;
    counts: Record<string, number>;
    rawData: Record<string, unknown>;
  } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [lockingSession, setLockingSession] = useState(false);
  const [copiedEnvKey, setCopiedEnvKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // iOS background Web Push state
  const [pushInspection, setPushInspection] = useState<PushInspection | null>(null);
  const [pushServer, setPushServer] = useState<{
    enabled: boolean;
    vapidConfigured: boolean;
    schedulerConfigured: boolean;
  } | null>(null);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushInfo, setPushInfo] = useState<string | null>(null);
  const [dailyReviewPush, setDailyReviewPush] = useState<DailyReviewPushPref>(() =>
    loadDailyReviewPushPref(),
  );
  const [dailyReviewPushSaving, setDailyReviewPushSaving] = useState(false);

  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const probeSystemHealth = useCallback(
    async (hydrateForm: boolean) => {
      const forceProbe = !hydrateForm;
      try {
        const [settingsRes, authRes, reviewsRes] = await Promise.all([
          fetchCachedJson<GetSettingsResponse | ApiErrorResponse>(
            API_CACHE_KEYS.settings,
            { staleMs: 60_000, force: forceProbe },
          ),
          fetch('/api/auth', { cache: 'no-store' }).catch(() => null),
          fetchCachedJson<(GetReviewsResponse & { configured?: boolean }) | ApiErrorResponse>(
            API_CACHE_KEYS.reviews,
            { staleMs: 120_000, force: forceProbe },
          ),
        ]);

        if (settingsRes.status === 401) {
          onUnauthorized();
          return;
        }

        if (settingsRes.ok && settingsRes.data && settingsRes.data.ok) {
          const data = settingsRes.data;
          if (data.diagnostics) {
            setDiagnostics(data.diagnostics);
          }
          if (hydrateForm) {
            const localPrefs = getClientWorkbenchPreferences();
            const resolvedPrefs =
              data.configured !== false && data.settings.preferences
                ? saveLocalWorkbenchPreferences(data.settings.preferences)
                : localPrefs;

            setPrefsDraft(resolvedPrefs);
            setEnglishQuickWordsInput(String(resolvedPrefs.english_quick_words));
            setEnglishQuickMinutesInput(
              String(resolvedPrefs.english_quick_minutes),
            );
            setFocusInputs({
              english: String(resolvedPrefs.focus_defaults.english),
              coding: String(resolvedPrefs.focus_defaults.coding),
              reading: String(resolvedPrefs.focus_defaults.reading),
              fitness: String(resolvedPrefs.focus_defaults.fitness),
              thinking: String(resolvedPrefs.focus_defaults.thinking),
            });

            if (data.configured !== false) {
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
          }
        }

        if (authRes && authRes.ok) {
          const authData = (await authRes.json().catch(() => null)) as
            | (AuthResponse & { pin_required?: boolean })
            | null;
          if (authData && authData.ok) {
            setAuthInfo({
              pinRequired: Boolean(authData.pin_required),
              authenticated: Boolean(authData.authenticated),
              expiresAt: authData.expires_at ?? null,
            });
          }
        }

        if (reviewsRes.ok && reviewsRes.data && reviewsRes.data.ok) {
          const revData = reviewsRes.data;
          const isNotionConfigured =
            typeof revData.notion_configured === 'boolean'
              ? revData.notion_configured
              : revData.configured !== false;
          const notionWarn =
            revData.notion_warning !== undefined
              ? revData.notion_warning
              : isNotionConfigured
                ? revData.warning ?? null
                : null;
          setNotionProbe({
            checked: true,
            ok: isNotionConfigured && !notionWarn,
            dueCount: revData.total_due_count ?? revData.due_count ?? 0,
            warning: notionWarn,
          });
        }
      } finally {
        setLoading(false);
        setProbing(false);
      }
    },
    [onUnauthorized],
  );

  useEffect(() => {
    if (!open) return;
    void probeSystemHealth(true);

    if (focusEnglishUrl) {
      const timer = window.setTimeout(() => {
        urlInputRef.current?.focus();
      }, 140);
      return () => window.clearTimeout(timer);
    }
  }, [open, focusEnglishUrl, probeSystemHealth]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  const refreshPushStatus = useCallback(
    async (options?: { clearMessages?: boolean }) => {
      if (options?.clearMessages) {
        setPushError(null);
        setPushInfo(null);
      }
      setPushLoading(true);
      try {
        const [inspection, config] = await Promise.all([
          inspectPushStatus(),
          fetchPushConfig(),
        ]);
        if (config?.unauthorized) {
          onUnauthorized();
          return;
        }
        setPushInspection(inspection);
        if (config && config.ok) {
          setPushServer({
            enabled: config.enabled,
            vapidConfigured: config.vapidConfigured,
            schedulerConfigured: config.schedulerConfigured,
          });
        } else {
          setPushServer({
            enabled: false,
            vapidConfigured: false,
            schedulerConfigured: false,
          });
        }
        if (
          inspection.capabilities.supported &&
          inspection.permission === 'granted' &&
          inspection.subscribed
        ) {
          // Best-effort: keep server row in sync with the browser subscription.
          void syncCurrentSubscriptionToServer();
        }
      } finally {
        setPushLoading(false);
      }
    },
    [onUnauthorized],
  );

  useEffect(() => {
    if (!open || activeSection !== 'focus') return;
    const timer = window.setTimeout(() => {
      void refreshPushStatus({ clearMessages: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, activeSection, refreshPushStatus]);

  const clampTargetMinutes = useCallback((raw: string, fallback: number): number => {
    const num = Number(raw);
    if (!raw.trim() || !Number.isFinite(num)) return fallback;
    return Math.max(5, Math.min(300, Math.round(num)));
  }, []);

  const clampFocusMinutes = useCallback((raw: string, fallback: number): number => {
    const num = Number(raw);
    if (!raw.trim() || !Number.isFinite(num)) return fallback;
    return Math.max(5, Math.min(240, Math.round(num)));
  }, []);

  const clampQuickWords = useCallback((raw: string, fallback: number): number => {
    const num = Number(raw);
    if (!raw.trim() || !Number.isFinite(num)) return fallback;
    return Math.max(5, Math.min(5000, Math.round(num)));
  }, []);

  const clampQuickMinutes = useCallback((raw: string, fallback: number): number => {
    const num = Number(raw);
    if (!raw.trim() || !Number.isFinite(num)) return fallback;
    return Math.max(5, Math.min(300, Math.round(num)));
  }, []);

  const liveTargets: DailyTargets = useMemo(
    () => ({
      english: clampTargetMinutes(targetInputs.english, initialTargets.english),
      coding: clampTargetMinutes(targetInputs.coding, initialTargets.coding),
      reading: clampTargetMinutes(targetInputs.reading, initialTargets.reading),
      fitness: clampTargetMinutes(targetInputs.fitness, initialTargets.fitness),
    }),
    [clampTargetMinutes, initialTargets, targetInputs],
  );

  const totalDailyMinutes =
    liveTargets.english +
    liveTargets.coding +
    liveTargets.reading +
    liveTargets.fitness;

  if (!open) return null;

  const pushCaps = pushInspection?.capabilities ?? null;
  const pushSubscribed = Boolean(
    pushInspection?.subscribed && pushInspection.permission === 'granted',
  );
  let pushBadgeLabel = '检测中…';
  let pushBadgeTone: 'ok' | 'warn' | 'err' | 'muted' = 'muted';
  let pushHint: string | null = null;
  if (pushInspection) {
    if (!pushInspection.capabilities.supported) {
      pushBadgeLabel = '当前环境不支持';
      pushBadgeTone = 'warn';
      pushHint = pushInspection.capabilities.reason ?? '当前浏览器不支持 Web Push';
    } else if (pushInspection.capabilities.installRequired) {
      pushBadgeLabel = '需先添加到主屏幕';
      pushBadgeTone = 'warn';
      pushHint =
        'iPhone 请先在 Safari 点「分享 → 添加到主屏幕」，再从主屏幕图标打开 CompoundOS 后开启（iOS 16.4+ 才支持 Web Push）。';
    } else if (!pushServer?.enabled) {
      pushBadgeLabel = '服务端未配置';
      pushBadgeTone = 'warn';
      pushHint = `服务端推送尚未就绪（VAPID 公钥 ${
        pushServer?.vapidConfigured ? '✓' : '未配置'
      } · 调度器 ${
        pushServer?.schedulerConfigured ? '✓' : '未配置'
      }）。请先按 workers/push-scheduler/README.md 完成 VAPID 与 companion Worker 配置，并在 Supabase 执行 supabase/migration_v3_push.sql。`;
    } else if (pushInspection.permission === 'denied') {
      pushBadgeLabel = '通知权限被拒绝';
      pushBadgeTone = 'err';
      pushHint =
        '通知权限已被拒绝：请到 iPhone「设置 → 通知 → CompoundOS」手动允许，再回来点「刷新状态」后开启后台提醒。';
    } else if (pushSubscribed) {
      pushBadgeLabel = '已开启';
      pushBadgeTone = 'ok';
    } else {
      pushBadgeLabel = '未开启';
      pushBadgeTone = 'muted';
    }
  }
  const pushCanEnable = Boolean(
    pushCaps?.supported &&
      !pushCaps.installRequired &&
      pushServer?.enabled &&
      pushInspection?.permission !== 'denied',
  );

  async function handleEnableBackgroundPush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushError(null);
    setPushInfo(null);
    try {
      const res = await enableBackgroundPush();
      if (!res.ok) {
        setPushError(res.error);
        return;
      }
      setPushInfo(res.message);
      await refreshPushStatus();
      onNotify({ message: 'iPhone 后台推送提醒已开启', tone: 'success' });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisableBackgroundPush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushError(null);
    setPushInfo(null);
    try {
      const res = await disableBackgroundPush();
      if (!res.ok) {
        setPushError(res.error);
        return;
      }
      setPushInfo(res.message);
      await refreshPushStatus();
      onNotify({ message: '后台推送提醒已关闭', tone: 'info' });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleSendTestBackgroundPush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushError(null);
    setPushInfo(null);
    try {
      const res = await sendTestBackgroundPush();
      if (!res.ok) {
        setPushError(res.error);
        return;
      }
      setPushInfo(res.message);
      onNotify({ message: '测试推送已发出', tone: 'success' });
    } finally {
      setPushBusy(false);
    }
  }

  function handleApplyTemplate(targets: DailyTargets) {
    setTargetInputs({
      english: String(targets.english),
      coding: String(targets.coding),
      reading: String(targets.reading),
      fitness: String(targets.fitness),
    });
  }

  function handleTestExternalUrl(rawUrl: string, label: string) {
    const candidate = normalizeOptionalUrlForCheck(rawUrl);
    if (!isValidHttpUrl(candidate)) {
      setError(`请先填写有效的${label}网址（http:// 或 https://）`);
      return;
    }
    window.open(candidate, '_blank', 'noopener,noreferrer');
  }

  async function handleCopyEnvKeys(keys: string) {
    const ok = await copyTextToClipboard(keys);
    if (ok) {
      setCopiedEnvKey(keys);
      onNotify({ message: `已复制环境变量名：${keys}`, tone: 'info' });
      window.setTimeout(() => {
        setCopiedEnvKey((prev) => (prev === keys ? null : prev));
      }, 1800);
    }
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;

    const cleanEnglishUrl = normalizeOptionalUrlForCheck(englishUrl);
    if (cleanEnglishUrl && !isValidHttpUrl(cleanEnglishUrl)) {
      setError('英语学习网站 URL 必须是有效的 http:// 或 https:// 网址');
      setActiveSection('focus');
      return;
    }

    const cleanCodingUrl = normalizeOptionalUrlForCheck(prefsDraft.coding_site_url);
    if (cleanCodingUrl && !isValidHttpUrl(cleanCodingUrl)) {
      setError('编程快捷外链必须是有效的 http:// 或 https:// 网址');
      setActiveSection('focus');
      return;
    }

    const cleanReadingUrl = normalizeOptionalUrlForCheck(prefsDraft.reading_site_url);
    if (cleanReadingUrl && !isValidHttpUrl(cleanReadingUrl)) {
      setError('阅读快捷外链必须是有效的 http:// 或 https:// 网址');
      setActiveSection('focus');
      return;
    }

    const cleanEnglishLabUrl = normalizeOptionalUrlForCheck(prefsDraft.english_lab_url);
    if (cleanEnglishLabUrl && !isValidHttpUrl(cleanEnglishLabUrl)) {
      setError('英语实验精学区 URL 必须是有效的 http:// 或 https:// 网址');
      setActiveSection('focus');
      return;
    }

    const normalizedFocus = {
      english: clampFocusMinutes(
        focusInputs.english,
        DEFAULT_WORKBENCH_PREFERENCES.focus_defaults.english,
      ),
      coding: clampFocusMinutes(
        focusInputs.coding,
        DEFAULT_WORKBENCH_PREFERENCES.focus_defaults.coding,
      ),
      reading: clampFocusMinutes(
        focusInputs.reading,
        DEFAULT_WORKBENCH_PREFERENCES.focus_defaults.reading,
      ),
      fitness: clampFocusMinutes(
        focusInputs.fitness,
        DEFAULT_WORKBENCH_PREFERENCES.focus_defaults.fitness,
      ),
      thinking: clampFocusMinutes(
        focusInputs.thinking,
        DEFAULT_WORKBENCH_PREFERENCES.focus_defaults.thinking,
      ),
    };

    const normalizedQuickWords = clampQuickWords(
      englishQuickWordsInput,
      DEFAULT_WORKBENCH_PREFERENCES.english_quick_words,
    );
    const normalizedQuickMinutes = clampQuickMinutes(
      englishQuickMinutesInput,
      DEFAULT_WORKBENCH_PREFERENCES.english_quick_minutes,
    );

    const nextPrefs: WorkbenchPreferences = {
      ...prefsDraft,
      english_quick_words: normalizedQuickWords,
      english_quick_minutes: normalizedQuickMinutes,
      focus_defaults: normalizedFocus,
      coding_site_url: cleanCodingUrl,
      reading_site_url: cleanReadingUrl,
      english_lab_url: cleanEnglishLabUrl,
    };

    setSaving(true);
    setError(null);

    // Always persist immediately to reactive client store so UI updates zero-latency
    saveLocalWorkbenchPreferences(nextPrefs);
    saveLocalCoreSettingsOverride({
      ...(cleanEnglishUrl ? { english_site_url: cleanEnglishUrl } : {}),
      daily_targets: liveTargets,
    });

    try {
      const body: PatchSettingsRequest = {
        english_site_url: cleanEnglishUrl,
        daily_targets: liveTargets,
        preferences: nextPrefs,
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

      if (res.status === 503 || (data && !data.ok && data.code === 'SUPABASE_NOT_CONFIGURED')) {
        invalidateApiCache([
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.settings,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      await onSettingsSaved();
        onNotify({
          message: '工作台设置已在当前设备保存并生效（云端 Supabase 未配置）',
          tone: 'success',
        });
        onClose();
        return;
      }

      if (!res.ok || !data || !data.ok) {
        setError(
          data && !data.ok && data.error
            ? data.error
            : '保存云端设置失败，本地偏好已更新',
        );
        return;
      }

      invalidateApiCache([
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.settings,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      await onSettingsSaved();
      onNotify({ message: '系统设置与工作台偏好已保存', tone: 'success' });
      onClose();
    } catch {
      onNotify({
        message: '本地偏好已生效（网络离线，暂未同步至云端）',
        tone: 'info',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handleExportFullBackupJson() {
    if (exportingJson) return;
    setExportingJson(true);
    try {
      const res = await fetch('/api/settings/backup', { cache: 'no-store' });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const payload = (await res.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!res.ok || !payload || payload.ok !== true) {
        onNotify({ message: '生成全站备份失败，请稍后重试', tone: 'error' });
        return;
      }

      const enriched = {
        ...payload,
        client_preferences: getClientWorkbenchPreferences(),
        client_daily_targets: liveTargets,
        client_english_site_url: englishUrl,
      };
      const blob = new Blob([JSON.stringify(enriched, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const dateTag = getTodaySGT();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `compoundos-backup-${dateTag}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      onNotify({
        message: '已导出全站 JSON 数据与偏好备份快照',
        tone: 'success',
      });
    } catch {
      onNotify({ message: '导出备份失败，请检查网络连接', tone: 'error' });
    } finally {
      setExportingJson(false);
    }
  }

  async function handleSelectBackupFile(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { data?: Record<string, unknown> };
      const dataObj = parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object'
        ? parsed.data
        : null;
      if (!dataObj) {
        onNotify({ message: '备份文件缺少 data 字段，请上传 CompoundOS 导出的 JSON', tone: 'error' });
        return;
      }

      const res = await fetch('/api/settings/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dry_run: true, data: dataObj }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const preview = (await res.json().catch(() => null)) as {
        ok?: boolean;
        total_rows?: number;
        counts?: Record<string, number>;
        error?: string;
      } | null;

      if (!res.ok || !preview?.ok) {
        onNotify({ message: preview?.error ?? '备份校验失败', tone: 'error' });
        return;
      }

      setRestorePreview({
        fileName: file.name,
        totalRows: preview.total_rows ?? 0,
        counts: preview.counts ?? {},
        rawData: dataObj,
      });
    } catch {
      onNotify({ message: '读取备份 JSON 失败，请确认文件未损坏', tone: 'error' });
    } finally {
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  }

  async function handleConfirmRestoreBackup() {
    if (!restorePreview || restoringJson) return;
    setRestoringJson(true);
    try {
      const res = await fetch('/api/settings/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dry_run: false, data: restorePreview.rawData }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const result = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !result?.ok) {
        onNotify({ message: result?.error ?? '备份恢复失败', tone: 'error' });
        return;
      }
      invalidateApiCache();
      setRestorePreview(null);
      onNotify({ message: '云端数据已按备份快照幂等恢复，刷新即可同步最新视图', tone: 'success' });
    } catch {
      onNotify({ message: '网络异常，备份恢复中断', tone: 'error' });
    } finally {
      setRestoringJson(false);
    }
  }

  async function handleExportAllAnkiCsv() {
    if (exportingAnki) return;
    setExportingAnki(true);
    try {
      const res = await fetch('/api/vocab/export?deck=all', {
        cache: 'no-store',
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as
          | ApiErrorResponse
          | null;
        onNotify({
          message: errData?.error || '导出 Anki CSV 失败（词库可能为空或未连接）',
          tone: 'info',
        });
        return;
      }
      const blob = await res.blob();
      const dateTag = getTodaySGT();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `compoundos-anki-all-${dateTag}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      onNotify({
        message: '已导出全词库 Anki CSV（UTF-8 BOM）',
        tone: 'success',
      });
    } catch {
      onNotify({ message: '导出 Anki CSV 失败', tone: 'error' });
    } finally {
      setExportingAnki(false);
    }
  }

  function handleResetDefaults() {
    const defaults = sanitizeWorkbenchPreferences(undefined);
    setPrefsDraft(defaults);
    setEnglishQuickWordsInput(String(defaults.english_quick_words));
    setEnglishQuickMinutesInput(String(defaults.english_quick_minutes));
    setFocusInputs({
      english: String(defaults.focus_defaults.english),
      coding: String(defaults.focus_defaults.coding),
      reading: String(defaults.focus_defaults.reading),
      fitness: String(defaults.focus_defaults.fitness),
      thinking: String(defaults.focus_defaults.thinking),
    });
    setTargetInputs({
      english: String(DEFAULT_DAILY_TARGETS.english),
      coding: String(DEFAULT_DAILY_TARGETS.coding),
      reading: String(DEFAULT_DAILY_TARGETS.reading),
      fitness: String(DEFAULT_DAILY_TARGETS.fitness),
    });
    onNotify({
      message: '已恢复出厂推荐参数，点击底部「保存设置」即可写入',
      tone: 'info',
    });
  }

  function handleResetTimers() {
    resetLocalTimersStorage();
    onResetPomodoro?.();
    void cancelTimerPush(PUSH_TAG_POMODORO);
    void cancelTimerPush(PUSH_TAG_FITNESS_REST);
    onNotify({
      message: '已重置本地番茄钟、组间休息计时与云端定时推送',
      tone: 'success',
    });
  }

  async function handleLockWorkbench() {
    if (lockingSession) return;
    setLockingSession(true);
    try {
      await fetch('/api/auth', { method: 'DELETE' });
      clearEnglishLabLocalAuth();
      onClose();
      onLocked?.();
      onNotify({ message: '工作台已安全锁定', tone: 'info' });
    } catch {
      onNotify({ message: '锁定请求失败，请重试', tone: 'error' });
    } finally {
      setLockingSession(false);
    }
  }

  function resolveChannelBadge(id: 'supabase' | SyncChannel): {
    label: string;
    tone: 'ok' | 'warn' | 'err' | 'muted';
    detail?: string | null;
  } {
    if (id === 'supabase') {
      if (diagnostics?.supabase_configured) {
        return { label: '已连接云端', tone: 'ok' };
      }
      return {
        label: '本地演示模式',
        tone: 'warn',
        detail: '尚未配置 SUPABASE_URL，当前设置自动存于浏览器本地',
      };
    }

    const live = lastSyncStatus?.[id];
    if (live?.status === 'ok') {
      return { label: '同步正常', tone: 'ok', detail: live.ref };
    }
    if (live?.status === 'error') {
      return { label: '同步异常', tone: 'err', detail: live.error };
    }

    if (id === 'notion') {
      if (notionProbe?.checked && notionProbe.ok) {
        return {
          label: `在线 · ${notionProbe.dueCount} 待复习`,
          tone: 'ok',
        };
      }
      if (diagnostics?.notion_configured) {
        return {
          label: notionProbe?.warning ? '需检查配置' : '密钥已就绪',
          tone: notionProbe?.warning ? 'warn' : 'ok',
          detail: notionProbe?.warning,
        };
      }
      return { label: '未配置', tone: 'muted' };
    }

    const envConfigured =
      id === 'sheets'
        ? diagnostics?.google_sheets_configured
        : id === 'docs'
          ? diagnostics?.google_docs_configured
          : diagnostics?.n8n_configured;

    if (envConfigured) {
      return { label: '密钥已配置', tone: 'ok' };
    }
    return { label: '未配置', tone: 'muted' };
  }

  const configuredChannelsCount = diagnostics
    ? [
        diagnostics.supabase_configured,
        diagnostics.notion_configured,
        diagnostics.google_sheets_configured,
        diagnostics.google_docs_configured,
        diagnostics.n8n_configured,
      ].filter(Boolean).length
    : 0;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      closeDisabled={saving}
      ariaLabel="CompoundOS 系统设置与控制中心"
      panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl"
    >
      <form
        onSubmit={handleSave}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {/* ================================================================ */}
        {/* Modal Header                                                     */}
        {/* ================================================================ */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#ffb627]/35 border-b-[3px] border-b-[#6e4605] bg-gradient-to-b from-[#3d2d14] to-[#281e0e] text-[#ffc44d] shadow-[inset_0_1px_0_rgba(255,232,175,0.22)]"
              aria-hidden="true"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#f7f8fc]">
                  系统设置与控制中心
                </h2>
                {loading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ffb627]" />
                )}
              </div>
              <p className="truncate text-xs text-[#98a2be]">
                管理四支柱目标规则、专注音效外链、外部同步诊断与数据备份
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="关闭设置"
            aria-label="关闭设置"
            className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ================================================================ */}
        {/* 2-Pane Responsive Body (Left Nav on md+ / Top Tabs on Mobile)    */}
        {/* ================================================================ */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Section Switcher */}
          <div className="shrink-0 border-b border-white/[0.08] bg-[#161925] px-3 py-2.5 md:w-[204px] md:border-b-0 md:border-r md:p-3">
            <div
              role="tablist"
              aria-label="设置分区"
              className="grid grid-cols-4 gap-1.5 md:flex md:flex-col md:gap-1.5"
            >
              {SECTION_TABS.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveSection(sec.id)}
                    className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-center transition md:min-h-[44px] md:flex-row md:justify-start md:gap-2.5 md:px-3 md:py-2.5 md:text-left ${
                      active
                        ? 'border border-white/[0.12] border-b-2 border-b-black/50 bg-[#23283b] font-bold text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                        : 'border border-transparent font-medium text-[#98a2be] hover:bg-white/[0.04] hover:text-[#f7f8fc]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-[#ffb627]' : 'text-[#98a2be]'
                      }`}
                    />
                    <span className="truncate text-[11px] md:hidden">
                      {sec.shortLabel}
                    </span>
                    <span className="hidden truncate text-xs md:inline">
                      {sec.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {diagnostics && (
              <div className="tactile-well mt-4 hidden rounded-xl p-3 md:block">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#c4cbe0]">已接入通道</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      configuredChannelsCount > 0 ? 'text-[#3de0b6]' : 'text-[#98a2be]'
                    }`}
                  >
                    {configuredChannelsCount}/5
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1d202e]">
                  <div
                    className="h-full rounded-full bg-[#2dd4a8] transition-[width] duration-300"
                    style={{ width: `${(configuredChannelsCount / 5) * 100}%` }}
                  />
                </div>
                <p className="mt-2 font-mono text-[10.5px] text-[#98a2be]">
                  时区 {diagnostics.display_timezone}
                </p>
              </div>
            )}
          </div>

          {/* Right Scrollable Content Pane */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-[#ff5c5c]/40 bg-[#ff5c5c]/14 px-3.5 py-2.5 text-xs text-[#ffb3b3]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#ff5c5c]" />
                <span>{error}</span>
              </div>
            )}

            {/* ============================================================ */}
            {/* SECTION 1: 目标与规则 (Daily Targets + Fitness & English)     */}
            {/* ============================================================ */}
            {activeSection === 'targets' && (
              <div className="space-y-5">
                {/* 1A. Daily Pillar Targets + Proportional Allocation Bar */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#f7f8fc]">
                        每日四大支柱目标时长
                      </h3>
                      <p className="mt-0.5 text-xs text-[#98a2be]">
                        决定首页四环满贯阈值与 90 天热力图的完美日判定
                      </p>
                    </div>
                    <span className="rounded-lg border border-[#ffb627]/30 bg-[#ffb627]/14 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#ffd275]">
                      日总计 {totalDailyMinutes}m（
                      {(totalDailyMinutes / 60).toFixed(1)}h）
                    </span>
                  </div>

                  {/* Quick Target Presets */}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {TARGET_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl.targets)}
                        className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
                      >
                        <span>{tpl.label}</span>
                        <span className="font-mono text-[10.5px] text-[#98a2be]">
                          {tpl.subtitle}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* 4 Pillar Inputs */}
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {CORE_PILLAR_ORDER.map((pillar) => {
                      const meta = PILLAR_META[pillar];
                      return (
                        <div
                          key={pillar}
                          className={`tactile-well rounded-xl border p-3 ${meta.accentBorder}`}
                        >
                          <label
                            htmlFor={`target-${pillar}`}
                            className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
                          >
                            <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                            <span>{meta.shortLabel}</span>
                          </label>
                          <div className="mt-2 flex items-center gap-1.5">
                            <input
                              id={`target-${pillar}`}
                              type="number"
                              min={5}
                              max={300}
                              value={targetInputs[pillar]}
                              onChange={(e) =>
                                setTargetInputs((prev) => ({
                                  ...prev,
                                  [pillar]: e.target.value,
                                }))
                              }
                              onBlur={() =>
                                setTargetInputs((prev) => ({
                                  ...prev,
                                  [pillar]: String(
                                    clampTargetMinutes(
                                      prev[pillar],
                                      initialTargets[pillar],
                                    ),
                                  ),
                                }))
                              }
                              className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 font-mono text-sm font-bold tabular-nums sm:min-h-0 sm:h-9"
                            />
                            <span
                              className={`font-mono text-xs font-semibold ${meta.accentText}`}
                            >
                              {meta.targetSuffix}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Time-Allocation Stacked Bar Visualization */}
                  {totalDailyMinutes > 0 && (
                    <div className="tactile-well mt-3 rounded-xl p-3">
                      <div className="flex items-center justify-between text-[11px] text-[#98a2be]">
                        <span>每日投入结构配比预览</span>
                        <span className="font-mono tabular-nums">
                          周基准 {Math.round((totalDailyMinutes * 7) / 60)}h
                        </span>
                      </div>
                      <div className="mt-2 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-[#1d202e] p-[1px]">
                        {CORE_PILLAR_ORDER.map((pillar) => {
                          const pct =
                            (liveTargets[pillar] / totalDailyMinutes) * 100;
                          return (
                            <div
                              key={pillar}
                              style={{ width: `${pct}%` }}
                              className={`h-full first:rounded-l-full last:rounded-r-full transition-[width] duration-300 ${PILLAR_BAR_COLORS[pillar]}`}
                              title={`${PILLAR_META[pillar].shortLabel} ${liveTargets[pillar]}m (${Math.round(pct)}%)`}
                            />
                          );
                        })}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums text-[#c4cbe0]">
                        {CORE_PILLAR_ORDER.map((pillar) => (
                          <span
                            key={pillar}
                            className="inline-flex items-center gap-1.5"
                          >
                            <span
                              className={`h-2 w-2 rounded-[3px] ${PILLAR_BAR_COLORS[pillar]}`}
                            />
                            <span>{PILLAR_META[pillar].shortLabel}</span>
                            <span className="font-mono text-[#98a2be]">
                              {Math.round(
                                (liveTargets[pillar] / totalDailyMinutes) * 100,
                              )}
                              %
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 1B. Fitness Rules */}
                <div className="border-t border-white/[0.08] pt-4">
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    体能健身默认规则
                  </h3>
                  <p className="mt-0.5 text-xs text-[#98a2be]">
                    驱动今日智能分化推荐、组间倒计时默认秒数与近 7 天肌群容量目标
                  </p>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="tactile-well rounded-xl p-3">
                      <span className="block text-xs font-semibold text-[#c4cbe0]">
                        默认训练分化体系
                      </span>
                      <div className="mt-2 grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'bro4', label: '四分化·胸背腿肩' },
                            { id: 'ppl', label: '推拉腿 · PPL' },
                          ] as Array<{ id: FitnessDefaultScheme; label: string }>
                        ).map((opt) => {
                          const active =
                            prefsDraft.fitness_default_scheme === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setPrefsDraft((p) => ({
                                  ...p,
                                  fitness_default_scheme: opt.id,
                                }))
                              }
                              className={`min-h-[40px] whitespace-nowrap rounded-lg px-2 text-[11.5px] font-bold transition sm:min-h-0 sm:h-8 ${
                                active
                                  ? 'border border-[#2dd4a8]/45 bg-[#2dd4a8]/16 text-[#3de0b6]'
                                  : 'border border-white/[0.08] bg-[#1d202e] text-[#98a2be] hover:text-[#f7f8fc]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="tactile-well rounded-xl p-3">
                      <span className="block text-xs font-semibold text-[#c4cbe0]">
                        默认组间休息时长
                      </span>
                      <div className="mt-2 grid grid-cols-4 gap-1.5">
                        {REST_SECOND_PRESETS.map((sec) => {
                          const active =
                            prefsDraft.fitness_default_rest_seconds === sec;
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() =>
                                setPrefsDraft((p) => ({
                                  ...p,
                                  fitness_default_rest_seconds: sec,
                                }))
                              }
                              className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition sm:min-h-0 sm:h-8 ${
                                active
                                  ? 'border border-[#ffb627]/45 bg-[#ffb627]/16 text-[#ffc44d]'
                                  : 'border border-white/[0.08] bg-[#1d202e] text-[#98a2be] hover:text-[#f7f8fc]'
                              }`}
                            >
                              {sec}s
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="tactile-well rounded-xl p-3">
                      <span className="block text-xs font-semibold text-[#c4cbe0]">
                        单肌群近 7 天目标有效组数
                      </span>
                      <div className="mt-2 grid grid-cols-3 gap-1.5">
                        {WEEKLY_MUSCLE_SETS_PRESETS.map((sets) => {
                          const active =
                            prefsDraft.fitness_weekly_muscle_target_sets === sets;
                          return (
                            <button
                              key={sets}
                              type="button"
                              onClick={() =>
                                setPrefsDraft((p) => ({
                                  ...p,
                                  fitness_weekly_muscle_target_sets: sets,
                                }))
                              }
                              className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition sm:min-h-0 sm:h-8 ${
                                active
                                  ? 'border border-[#2dd4a8]/45 bg-[#2dd4a8]/16 text-[#3de0b6]'
                                  : 'border border-white/[0.08] bg-[#1d202e] text-[#98a2be] hover:text-[#f7f8fc]'
                              }`}
                            >
                              {sets} 组/周
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefsDraft.fitness_auto_rest}
                      onClick={() =>
                        setPrefsDraft((p) => ({
                          ...p,
                          fitness_auto_rest: !p.fitness_auto_rest,
                        }))
                      }
                      className="tactile-well flex min-h-[56px] items-center justify-between gap-3 rounded-xl p-3 text-left transition hover:border-white/[0.15]"
                    >
                      <div>
                        <span className="block text-xs font-bold text-[#f7f8fc]">
                          记完一组自动开启组休
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[#98a2be]">
                          保存顶组后无缝启动环形计时器
                        </span>
                      </div>
                      <span
                        className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                          prefsDraft.fitness_auto_rest
                            ? 'bg-[#2dd4a8]'
                            : 'bg-[#252a3d]'
                        }`}
                      >
                        <span
                          className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                            prefsDraft.fitness_auto_rest
                              ? 'translate-x-5'
                              : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </div>

                {/* 1C. English Practice Defaults */}
                <div className="border-t border-white/[0.08] pt-4">
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    英语实战默认参数
                  </h3>
                  <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="tactile-well rounded-xl p-3">
                      <label
                        htmlFor="pref-en-words"
                        className="block text-xs font-semibold text-[#c4cbe0]"
                      >
                        速记默认词数
                      </label>
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          id="pref-en-words"
                          type="number"
                          inputMode="numeric"
                          min={5}
                          max={5000}
                          value={englishQuickWordsInput}
                          onChange={(e) =>
                            setEnglishQuickWordsInput(e.target.value)
                          }
                          onBlur={() => {
                            const clamped = clampQuickWords(
                              englishQuickWordsInput,
                              DEFAULT_WORKBENCH_PREFERENCES.english_quick_words,
                            );
                            setEnglishQuickWordsInput(String(clamped));
                            setPrefsDraft((p) => ({
                              ...p,
                              english_quick_words: clamped,
                            }));
                          }}
                          className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 font-mono text-sm font-bold tabular-nums sm:min-h-0 sm:h-8"
                        />
                        <span className="text-xs text-[#98a2be]">词</span>
                      </div>
                    </div>

                    <div className="tactile-well rounded-xl p-3">
                      <label
                        htmlFor="pref-en-mins"
                        className="block text-xs font-semibold text-[#c4cbe0]"
                      >
                        速记默认时长
                      </label>
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          id="pref-en-mins"
                          type="number"
                          inputMode="numeric"
                          min={5}
                          max={300}
                          value={englishQuickMinutesInput}
                          onChange={(e) =>
                            setEnglishQuickMinutesInput(e.target.value)
                          }
                          onBlur={() => {
                            const clamped = clampQuickMinutes(
                              englishQuickMinutesInput,
                              DEFAULT_WORKBENCH_PREFERENCES.english_quick_minutes,
                            );
                            setEnglishQuickMinutesInput(String(clamped));
                            setPrefsDraft((p) => ({
                              ...p,
                              english_quick_minutes: clamped,
                            }));
                          }}
                          className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 font-mono text-sm font-bold tabular-nums sm:min-h-0 sm:h-8"
                        />
                        <span className="text-xs text-[#98a2be]">分</span>
                      </div>
                    </div>

                    <div className="tactile-well rounded-xl p-3">
                      <span className="block text-xs font-semibold text-[#c4cbe0]">
                        造句机默认抽词量
                      </span>
                      <div className="mt-2 grid grid-cols-3 gap-1.5">
                        {DRAW_COUNT_PRESETS.map((cnt) => {
                          const active = prefsDraft.english_draw_count === cnt;
                          return (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() =>
                                setPrefsDraft((p) => ({
                                  ...p,
                                  english_draw_count: cnt,
                                }))
                              }
                              className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition sm:min-h-0 sm:h-8 ${
                                active
                                  ? 'border border-[#4da6ff]/45 bg-[#4da6ff]/16 text-[#7cc2ff]'
                                  : 'border border-white/[0.08] bg-[#1d202e] text-[#98a2be] hover:text-[#f7f8fc]'
                              }`}
                            >
                              {cnt}词
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 1D. V8 Atomic Habits If-Then Implementation Intentions */}
                <div className="border-t border-white/[0.08] pt-4">
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    四大支柱 If-Then 实施意图（原子习惯·显而易见）
                  </h3>
                  <p className="mt-0.5 text-xs text-[#98a2be]">
                    为每项支柱绑定明确触发情境，例如「吃完晚饭坐回桌前 → 先开编程伴学 2 分钟」
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2">
                    {CORE_PILLAR_ORDER.map((pillar) => {
                      const meta = PILLAR_META[pillar];
                      return (
                        <div key={pillar} className="tactile-well rounded-xl p-3">
                          <label
                            htmlFor={`atomic-cue-${pillar}`}
                            className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
                          >
                            <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                            <span>{meta.shortLabel} 触发线索</span>
                          </label>
                          <input
                            id={`atomic-cue-${pillar}`}
                            type="text"
                            maxLength={160}
                            value={prefsDraft.atomic_cues[pillar]}
                            onChange={(e) =>
                              setPrefsDraft((p) => ({
                                ...p,
                                atomic_cues: {
                                  ...p.atomic_cues,
                                  [pillar]: e.target.value,
                                },
                              }))
                            }
                            placeholder={`当……时 → 先做${meta.shortLabel} 2 分钟破冰…`}
                            className="input-obsidian mt-2 min-h-[40px] w-full rounded-lg px-2.5 text-xs sm:min-h-0 sm:h-9"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================ */}
            {/* SECTION 2: 专注与外链 (Pomodoro Defaults, Sound & Quick URLs)*/}
            {/* ============================================================ */}
            {activeSection === 'focus' && (
              <div className="space-y-5">
                {/* 2A. Per-Pillar Pomodoro Default Durations */}
                <div>
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    各支柱默认番茄钟时长（分钟）
                  </h3>
                  <p className="mt-0.5 text-xs text-[#98a2be]">
                    在首页或各专栏点击「专注」时自动匹配该领域的最佳心流时长
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {ALL_PILLARS.map((pillar) => {
                      const meta = PILLAR_META[pillar];
                      return (
                        <div
                          key={pillar}
                          className="tactile-well rounded-xl p-2.5"
                        >
                          <label
                            htmlFor={`focus-def-${pillar}`}
                            className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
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
                                      DEFAULT_WORKBENCH_PREFERENCES.focus_defaults[
                                        pillar
                                      ],
                                    ),
                                  ),
                                }))
                              }
                              className="input-obsidian min-h-[40px] w-full rounded-lg px-2 font-mono text-xs font-bold tabular-nums sm:min-h-0 sm:h-8"
                            />
                            <span className="font-mono text-[11px] text-[#98a2be]">
                              m
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2B. Sound & Vibration Switches */}
                <div className="border-t border-white/[0.08] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#f7f8fc]">
                        计时音效与触感反馈
                      </h3>
                      <p className="mt-0.5 text-xs text-[#98a2be]">
                        同时作用于全局番茄钟与健身组间休息环形计时器
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => testTimerChime()}
                      className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
                    >
                      <BellRing className="h-3.5 w-3.5 text-[#ffb627]" />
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
                      className="tactile-well flex min-h-[54px] items-center justify-between gap-3 rounded-xl p-3 text-left transition hover:border-white/[0.15]"
                    >
                      <div className="flex items-center gap-2.5">
                        {prefsDraft.timer_sound_enabled ? (
                          <Volume2 className="h-4 w-4 text-[#2dd4a8]" />
                        ) : (
                          <VolumeX className="h-4 w-4 text-[#98a2be]" />
                        )}
                        <div>
                          <span className="block text-xs font-bold text-[#f7f8fc]">
                            到点播放和弦铃声
                          </span>
                          <span className="block text-[11px] text-[#98a2be]">
                            Web Audio 合成，兼容 iOS 后台唤醒
                          </span>
                        </div>
                      </div>
                      <span
                        className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                          prefsDraft.timer_sound_enabled
                            ? 'bg-[#2dd4a8]'
                            : 'bg-[#252a3d]'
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
                      className="tactile-well flex min-h-[54px] items-center justify-between gap-3 rounded-xl p-3 text-left transition hover:border-white/[0.15]"
                    >
                      <div>
                        <span className="block text-xs font-bold text-[#f7f8fc]">
                          移动端震动提醒
                        </span>
                        <span className="block text-[11px] text-[#98a2be]">
                          专注结束或破健身 PR 时触发触觉脉冲
                        </span>
                      </div>
                      <span
                        className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                          prefsDraft.timer_vibration_enabled
                            ? 'bg-[#2dd4a8]'
                            : 'bg-[#252a3d]'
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
                <div className="border-t border-white/[0.08] pt-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#f7f8fc]">
                      各栏目快捷工作台外链
                    </h3>
                    <p className="mt-0.5 text-xs text-[#98a2be]">
                      配置后将在对应栏目顶部展示一键直达按钮
                    </p>
                  </div>

                  {/* English URL */}
                  <div className="tactile-well rounded-xl p-3">
                    <label
                      htmlFor="english-site-url"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
                    >
                      <span className="h-2 w-2 rounded-full bg-[#4da6ff]" />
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
                          if (error) setError(null);
                        }}
                        placeholder="https://cet4.suobai.dpdns.org 或你的英语学习网站"
                        className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleTestExternalUrl(englishUrl, '英语学习网站')
                        }
                        disabled={!englishUrl.trim()}
                        className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40 sm:min-h-0 sm:h-9"
                      >
                        <span>测试跳转</span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#4da6ff]" />
                      </button>
                    </div>
                  </div>

                  {/* Coding URL */}
                  <div className="tactile-well rounded-xl p-3">
                    <label
                      htmlFor="coding-site-url"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
                    >
                      <span className="h-2 w-2 rounded-full bg-[#a78bfa]" />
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
                          if (error) setError(null);
                        }}
                        placeholder="例如 https://leetcode.cn 或 https://github.com"
                        className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleTestExternalUrl(
                            prefsDraft.coding_site_url,
                            '编程快捷外链',
                          )
                        }
                        disabled={!prefsDraft.coding_site_url.trim()}
                        className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40 sm:min-h-0 sm:h-9"
                      >
                        <span>测试跳转</span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#a78bfa]" />
                      </button>
                    </div>
                  </div>

                  {/* Reading URL */}
                  <div className="tactile-well rounded-xl p-3">
                    <label
                      htmlFor="reading-site-url"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
                    >
                      <span className="h-2 w-2 rounded-full bg-[#ffb627]" />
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
                          if (error) setError(null);
                        }}
                        placeholder="例如 https://weread.qq.com 或 https://readwise.io"
                        className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleTestExternalUrl(
                            prefsDraft.reading_site_url,
                            '阅读快捷外链',
                          )
                        }
                        disabled={!prefsDraft.reading_site_url.trim()}
                        className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40 sm:min-h-0 sm:h-9"
                      >
                        <span>测试跳转</span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#ffb627]" />
                      </button>
                    </div>
                  </div>

                  {/* V8 CET-4 Lab Direct URL & Note (Zero Auth Codes) */}
                  <div className="tactile-well space-y-2.5 rounded-xl p-3">
                    <label
                      htmlFor="english-lab-url"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]"
                    >
                      <FlaskConical className="h-3.5 w-3.5 text-[#4da6ff]" />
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
                          if (error) setError(null);
                        }}
                        placeholder="留空则自动使用 ${english_site_url}/lab"
                        className="input-obsidian min-h-[40px] flex-1 rounded-xl px-3 font-mono text-xs sm:min-h-0 sm:h-9"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleTestExternalUrl(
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
                        <ExternalLink className="h-3.5 w-3.5 text-[#4da6ff]" />
                      </button>
                    </div>
                    <p className="font-mono text-[11px] leading-relaxed text-[#98a2be]">
                      回退规则：留空时自动派生为{' '}
                      <span className="text-[#8ac6ff]">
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

                {/* 2C-bis. V8 Multi-AI Launcher Order & Selection */}
                <div className="border-t border-white/[0.08] pt-4">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#f7f8fc]">
                    <Sparkles className="h-4 w-4 text-[#ffb627]" />
                    <span>常用 AI 一键直达配置（勾选与排序）</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-[#98a2be]">
                    控制阅读、编程、英语、健身中「复制提示词并打开 AI」按钮的展示与先后顺序
                  </p>

                  <div className="mt-3 space-y-1.5">
                    {prefsDraft.ai_providers_order.map((providerId: AiProviderId, idx: number) => {
                      const meta = AI_PROVIDER_META[providerId];
                      const enabled = prefsDraft.ai_providers_enabled.includes(providerId);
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
                                const has = p.ai_providers_enabled.includes(providerId);
                                if (has && p.ai_providers_enabled.length <= 1) {
                                  return p;
                                }
                                return {
                                  ...p,
                                  ai_providers_enabled: has
                                    ? p.ai_providers_enabled.filter((id) => id !== providerId)
                                    : [...p.ai_providers_enabled, providerId],
                                };
                              });
                            }}
                            className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2.5 text-left sm:min-h-[34px]"
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                enabled
                                  ? 'border-[#2dd4a8] bg-[#2dd4a8] text-[#081e18]'
                                  : 'border-white/20 bg-[#131621]'
                              }`}
                            >
                              {enabled && <Check className="h-3 w-3 stroke-[3]" />}
                            </span>
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 shrink-0 rounded-full ${meta.accentDot}`}
                            />
                            <span className="text-xs font-bold text-[#f7f8fc]">
                              {meta.name}
                            </span>
                            <span className="hidden truncate font-mono text-[10.5px] text-[#98a2be] sm:inline">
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
                    })}
                  </div>
                </div>

                {/* 2D. iPhone Background Web Push */}
                <div className="border-t border-white/[0.08] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#f7f8fc]">
                        <Smartphone className="h-4 w-4 text-[#2dd4a8]" />
                        <span>iPhone 后台推送提醒</span>
                      </h3>
                      <p className="mt-0.5 text-xs text-[#98a2be]">
                        番茄钟或组间休息结束时，即使锁屏或切到后台，也由云端精准触发系统通知（iOS 16.4+ 主屏幕 PWA）
                      </p>
                    </div>

                    {pushBadgeTone === 'ok' ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-2 py-0.5 text-[11px] font-semibold text-[#5ce8c3]">
                        <CheckCircle2 className="h-3 w-3 text-[#2dd4a8]" />
                        <span>{pushBadgeLabel}</span>
                      </span>
                    ) : pushBadgeTone === 'warn' ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#ffb627]/35 bg-[#ffb627]/14 px-2 py-0.5 text-[11px] font-semibold text-[#ffd275]">
                        <AlertCircle className="h-3 w-3 text-[#ffb627]" />
                        <span>{pushBadgeLabel}</span>
                      </span>
                    ) : pushBadgeTone === 'err' ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#ff5c5c]/35 bg-[#ff5c5c]/14 px-2 py-0.5 text-[11px] font-semibold text-[#ff9b9b]">
                        <AlertCircle className="h-3 w-3 text-[#ff5c5c]" />
                        <span>{pushBadgeLabel}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.09] bg-[#1d202e] px-2 py-0.5 text-[11px] text-[#98a2be]">
                        <MinusCircle className="h-3 w-3" />
                        <span>{pushBadgeLabel}</span>
                      </span>
                    )}
                  </div>

                  <div className="tactile-well mt-3 space-y-3 rounded-2xl p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#98a2be]">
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
                      <div className="flex items-start gap-2 rounded-xl border border-[#ff5c5c]/40 bg-[#ff5c5c]/14 px-3 py-2 text-xs text-[#ffb3b3]">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ff5c5c]" />
                        <span className="break-words">{pushError}</span>
                      </div>
                    )}

                    {pushInfo && (
                      <div className="flex items-start gap-2 rounded-xl border border-[#2dd4a8]/35 bg-[#2dd4a8]/12 px-3 py-2 text-xs text-[#8af0d4]">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2dd4a8]" />
                        <span>{pushInfo}</span>
                      </div>
                    )}

                    {pushHint && (
                      <p className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/10 px-3 py-2 text-[11.5px] leading-relaxed text-[#ffd275]">
                        {pushHint}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {pushSubscribed ? (
                        <>
                          <button
                            type="button"
                            disabled={pushBusy}
                            onClick={() => void handleSendTestBackgroundPush()}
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
                            onClick={() => void handleDisableBackgroundPush()}
                            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:h-9"
                          >
                            <span>取消后台提醒</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={pushBusy || pushLoading || !pushCanEnable}
                          onClick={() => void handleEnableBackgroundPush()}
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
                        onClick={() =>
                          void refreshPushStatus({ clearMessages: true })
                        }
                        className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-9"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 text-[#2dd4a8] ${
                            pushLoading ? 'animate-spin' : ''
                          }`}
                        />
                        <span>重新检测</span>
                      </button>
                    </div>

                    {/* Daily Fixed-Time Blind-Box Review Push Scheduler */}
                    <div className="rounded-xl border border-white/[0.08] bg-[#131621]/75 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-[#f7f8fc]">
                            每日固定时段 · 旧知盲盒复习推送
                          </span>
                          <p className="mt-0.5 text-[11px] text-[#98a2be]">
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
                              const next = { ...dailyReviewPush, time: e.target.value || '20:30' };
                              setDailyReviewPush(next);
                              saveDailyReviewPushPref(next);
                              if (next.enabled && pushSubscribed) {
                                void scheduleDailyReviewPush(next.time, notionProbe?.dueCount);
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
                                const nextPref = { ...dailyReviewPush, enabled: nextEnabled };
                                setDailyReviewPush(nextPref);
                                saveDailyReviewPushPref(nextPref);
                                if (nextEnabled) {
                                  const ok = await scheduleDailyReviewPush(
                                    nextPref.time,
                                    notionProbe?.dueCount,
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

                    <p className="text-[11px] leading-relaxed text-[#98a2be]">
                      诚实提示：iOS 系统推送在开启侧边静音拨片时仍可能被静音，建议同时保留横幅/锁屏显示；前台运行时会继续播放网页和弦提示音，后台推送作为兜底闭环。首次使用请先在
                      Safari「分享 → 添加到主屏幕」，再从主屏幕图标打开本页（需 iOS
                      16.4+）。
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================ */}
            {/* SECTION 3: 同步与连接 (Live Diagnostics & Channel Health)    */}
            {/* ============================================================ */}
            {activeSection === 'integrations' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#f7f8fc]">
                      数据底座与四路同步健康诊断
                    </h3>
                    <p className="mt-0.5 text-xs text-[#98a2be]">
                      实时检测服务端环境变量配置与最近一次结账多写状态
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={probing}
                    onClick={() => {
                      setProbing(true);
                      void probeSystemHealth(false);
                    }}
                    className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-[#2dd4a8] ${
                        probing ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{probing ? '检测中…' : '重新检测'}</span>
                  </button>
                </div>

                <div className="tactile-well divide-y divide-white/[0.07] rounded-2xl px-4">
                  {INTEGRATION_CHANNELS.map((ch) => {
                    const badge = resolveChannelBadge(ch.id);
                    const isCopied = copiedEnvKey === ch.envKeys;

                    return (
                      <div key={ch.id} className="py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#f7f8fc]">
                            {ch.name}
                          </span>

                          {badge.tone === 'ok' ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-2 py-0.5 text-[11px] font-semibold text-[#5ce8c3]">
                              <CheckCircle2 className="h-3 w-3 text-[#2dd4a8]" />
                              <span>{badge.label}</span>
                            </span>
                          ) : badge.tone === 'warn' ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#ffb627]/35 bg-[#ffb627]/14 px-2 py-0.5 text-[11px] font-semibold text-[#ffd275]">
                              <AlertCircle className="h-3 w-3 text-[#ffb627]" />
                              <span>{badge.label}</span>
                            </span>
                          ) : badge.tone === 'err' ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#ff5c5c]/35 bg-[#ff5c5c]/14 px-2 py-0.5 text-[11px] font-semibold text-[#ff9b9b]">
                              <AlertCircle className="h-3 w-3 text-[#ff5c5c]" />
                              <span>{badge.label}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.09] bg-[#1d202e] px-2 py-0.5 text-[11px] text-[#98a2be]">
                              <MinusCircle className="h-3 w-3" />
                              <span>{badge.label}</span>
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-xs leading-relaxed text-[#c4cbe0]">
                          {ch.desc}
                        </p>

                        {badge.detail && (
                          <p className="mt-1 break-all text-[11px] text-[#ffc44d]">
                            {badge.detail}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <code className="break-all rounded bg-[#1d202e] px-2 py-1 font-mono text-[10.5px] text-[#98a2be]">
                            {ch.envKeys}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyEnvKeys(ch.envKeys)}
                            className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-[11px] sm:min-h-0 sm:h-7"
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3 w-3 text-[#2dd4a8]" />
                                <span className="text-[#3de0b6]">已复制</span>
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
                  <div className="tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs text-[#c4cbe0]">
                    <span>时间与日历结算口径</span>
                    <span className="font-mono text-[11px] text-[#98a2be]">
                      展示 {diagnostics.display_timezone} · 服务端{' '}
                      {diagnostics.server_timezone}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* ============================================================ */}
            {/* SECTION 4: 数据与安全 (Backup, Anki Export, Cache & PIN)     */}
            {/* ============================================================ */}
            {activeSection === 'data' && (
              <div className="space-y-5">
                {/* 4A. Data Export & Snapshot */}
                <div>
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    个人数据资产导出与快照备份
                  </h3>
                  <p className="mt-0.5 text-xs text-[#98a2be]">
                    你的所有复利流水、词卡、路线图、书架与力量训练数据均可随时无损迁出
                  </p>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="tactile-well flex flex-col justify-between gap-3 rounded-xl p-3.5">
                      <div>
                        <span className="text-xs font-bold text-[#f7f8fc]">
                          全站 JSON 数据快照
                        </span>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[#98a2be]">
                          打包导出战利品、专注记录、词库、编程课题、书架、健身日志与工作台偏好。
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={exportingJson}
                        onClick={() => void handleExportFullBackupJson()}
                        className="btn-secondary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
                      >
                        {exportingJson ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-[#ffb627]" />
                        )}
                        <span>下载 JSON 完整备份</span>
                      </button>

                      <div className="border-t border-white/[0.06] pt-2.5">
                        <input
                          ref={restoreInputRef}
                          type="file"
                          accept="application/json,.json"
                          className="hidden"
                          onChange={(e) => void handleSelectBackupFile(e.target.files?.[0] ?? null)}
                        />
                        {!restorePreview ? (
                          <button
                            type="button"
                            onClick={() => restoreInputRef.current?.click()}
                            className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/15 bg-white/[0.02] px-3 text-[11.5px] font-medium text-[#b9c1d6] transition-colors hover:border-[#2dd4a8]/45 hover:text-[#f7f8fc]"
                          >
                            <Upload className="h-3.5 w-3.5 text-[#2dd4a8]" />
                            <span>导入 JSON 快照并预览恢复</span>
                          </button>
                        ) : (
                          <div className="space-y-2 rounded-lg border border-[#2dd4a8]/35 bg-[#2dd4a8]/[0.07] p-2.5">
                            <p className="text-[11px] font-semibold text-[#d9f9ef]">
                              已校验「{restorePreview.fileName}」· 共 {restorePreview.totalRows} 条记录
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={restoringJson}
                                onClick={() => void handleConfirmRestoreBackup()}
                                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#2dd4a8] px-2.5 text-[11.5px] font-bold text-[#0e1718] hover:brightness-105 disabled:opacity-60"
                              >
                                {restoringJson ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                                <span>确认幂等恢复</span>
                              </button>
                              <button
                                type="button"
                                disabled={restoringJson}
                                onClick={() => setRestorePreview(null)}
                                className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-white/15 px-2.5 text-[11.5px] text-[#b9c1d6] hover:text-white"
                              >
                                取消
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="tactile-well flex flex-col justify-between gap-3 rounded-xl p-3.5">
                      <div>
                        <span className="text-xs font-bold text-[#f7f8fc]">
                          英语全库 Anki 记忆卡包
                        </span>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[#98a2be]">
                          导出包含四级、技术、推文与日常全部分池的 UTF-8 BOM 标准 CSV 文件。
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={exportingAnki}
                        onClick={() => void handleExportAllAnkiCsv()}
                        className="btn-secondary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
                      >
                        {exportingAnki ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-[#4da6ff]" />
                        )}
                        <span>导出全库 Anki CSV</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4B. Local Maintenance */}
                <div className="border-t border-white/[0.08] pt-4">
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    本地缓存维护与恢复默认
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleResetTimers}
                      className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#4da6ff]" />
                      <span>重置本地计时器状态</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleResetDefaults}
                      className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#ffb627]" />
                      <span>恢复推荐默认参数</span>
                    </button>
                  </div>
                </div>

                {/* 4C. PIN Security & Session Lock */}
                <div className="border-t border-white/[0.08] pt-4">
                  <h3 className="text-sm font-bold text-[#f7f8fc]">
                    访问安全与 PIN 会话锁
                  </h3>
                  <div className="tactile-well mt-2.5 flex flex-col gap-3 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <ShieldCheck
                          className={`h-4 w-4 shrink-0 ${
                            authInfo?.pinRequired || diagnostics?.pin_enabled
                              ? 'text-[#2dd4a8]'
                              : 'text-[#ffb627]'
                          }`}
                        />
                        <span className="text-xs font-bold text-[#f7f8fc]">
                          {authInfo?.pinRequired || diagnostics?.pin_enabled
                            ? 'PIN 访问保护已启用（HttpOnly 会话）'
                            : '当前为免密本地模式（未配置 APP_ACCESS_PIN）'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[#98a2be]">
                        {authInfo?.pinRequired || diagnostics?.pin_enabled
                          ? '在公共设备上使用完毕后，可随时锁定工作台并清除当前登录凭证。'
                          : '公网部署时建议在服务端环境变量设置 APP_ACCESS_PIN 开启个人锁屏保护。'}
                      </p>
                    </div>

                    {authInfo?.pinRequired || diagnostics?.pin_enabled ? (
                      <button
                        type="button"
                        disabled={lockingSession}
                        onClick={() => void handleLockWorkbench()}
                        className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs text-[#ff9b9b] sm:min-h-0 sm:h-9"
                      >
                        {lockingSession ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 text-[#ff5c5c]" />
                        )}
                        <span>立即锁定工作台</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleCopyEnvKeys('APP_ACCESS_PIN')}
                        className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
                      >
                        <Copy className="h-3.5 w-3.5 text-[#ffb627]" />
                        <span>复制 APP_ACCESS_PIN</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ================================================================ */}
        {/* Persistent Save Footer                                           */}
        {/* ================================================================ */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.08] bg-[#161925] px-5 py-3.5 pb-safe">
          <span className="hidden text-xs text-[#98a2be] sm:inline">
            保存后实时同步各专栏默认时长、分化规则与外链入口
          </span>

          <div className="flex w-full items-center justify-end gap-2.5 sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center px-4 text-xs sm:min-h-0 sm:h-10"
            >
              取消
            </button>

            <button
              type="submit"
              disabled={saving}
              className="btn-primary inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 px-5 text-xs font-bold disabled:opacity-45 sm:min-h-0 sm:h-10 sm:flex-none"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>保存中…</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>保存全部设置</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
