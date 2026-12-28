'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ModalShell } from './ModalShell';
import {
  AlertCircle,
  Loader2,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  DEFAULT_DAILY_TARGETS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type ApiErrorResponse,
  type AuthResponse,
  type DailyCorePillar,
  type DailyTargets,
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
import { clearEnglishLabLocalAuth } from '@/lib/learning-loop-storage';
import {
  API_CACHE_KEYS,
  clearApiCache,
  fetchCachedJson,
  invalidateApiCache,
} from '@/lib/client-cache';
import {
  getClientWorkbenchPreferences,
  resetLocalTimersStorage,
  sanitizeOptionalHttpUrl,
  sanitizeWorkbenchPreferences,
  saveLocalCoreSettingsOverride,
  saveLocalWorkbenchPreferences,
} from '@/lib/preferences';
import {
  PUSH_TAG_FITNESS_REST,
  PUSH_TAG_POMODORO,
  cancelTimerPush,
  disableBackgroundPush,
  enableBackgroundPush,
  fetchPushConfig,
  inspectPushStatus,
  loadDailyReviewPushPref,
  sendTestBackgroundPush,
  syncCurrentSubscriptionToServer,
  type DailyReviewPushPref,
  type PushInspection,
} from '@/lib/push-client';
import {
  copyTextToClipboard,
  getTodaySGT,
  isValidHttpUrl,
} from '@/lib/ui-meta';
import {
  SECTION_TABS,
  clampFocusMinutes,
  clampQuickMinutes,
  clampQuickWords,
  clampTargetMinutes,
  normalizeOptionalUrlForCheck,
  type ChannelBadge,
  type RestorePreviewState,
} from './settings/constants';
import { SettingsTargetsSection } from './settings/SettingsTargetsSection';
import { SettingsFocusSection } from './settings/SettingsFocusSection';
import { SettingsIntegrationsSection } from './settings/SettingsIntegrationsSection';
import { SettingsDataSection } from './settings/SettingsDataSection';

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
  const [restorePreview, setRestorePreview] = useState<RestorePreviewState | null>(null);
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

  const liveTargets: DailyTargets = useMemo(
    () => ({
      english: clampTargetMinutes(targetInputs.english, initialTargets.english),
      coding: clampTargetMinutes(targetInputs.coding, initialTargets.coding),
      reading: clampTargetMinutes(targetInputs.reading, initialTargets.reading),
      fitness: clampTargetMinutes(targetInputs.fitness, initialTargets.fitness),
    }),
    [initialTargets, targetInputs],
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
      const parsed = JSON.parse(text) as {
        data?: Record<string, unknown>;
        client_preferences?: unknown;
        client_daily_targets?: DailyTargets;
        client_english_site_url?: string;
      };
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

      const rawClientEnglishUrl =
        typeof parsed.client_english_site_url === 'string'
          ? parsed.client_english_site_url.trim()
          : '';
      const safeClientEnglishUrl = rawClientEnglishUrl
        ? sanitizeOptionalHttpUrl(rawClientEnglishUrl)
        : '';
      if (rawClientEnglishUrl && !safeClientEnglishUrl) {
        onNotify({
          message: '备份中的 client_english_site_url 包含非法协议链接（仅允许 http:// 或 https://），已拒绝导入',
          tone: 'error',
        });
        return;
      }

      setRestorePreview({
        fileName: file.name,
        totalRows: preview.total_rows ?? 0,
        counts: preview.counts ?? {},
        rawData: dataObj,
        clientPreferences: parsed.client_preferences,
        clientDailyTargets: parsed.client_daily_targets,
        clientEnglishSiteUrl: safeClientEnglishUrl || undefined,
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
      if (restorePreview.clientPreferences && typeof restorePreview.clientPreferences === 'object') {
        const sanitizedPrefs = sanitizeWorkbenchPreferences(restorePreview.clientPreferences);
        saveLocalWorkbenchPreferences(sanitizedPrefs);
        setPrefsDraft(sanitizedPrefs);
      }
      const safeEnglishUrl = restorePreview.clientEnglishSiteUrl
        ? sanitizeOptionalHttpUrl(restorePreview.clientEnglishSiteUrl)
        : '';
      if (restorePreview.clientDailyTargets || safeEnglishUrl) {
        saveLocalCoreSettingsOverride({
          ...(restorePreview.clientDailyTargets
            ? { daily_targets: restorePreview.clientDailyTargets }
            : {}),
          ...(safeEnglishUrl ? { english_site_url: safeEnglishUrl } : {}),
        });
      }
      invalidateApiCache();
      setRestorePreview(null);
      onNotify({ message: '云端数据与本机偏好已按备份快照幂等恢复，刷新即可同步最新视图', tone: 'success' });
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
      await fetch('/api/auth?all=1', { method: 'DELETE' });
      clearApiCache();
      clearEnglishLabLocalAuth();
      onClose();
      onLocked?.();
      onNotify({ message: '工作台已安全锁定并吊销全部设备会话', tone: 'info' });
    } catch {
      onNotify({ message: '锁定请求失败，请重试', tone: 'error' });
    } finally {
      setLockingSession(false);
    }
  }

  function resolveChannelBadge(id: 'supabase' | SyncChannel): ChannelBadge {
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
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-amber-accent/35 border-b-[var(--mango-lip)] bg-tint-amber text-amber-ink dark:border-b-[3px] dark:shadow-[inset_0_1px_0_rgba(255,232,175,0.22)]"
              aria-hidden="true"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-ink">
                  系统设置与控制中心
                </h2>
                {loading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-ink" />
                )}
              </div>
              <p className="truncate text-xs text-ink-muted">
                管理四支柱目标规则、专注音效外链、外部同步诊断与数据备份
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="关闭设置"
            aria-label="关闭设置"
            className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ================================================================ */}
        {/* 2-Pane Responsive Body (Left Nav on md+ / Top Tabs on Mobile)    */}
        {/* ================================================================ */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Section Switcher */}
          <div className="shrink-0 border-b border-hairline bg-well px-3 py-2.5 md:w-[204px] md:border-b-0 md:border-r md:p-3">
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
                        ? 'border border-hairline border-b-2 dark:border-b-black/50 bg-surface-raised font-bold text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                        : 'border border-transparent font-medium text-ink-muted hover:bg-[var(--surface-tint-hover)] hover:text-ink'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-amber-ink' : 'text-ink-muted'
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
                  <span className="font-semibold text-ink-2">已接入通道</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      configuredChannelsCount > 0 ? 'text-mint-ink' : 'text-ink-muted'
                    }`}
                  >
                    {configuredChannelsCount}/5
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full bg-mint-accent transition-[width] duration-300"
                    style={{ width: `${(configuredChannelsCount / 5) * 100}%` }}
                  />
                </div>
                <p className="mt-2 font-mono text-[10.5px] text-ink-muted">
                  时区 {diagnostics.display_timezone}
                </p>
              </div>
            )}
          </div>

          {/* Right Scrollable Content Pane */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-coral-accent/40 bg-coral-accent/14 px-3.5 py-2.5 text-xs text-coral-ink">
                <AlertCircle className="h-4 w-4 shrink-0 text-coral-ink" />
                <span>{error}</span>
              </div>
            )}

            {activeSection === 'targets' && (
              <SettingsTargetsSection
                initialTargets={initialTargets}
                liveTargets={liveTargets}
                totalDailyMinutes={totalDailyMinutes}
                targetInputs={targetInputs}
                setTargetInputs={setTargetInputs}
                prefsDraft={prefsDraft}
                setPrefsDraft={setPrefsDraft}
                englishQuickWordsInput={englishQuickWordsInput}
                setEnglishQuickWordsInput={setEnglishQuickWordsInput}
                englishQuickMinutesInput={englishQuickMinutesInput}
                setEnglishQuickMinutesInput={setEnglishQuickMinutesInput}
                onApplyTemplate={handleApplyTemplate}
              />
            )}

            {activeSection === 'focus' && (
              <SettingsFocusSection
                focusInputs={focusInputs}
                setFocusInputs={setFocusInputs}
                prefsDraft={prefsDraft}
                setPrefsDraft={setPrefsDraft}
                englishUrl={englishUrl}
                setEnglishUrl={setEnglishUrl}
                urlInputRef={urlInputRef}
                error={error}
                clearError={() => setError(null)}
                onTestExternalUrl={handleTestExternalUrl}
                pushInspection={pushInspection}
                pushBadgeLabel={pushBadgeLabel}
                pushBadgeTone={pushBadgeTone}
                pushHint={pushHint}
                pushSubscribed={pushSubscribed}
                pushCanEnable={pushCanEnable}
                pushBusy={pushBusy}
                pushLoading={pushLoading}
                pushError={pushError}
                pushInfo={pushInfo}
                onEnablePush={handleEnableBackgroundPush}
                onDisablePush={handleDisableBackgroundPush}
                onSendTestPush={handleSendTestBackgroundPush}
                onRefreshPush={() => refreshPushStatus({ clearMessages: true })}
                dailyReviewPush={dailyReviewPush}
                setDailyReviewPush={setDailyReviewPush}
                dailyReviewPushSaving={dailyReviewPushSaving}
                setDailyReviewPushSaving={setDailyReviewPushSaving}
                notionDueCount={notionProbe?.dueCount}
                onNotify={onNotify}
              />
            )}

            {activeSection === 'integrations' && (
              <SettingsIntegrationsSection
                diagnostics={diagnostics}
                probing={probing}
                copiedEnvKey={copiedEnvKey}
                resolveChannelBadge={resolveChannelBadge}
                onProbe={() => {
                  setProbing(true);
                  void probeSystemHealth(false);
                }}
                onCopyEnvKeys={handleCopyEnvKeys}
                onUnauthorized={onUnauthorized}
                onNotify={onNotify}
                onSyncResolved={() => {
                  invalidateApiCache([
                    API_CACHE_KEYS.dashboard,
                    API_CACHE_KEYS.reviews,
                    '/api/vault',
                  ]);
                  void onSettingsSaved();
                }}
              />
            )}

            {activeSection === 'data' && (
              <SettingsDataSection
                diagnostics={diagnostics}
                pinProtected={Boolean(authInfo?.pinRequired || diagnostics?.pin_enabled)}
                exportingJson={exportingJson}
                exportingAnki={exportingAnki}
                restoringJson={restoringJson}
                lockingSession={lockingSession}
                restorePreview={restorePreview}
                restoreInputRef={restoreInputRef}
                onExportFullBackupJson={handleExportFullBackupJson}
                onSelectBackupFile={handleSelectBackupFile}
                onConfirmRestoreBackup={handleConfirmRestoreBackup}
                onCancelRestorePreview={() => setRestorePreview(null)}
                onExportAllAnkiCsv={handleExportAllAnkiCsv}
                onResetTimers={handleResetTimers}
                onResetDefaults={handleResetDefaults}
                onLockWorkbench={handleLockWorkbench}
                onCopyEnvKeys={handleCopyEnvKeys}
              />
            )}
          </div>
        </div>

        {/* ================================================================ */}
        {/* Persistent Save Footer                                           */}
        {/* ================================================================ */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-hairline bg-well px-5 py-3.5 pb-safe">
          <span className="hidden text-xs text-ink-muted sm:inline">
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
