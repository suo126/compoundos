'use client';

import type {
  ApiErrorResponse,
  PushConfigResponse,
  PushScheduleRequest,
  PushSubscriptionPayload,
} from '@/types/compound';

// ============================================================================
// iOS PWA Web Push — client helper (Service Worker + PushManager + scheduling)
// ============================================================================

export const PUSH_TAG_POMODORO = 'pomodoro';
export const PUSH_TAG_FITNESS_REST = 'fitness-rest';
export const PUSH_TAG_DAILY_REVIEW = 'daily-review-reminder';

const DAILY_REVIEW_PUSH_PREF_KEY = 'compoundos_daily_review_push_v1';

export interface DailyReviewPushPref {
  enabled: boolean;
  /** HH:MM local time, e.g. '20:30' */
  time: string;
}

export function loadDailyReviewPushPref(): DailyReviewPushPref {
  if (typeof window === 'undefined') return { enabled: false, time: '20:30' };
  try {
    const raw = window.localStorage.getItem(DAILY_REVIEW_PUSH_PREF_KEY);
    if (!raw) return { enabled: false, time: '20:30' };
    const rawParsed = JSON.parse(raw) as unknown;
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      return { enabled: false, time: '20:30' };
    }
    const parsed = rawParsed as Partial<DailyReviewPushPref>;
    const validTime =
      typeof parsed.time === 'string' && /^\d{2}:\d{2}$/.test(parsed.time)
        ? parsed.time
        : '20:30';
    return { enabled: Boolean(parsed.enabled), time: validTime };
  } catch {
    return { enabled: false, time: '20:30' };
  }
}

export function saveDailyReviewPushPref(pref: DailyReviewPushPref): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DAILY_REVIEW_PUSH_PREF_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

/**
 * 计算下一次本地 HH:MM 触发时间戳（若今日该时刻已过，则自动滚动到明日同一时刻）。
 */
export function computeNextDailyFireTimestamp(
  timeHHMM: string,
  nowMs: number = Date.now(),
): number {
  const match = timeHHMM.match(/^(\d{2}):(\d{2})$/);
  const hours = match ? Math.min(23, Math.max(0, Number(match[1]))) : 20;
  const minutes = match ? Math.min(59, Math.max(0, Number(match[2]))) : 30;
  const target = new Date(nowMs);
  target.setHours(hours, minutes, 0, 0);
  if (target.getTime() <= nowMs + 60_000) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

const PUSH_ENABLED_FLAG_KEY = 'compoundos_push_enabled_v1';
const PUSH_SUBSCRIPTION_ID_KEY = 'compoundos_push_subscription_id_v1';
const POMODORO_STORAGE_KEY = 'compoundos_pomodoro_v1';
const REST_STORAGE_KEY = 'compoundos_fitness_rest_timer_v1';
const MIN_SCHEDULE_LEAD_MS = 1500;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PILLAR_LABELS: Record<string, string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  fitness: '健身',
  thinking: '思考',
};

export interface PushCapabilities {
  secureContext: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  standalone: boolean;
  ios: boolean;
  supported: boolean;
  /** iOS Safari 标签页内（未添加到主屏幕）无法订阅 Web Push */
  installRequired: boolean;
  reason: string | null;
}

export type PushPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export interface PushInspection {
  capabilities: PushCapabilities;
  permission: PushPermissionState;
  subscribed: boolean;
  endpointTail: string | null;
}

export type PushActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string };

export type PushConfigStatus =
  | (PushConfigResponse & { unauthorized?: false })
  | (ApiErrorResponse & {
      enabled: false;
      publicKey: null;
      vapidConfigured: false;
      schedulerConfigured: false;
      unauthorized?: boolean;
    });

const DEFAULT_UNCONFIGURED_PUSH_CONFIG = {
  ok: false as const,
  error: '读取推送配置失败',
  enabled: false as const,
  publicKey: null,
  vapidConfigured: false as const,
  schedulerConfigured: false as const,
};

