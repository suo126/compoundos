// ============================================================================
// Pure Sync Outbox Helpers (Zero React / Node / Supabase imports)
// ============================================================================

import {
  DEFAULT_DISPLAY_TIMEZONE,
  formatDateInTimeZone,
  isValidIanaTimeZone,
} from '@/lib/display-timezone';

export type SyncOutboxChannel = 'notion' | 'sheets' | 'docs';
export type SyncOutboxStatus = 'pending' | 'processing' | 'resolved' | 'abandoned';

const VALID_CHANNELS = new Set<string>(['notion', 'sheets', 'docs']);

export function isValidSyncOutboxChannel(value: unknown): value is SyncOutboxChannel {
  return typeof value === 'string' && VALID_CHANNELS.has(value);
}

export interface SyncReplayClassification {
  outcome: 'resolved' | 'skipped' | 'failed' | 'abandoned';
  nextStatus: SyncOutboxStatus;
  nextAttempts: number;
  clearError: boolean;
}

/**
 * 统一判定外部通道重放结果：
 * - ok -> resolved，计数 +1，清除错误
 * - skipped（如未配置凭据）-> 保持 pending，绝不增加 attempts、绝不误计失败或直接废弃
 * - error -> attempts + 1，达上限转 abandoned，否则回退 pending 待下次重试
 */
export function classifySyncReplayResult(
  resultStatus: 'ok' | 'skipped' | 'error',
  currentAttempts: number,
  maxAttempts = 5,
): SyncReplayClassification {
  const safeAttempts = Number.isFinite(currentAttempts) && currentAttempts >= 0
    ? Math.floor(currentAttempts)
    : 0;

  if (resultStatus === 'ok') {
    return {
      outcome: 'resolved',
      nextStatus: 'resolved',
      nextAttempts: safeAttempts + 1,
      clearError: true,
    };
  }

  if (resultStatus === 'skipped') {
    return {
      outcome: 'skipped',
      nextStatus: 'pending',
      nextAttempts: safeAttempts,
      clearError: false,
    };
  }

  const nextAttempts = safeAttempts + 1;
  if (nextAttempts >= maxAttempts) {
    return {
      outcome: 'abandoned',
      nextStatus: 'abandoned',
      nextAttempts,
      clearError: false,
    };
  }

  return {
    outcome: 'failed',
    nextStatus: 'pending',
    nextAttempts,
    clearError: false,
  };
}

/**
 * 判断 Google Sheets Daily_Logs 现有行中是否已存在同一结账记录（按 Date + Timestamp + Title 三元组去重）。
 */
export function hasMatchingSheetsRow(
  existingRows: readonly (readonly unknown[])[],
  target: { logDate: string; createdAt: string; title: string },
): boolean {
  const targetDate = target.logDate.trim();
  const targetCreated = target.createdAt.trim();
  const targetTitle = target.title.trim();
  if (!targetDate || !targetCreated || !targetTitle) return false;

  for (const row of existingRows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const cellDate = String(row[0] ?? '').replace(/^'/, '').trim();
    const cellCreated = String(row[1] ?? '').replace(/^'/, '').trim();
    const cellTitle = String(row[4] ?? '').replace(/^'/, '').trim();
    if (
      cellDate === targetDate &&
      cellCreated === targetCreated &&
      cellTitle === targetTitle
    ) {
      return true;
    }
  }

  return false;
}

/**
 * 从 sync_outbox 载荷提取记账日期（YYYY-MM-DD）：
 * 1) 显式 payload.logDate 优先；
 * 2) 否则按应用时区（APP_TIMEZONE / 自定义 formatter）格式化 fallbackIso，绝不用 UTC slice(0,10)。
 */
export function extractOutboxLogDate(
  payload: Record<string, unknown> | null | undefined,
  fallbackIso: string,
  formatFallbackDate?: (iso: string) => string,
): string {
  if (typeof payload?.logDate === 'string' && payload.logDate.trim()) {
    return payload.logDate.trim();
  }
  if (formatFallbackDate) {
    return formatFallbackDate(fallbackIso);
  }
  const envTz =
    typeof process !== 'undefined'
      ? process.env?.APP_TIMEZONE?.trim()
      : undefined;
  const effectiveTz =
    envTz && isValidIanaTimeZone(envTz) ? envTz : DEFAULT_DISPLAY_TIMEZONE;
  return formatDateInTimeZone(fallbackIso, effectiveTz);
}

/**
 * 判断一条处于 processing 状态的任务锁是否已超时（例如 Workers 异常中断），超时后允许安全回收。
 */
export function isProcessingLockStale(
  updatedAtIso: string | null | undefined,
  nowMs = Date.now(),
  staleWindowMs = 2 * 60 * 1000,
): boolean {
  if (!updatedAtIso) return true;
  const ts = Date.parse(updatedAtIso);
  if (!Number.isFinite(ts) || ts <= 0) return true;
  return nowMs - ts >= staleWindowMs;
}