function getLocalFlag(): boolean {
  try {
    return window.localStorage.getItem(PUSH_ENABLED_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function setLocalFlag(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(PUSH_ENABLED_FLAG_KEY, '1');
    else window.localStorage.removeItem(PUSH_ENABLED_FLAG_KEY);
  } catch {
    // ignore storage errors
  }
}

function getLocalSubscriptionId(): string | null {
  try {
    const raw = window.localStorage.getItem(PUSH_SUBSCRIPTION_ID_KEY)?.trim();
    return raw && UUID_PATTERN.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

function setLocalSubscriptionId(id: string | null): void {
  try {
    if (id && UUID_PATTERN.test(id)) {
      window.localStorage.setItem(PUSH_SUBSCRIPTION_ID_KEY, id);
    } else {
      window.localStorage.removeItem(PUSH_SUBSCRIPTION_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const mediaMatch = window.matchMedia('(display-mode: standalone)').matches;
    const navigatorStandalone = Boolean(
      (navigator as Navigator & { standalone?: boolean }).standalone,
    );
    return mediaMatch || navigatorStandalone;
  } catch {
    return false;
  }
}

export function getPushCapabilities(): PushCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      secureContext: false,
      serviceWorker: false,
      pushManager: false,
      notification: false,
      standalone: false,
      ios: false,
      supported: false,
      installRequired: false,
      reason: 'SSR',
    };
  }

  const secureContext = window.isSecureContext !== false;
  const serviceWorker = 'serviceWorker' in navigator;
  const pushManager = 'PushManager' in window;
  const notification = 'Notification' in window;
  const standalone = isStandaloneDisplay();
  const ios = isIOSDevice();
  const supported = secureContext && serviceWorker && pushManager && notification;
  const installRequired = supported && ios && !standalone;

  let reason: string | null = null;
  if (!secureContext) {
    reason = '需要 HTTPS 安全上下文';
  } else if (!serviceWorker || !pushManager || !notification) {
    reason = ios
      ? '当前 iOS Safari 不支持 Web Push（需 iOS 16.4+，并从主屏幕图标打开）'
      : '当前浏览器不支持 Service Worker / PushManager / Notification';
  } else if (installRequired) {
    reason = 'iPhone 需先添加到主屏幕并从主屏幕图标打开';
  }

  return {
    secureContext,
    serviceWorker,
    pushManager,
    notification,
    standalone,
    ios,
    supported,
    installRequired,
    reason,
  };
}

export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function keyToBase64Url(buffer: ArrayBuffer | null): string | undefined {
  if (!buffer) return undefined;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function serializeSubscription(
  subscription: PushSubscription,
): PushSubscriptionPayload | null {
  let json: PushSubscriptionJSON | null = null;
  try {
    json = typeof subscription.toJSON === 'function' ? subscription.toJSON() : null;
  } catch {
    json = null;
  }
  const endpoint = json?.endpoint ?? subscription.endpoint;
  const p256dh =
    json?.keys?.p256dh ??
    keyToBase64Url(
      typeof subscription.getKey === 'function'
        ? subscription.getKey('p256dh')
        : null,
    );
  const auth =
    json?.keys?.auth ??
    keyToBase64Url(
      typeof subscription.getKey === 'function' ? subscription.getKey('auth') : null,
    );
  if (!endpoint || !p256dh || !auth) return null;
  return { endpoint, keys: { p256dh, auth } };
}

function requestNotificationPermission(): Promise<NotificationPermission> {
  return new Promise((resolve, reject) => {
    try {
      const maybePromise = Notification.requestPermission((result) => {
        resolve(result);
      });
      if (
        maybePromise &&
        typeof (maybePromise as Promise<NotificationPermission>).then === 'function'
      ) {
        (maybePromise as Promise<NotificationPermission>).then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

export async function fetchPushConfig(): Promise<PushConfigStatus | null> {
  try {
    const res = await fetch('/api/push/config', { cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as
      | PushConfigResponse
      | ApiErrorResponse
      | null;

    if (res.status === 401) {
      return {
        ...DEFAULT_UNCONFIGURED_PUSH_CONFIG,
        error:
          data && !data.ok && data.error
            ? data.error
            : '登录已失效，请重新输入 PIN 解锁后再读取推送配置',
        code: 'UNAUTHORIZED',
        unauthorized: true,
      };
    }

    if (res.ok && data && data.ok) {
      return { ...data, unauthorized: false };
    }

    if (data && !data.ok) {
      return {
        ...DEFAULT_UNCONFIGURED_PUSH_CONFIG,
        ...data,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export async function inspectPushStatus(): Promise<PushInspection> {
  const capabilities = getPushCapabilities();
  let permission: PushPermissionState = 'unsupported';
  if (capabilities.notification) {
    permission = Notification.permission as PushPermissionState;
  }

  let subscribed = false;
  let endpointTail: string | null = null;

  if (capabilities.serviceWorker) {
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = registration
        ? await registration.pushManager.getSubscription()
        : null;
      if (subscription) {
        subscribed = true;
        endpointTail = subscription.endpoint.slice(-8);
        if (permission === 'granted') {
          setLocalFlag(true);
        }
      }
    } catch {
      // ignore
    }
  }

  return { capabilities, permission, subscribed, endpointTail };
}

export function isPushSchedulingActive(): boolean {
  if (typeof window === 'undefined') return false;
  if (!getLocalFlag()) return false;
  if (typeof Notification === 'undefined') return false;
  return Notification.permission === 'granted';
}

/**
 * Ask permission + subscribe + persist subscription on the server.
 * MUST be invoked directly from a user click (iOS requires a user gesture).
 */
export async function enableBackgroundPush(): Promise<PushActionResult> {
  const caps = getPushCapabilities();
  if (!caps.supported) {
    return { ok: false, error: caps.reason ?? '当前环境不支持 Web Push' };
  }
  if (caps.installRequired) {
    return {
      ok: false,
      error:
        '请先在 Safari 点「分享 → 添加到主屏幕」，再从主屏幕图标打开 CompoundOS 后开启（iOS 16.4+）。',
    };
  }

  // Fire permission prompt synchronously in the click gesture; parallelize SW + config fetches.
  let permissionPromise: Promise<NotificationPermission>;
  try {
    permissionPromise = requestNotificationPermission();
  } catch {
    return { ok: false, error: '无法发起通知权限请求' };
  }
  const swPromise = getServiceWorkerRegistration();
  const configPromise = fetchPushConfig();

  let permission: NotificationPermission;
  try {
    permission = await permissionPromise;
  } catch {
    return { ok: false, error: '通知权限请求被浏览器拒绝' };
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      error:
        permission === 'denied'
          ? '通知权限已被拒绝：请到 iPhone「设置 → 通知 → CompoundOS」手动允许后再试。'
          : '未授予通知权限，无法开启后台推送。',
    };
  }

  const [registration, config] = await Promise.all([swPromise, configPromise]);
  if (!registration) {
    return {
      ok: false,
      error: 'Service Worker 注册失败，请刷新页面或确认当前为 HTTPS 环境。',
    };
  }

  const configData = config;
  if (!configData) {
    return { ok: false, error: '无法连接服务器读取推送配置' };
  }
  if (configData.unauthorized) {
    return {
      ok: false,
      error: configData.error || '登录已失效，请重新输入 PIN 解锁后再开启后台推送',
    };
  }
  if (!configData.ok) {
    return { ok: false, error: configData.error || '读取推送配置失败' };
  }
  if (!configData.enabled || !configData.publicKey) {
    return {
      ok: false,
      error:
        '服务端尚未配置 VAPID 公钥或推送调度器（VAPID_PUBLIC_KEY / PUSH_SCHEDULER_URL / PUSH_SCHEDULER_TOKEN）。',
    };
  }

  const applicationServerKey = urlBase64ToUint8Array(configData.publicKey);
  if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 0x04) {
    return { ok: false, error: '服务端 VAPID 公钥格式无效（需为 65 字节未压缩 P-256 公钥）' };
  }

  let subscription: PushSubscription | null = null;
  try {
    subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
  } catch (err) {
    return {
      ok: false,
      error: `创建推送订阅失败：${err instanceof Error ? err.message : '未知错误'}`,
    };
  }

  const payload = serializeSubscription(subscription);
  if (!payload) {
    return { ok: false, error: '浏览器生成的推送订阅密钥不完整，请重试' };
  }

  try {
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: payload,
        user_agent: navigator.userAgent,
        device_label: caps.ios ? 'iPhone PWA' : 'Browser',
      }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok: true; id: string; count: number }
      | ApiErrorResponse
      | null;
    if (!res.ok || !data || !data.ok) {
      const message =
        data && !data.ok && data.error ? data.error : '保存推送订阅失败';
      return { ok: false, error: message };
    }
    setLocalSubscriptionId(data.id);
  } catch {
    return { ok: false, error: '网络异常，未能把订阅保存到服务器' };
  }

  setLocalFlag(true);
  void rescheduleActiveTimersFromStorage();
  return { ok: true, message: 'iPhone 后台推送提醒已开启' };
}

export async function disableBackgroundPush(): Promise<PushActionResult> {
  let endpoint: string | null = null;

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = registration
        ? await registration.pushManager.getSubscription()
        : null;
      if (subscription) {
        endpoint = subscription.endpoint;
        try {
          await fetch(
            `/api/push/subscribe?endpoint=${encodeURIComponent(subscription.endpoint)}`,
            { method: 'DELETE', keepalive: true },
          );
        } catch {
          // Best-effort server cleanup; still unsubscribe locally.
        }
        try {
          await subscription.unsubscribe();
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  setLocalFlag(false);
  setLocalSubscriptionId(null);
  return {
    ok: true,
    message: endpoint ? '后台提醒已取消' : '本地后台提醒标记已清理',
  };
}

export async function sendTestBackgroundPush(): Promise<PushActionResult> {
  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok: true; delivered: boolean; status: number }
      | ApiErrorResponse
      | null;
    if (!res.ok || !data || !data.ok) {
      const message =
        data && !data.ok && data.error ? data.error : '发送测试推送失败';
      return { ok: false, error: message };
    }
    return { ok: true, message: '测试推送已发出，请确认是否收到系统通知' };
  } catch {
    return { ok: false, error: '网络异常，未能发送测试推送' };
  }
}

/**
 * Keep the server's push_subscriptions row in sync while the browser already holds a subscription.
 */
export async function syncCurrentSubscriptionToServer(): Promise<boolean> {
  const caps = getPushCapabilities();
  if (!caps.supported) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = registration
      ? await registration.pushManager.getSubscription()
      : null;
    if (!subscription) return false;
    const payload = serializeSubscription(subscription);
    if (!payload) return false;
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: payload,
        user_agent: navigator.userAgent,
        device_label: caps.ios ? 'iPhone PWA' : 'Browser',
      }),
      keepalive: true,
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as
      | { ok: true; id?: string; count?: number }
      | ApiErrorResponse
      | null;
    if (data && data.ok) {
      if (typeof data.id === 'string') {
        setLocalSubscriptionId(data.id);
      }
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        setLocalFlag(true);
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildPomodoroPushNotification(
  pillar: string,
  durationMinutes: number,
): Omit<PushScheduleRequest, 'endAt'> {
  const label = PILLAR_LABELS[pillar] ?? '专注';
  const minutes = Math.max(1, Math.round(durationMinutes));
  return {
    tag: PUSH_TAG_POMODORO,
    title: `专注完成 · ${label}`,
    body: `${minutes} 分钟「${label}」专注已结束，休息一下再继续复利。`,
    url: '/',
    ttl: 3600,
    urgency: 'high',
  };
}

export function buildRestPushNotification(
  seconds: number,
  exerciseName?: string | null,
): Omit<PushScheduleRequest, 'endAt'> {
  const safeSeconds = Math.max(1, Math.round(seconds));
  const exercise = exerciseName?.trim() ? `「${exerciseName.trim()}」` : '';
  return {
    tag: PUSH_TAG_FITNESS_REST,
    title: '组间休息结束',
    body: `${exercise}${safeSeconds} 秒组间休息结束，开始下一组。`,
    url: '/',
    ttl: 600,
    urgency: 'high',
  };
}

/**
 * Fire-and-forget: ask the server to schedule a push at endAt (epoch ms).
 * Silently no-ops when background push has not been enabled on this device.
 */
export async function scheduleTimerPush(
  input: PushScheduleRequest,
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!isPushSchedulingActive()) return false;
  if (!Number.isFinite(input.endAt) || input.endAt <= Date.now() + 500) {
    return false;
  }
  try {
    const subscriptionId =
      input.subscription_id ?? getLocalSubscriptionId() ?? undefined;
    const body: PushScheduleRequest = subscriptionId
      ? { ...input, subscription_id: subscriptionId }
      : input;
    const res = await fetch('/api/push/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Fire-and-forget: cancel the pending push for a given tag.
 */
export async function cancelTimerPush(tag: string): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!isPushSchedulingActive()) return;
  try {
    const subId = getLocalSubscriptionId();
    const qs = new URLSearchParams({ tag });
    if (subId) qs.set('subscription_id', subId);
    await fetch(`/api/push/schedule?${qs.toString()}`, {
      method: 'DELETE',
      keepalive: true,
    });
  } catch {
    // ignore
  }
}

/**
 * After enabling push while a timer is already running, register the active timers from localStorage.
 */
export async function rescheduleActiveTimersFromStorage(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!isPushSchedulingActive()) return;

  try {
    const raw = window.localStorage.getItem(POMODORO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        status?: string;
        mode?: string;
        pillar?: string;
        durationMinutes?: number;
        endTimestamp?: number;
      };
      if (
        parsed?.status === 'running' &&
        parsed.mode !== 'stopwatch' &&
        typeof parsed.endTimestamp === 'number' &&
        parsed.endTimestamp > Date.now() + MIN_SCHEDULE_LEAD_MS
      ) {
        const pillar =
          typeof parsed.pillar === 'string' && parsed.pillar in PILLAR_LABELS
            ? parsed.pillar
            : 'english';
        const minutes =
          typeof parsed.durationMinutes === 'number' && parsed.durationMinutes > 0
            ? parsed.durationMinutes
            : 25;
        await scheduleTimerPush({
          ...buildPomodoroPushNotification(pillar, minutes),
          endAt: parsed.endTimestamp,
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    const raw = window.localStorage.getItem(REST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        status?: string;
        totalSeconds?: number;
        endTimestamp?: number;
      };
      if (
        parsed?.status === 'running' &&
        typeof parsed.endTimestamp === 'number' &&
        parsed.endTimestamp > Date.now() + MIN_SCHEDULE_LEAD_MS
      ) {
        const seconds =
          typeof parsed.totalSeconds === 'number' && parsed.totalSeconds > 0
            ? parsed.totalSeconds
            : 90;
        await scheduleTimerPush({
          ...buildRestPushNotification(seconds),
          endAt: parsed.endTimestamp,
        });
      }
    }
  } catch {
    // ignore
  }
}

/**
 * 为「每日 3 分钟旧知盲盒」排程一次 Companion DO 定时推送（点击通知直达盲盒区）。
 */
export async function scheduleDailyReviewPush(
  timeHHMM: string,
  dueCountHint?: number,
): Promise<boolean> {
  const fireAt = computeNextDailyFireTimestamp(timeHHMM);
  const body =
    typeof dueCountHint === 'number' && dueCountHint > 0
      ? `今日还有 ${dueCountHint} 张复利卡片待回忆，花 3 分钟巩固记忆曲线。`
      : '3 分钟旧知盲盒时间到了，回指挥舱巩固记忆曲线与今日连胜！';

  return scheduleTimerPush({
    tag: PUSH_TAG_DAILY_REVIEW,
    endAt: fireAt,
    title: '旧知盲盒 · 每日复利抽检',
    body,
    url: '/?tab=today&focus=reviews',
    repeatIntervalMs: 24 * 60 * 60 * 1000,
  });
}

export async function cancelDailyReviewPush(): Promise<void> {
  await cancelTimerPush(PUSH_TAG_DAILY_REVIEW);
}

/**
 * Called once on app mount: ALWAYS registers /sw.js first so offline App Shell & asset cache
 * stay active regardless of Notification permission, then reconciles push state & daily reminder.
 */
export function initPushOnLoad(): void {
  if (typeof window === 'undefined') return;

  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => undefined);
  }

  if (
    getLocalFlag() &&
    typeof Notification !== 'undefined' &&
    Notification.permission !== 'granted'
  ) {
    setLocalFlag(false);
    setLocalSubscriptionId(null);
    return;
  }

  if (!('serviceWorker' in navigator)) return;

  if (isPushSchedulingActive()) {
    const dailyPref = loadDailyReviewPushPref();
    if (dailyPref.enabled) {
      void scheduleDailyReviewPush(dailyPref.time);
    }
    return;
  }
  if (
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    void navigator.serviceWorker
      .getRegistration('/')
      .then((reg) => reg?.pushManager?.getSubscription() ?? null)
      .then(async (sub) => {
        if (sub) {
          setLocalFlag(true);
          // ITP 清空 localStorage 后自动恢复服务端订阅并重武装定时推送
          await syncCurrentSubscriptionToServer().catch(() => false);
          const dailyPref = loadDailyReviewPushPref();
          if (dailyPref.enabled) {
            void scheduleDailyReviewPush(dailyPref.time);
          }
          void rescheduleActiveTimersFromStorage();
        }
      })
      .catch(() => undefined);
  }
}
