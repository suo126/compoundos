import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import {
  DAILY_CORE_PILLARS,
  DEFAULT_DAILY_TARGETS,
  type ApiErrorResponse,
  type AppSettings,
  type DailyCorePillar,
  type DailyTargets,
  type DashboardUserStats,
  type PillarDailyProgress,
  type UserStatsRecord,
} from '@/types/compound';
import { parseWorkbenchPreferencesJson } from '@/lib/preferences-schema';
import {
  DEFAULT_DISPLAY_TIMEZONE,
  isValidIanaTimeZone,
} from '@/lib/display-timezone';

// ============================================================================
// 1. 激励数值常量（唯一服务端真相源，防前端篡改）
// ============================================================================

export const XP_REWARDS = {
  POMODORO: 15,
  REVIEW: 10,
  CHECKOUT: 30,
  QUICK_LOOT: 30,
  GRAND_SLAM: 50,
} as const;

export const DEFAULT_ENGLISH_SITE_URL = 'https://cet4.suobai.dpdns.org';

const SHIELD_REFILL_SETTING_KEY = 'shield_last_refill_week';

// ============================================================================
// 2. Supabase 客户端单例与配置状态检查
// ============================================================================

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

function getSupabaseEnv(): { url: string; serviceRoleKey: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    return null;
  }
  return { url, serviceRoleKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv() !== null;
}

export function getSupabaseClient(): SupabaseClient | null {
  const env = getSupabaseEnv();
  if (!env) {
    return null;
  }

  const key = `${env.url}::${env.serviceRoleKey.slice(0, 12)}`;
  if (!cachedClient || cachedConfigKey !== key) {
    cachedClient = createClient(env.url, env.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedConfigKey = key;
  }
  return cachedClient;
}

export function supabaseNotConfiguredResponse(
  actionHint = '写入或读取业务数据',
): NextResponse<ApiErrorResponse> {
  return NextResponse.json<ApiErrorResponse>(
    {
      ok: false,
      error: `Supabase 环境变量尚未配置，无法${actionHint}。请在 .env.local 中填写 SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY。`,
      code: 'SUPABASE_NOT_CONFIGURED',
    },
    { status: 503 },
  );
}

// ============================================================================
// 3. 时区与日期辅助函数（统一 YYYY-MM-DD 口径）
// ============================================================================

export function getAppTimeZone(): string {
  const configured = process.env.APP_TIMEZONE?.trim();
  if (configured && isValidIanaTimeZone(configured)) {
    return configured;
  }
  return DEFAULT_DISPLAY_TIMEZONE;
}

const localDateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getLocalDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = localDateFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    localDateFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

/**
 * 将 Date 或 ISO 时间戳格式化为应用时区下的 YYYY-MM-DD（复用按时区缓存的 Intl.DateTimeFormat）。
 */
export function toLocalDateString(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return getTodayDateString();
  }
  return getLocalDateFormatter(getAppTimeZone()).format(date);
}

/**
 * 获取今日日期字符串（YYYY-MM-DD）。
 */
export function getTodayDateString(now: Date = new Date()): string {
  return toLocalDateString(now);
}

/**
 * 校验 YYYY-MM-DD 日期字符串。
 */
export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const dt = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === value;
}

/**
 * 在 YYYY-MM-DD 上做纯日历天数加减（不受夏令时影响）。
 */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/**
 * 计算两个 YYYY-MM-DD 日期相差的天数（later - earlier）。
 */
export function diffCalendarDays(earlierDateStr: string, laterDateStr: string): number {
  const [y1, m1, d1] = earlierDateStr.split('-').map(Number);
  const [y2, m2, d2] = laterDateStr.split('-').map(Number);
  const t1 = Date.UTC(y1 ?? 1970, (m1 ?? 1) - 1, d1 ?? 1);
  const t2 = Date.UTC(y2 ?? 1970, (m2 ?? 1) - 1, d2 ?? 1);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

/**
 * 生成以 endDateStr 结尾、长度 count 的升序日期数组。
 */
export function getDateRangeStrings(endDateStr: string, count: number): string[] {
  const dates: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    dates.push(addDaysToDateString(endDateStr, -i));
  }
  return dates;
}

/**
 * 计算 YYYY-MM-DD 对应的 ISO 周标识（如 2026-W51），用于每周 1 次护盾自动补充。
 */
export function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const dayNum = date.getUTCDay() || 7; // Mon=1 .. Sun=7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// ============================================================================
// 4. XP 等级换算与配置解析
// ============================================================================

/**
 * 渐进式等级曲线：1 级升 2 级需 200 XP，之后每级递增 50 XP。
 */
export function calculateLevelInfo(totalXp: number): {
  level: number;
  current_level_xp: number;
  next_level_xp: number;
} {
  let remaining = Math.max(0, Math.floor(totalXp));
  let level = 1;
  let required = 200;

  while (remaining >= required) {
    remaining -= required;
    level += 1;
    required = 200 + (level - 1) * 50;
  }

  return {
    level,
    current_level_xp: remaining,
    next_level_xp: required,
  };
}

export function parseDailyTargets(rawJson?: string | null): DailyTargets {
  if (!rawJson) return { ...DEFAULT_DAILY_TARGETS };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const targets: DailyTargets = { ...DEFAULT_DAILY_TARGETS };
    for (const pillar of DAILY_CORE_PILLARS) {
      const val = Number(parsed[pillar]);
      if (Number.isFinite(val) && val > 0 && val <= 600) {
        targets[pillar] = Math.round(val);
      }
    }
    return targets;
  } catch {
    return { ...DEFAULT_DAILY_TARGETS };
  }
}

export async function getAppSettingsWithMeta(
  supabase: SupabaseClient,
): Promise<{ settings: AppSettings; shieldLastRefillWeek: string | null }> {
  const { data } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', [
      'english_site_url',
      'daily_targets_json',
      'workbench_preferences_json',
      SHIELD_REFILL_SETTING_KEY,
    ]);

  const map = new Map<string, string>();
  for (const row of data ?? []) {
    if (typeof row.key === 'string' && typeof row.value === 'string') {
      map.set(row.key, row.value);
    }
  }

  return {
    settings: {
      english_site_url:
        map.get('english_site_url')?.trim() || DEFAULT_ENGLISH_SITE_URL,
      daily_targets: parseDailyTargets(map.get('daily_targets_json')),
      preferences: parseWorkbenchPreferencesJson(
        map.get('workbench_preferences_json'),
      ),
    },
    shieldLastRefillWeek: map.get(SHIELD_REFILL_SETTING_KEY)?.trim() || null,
  };
}

export async function getAppSettings(supabase: SupabaseClient): Promise<AppSettings> {
  const { settings } = await getAppSettingsWithMeta(supabase);
  return settings;
}

// ============================================================================
// 5. 四大核心支柱达标判定（含防自欺规则）
// ============================================================================

export interface DailyPillarMetrics {
  minutesByPillar: Record<DailyCorePillar, number>;
  logsCountByPillar: Record<DailyCorePillar, number>;
  sessionsCountByPillar: Record<DailyCorePillar, number>;
}

/**
 * 判定四大核心支柱当日进度（V2.0 全栏目联动口径）：
 * - 任一核心支柱只要满足以下条件之一即点亮达标：
 *   1) 当日至少有 1 条真实复利战果记录（logsCount >= 1：英语刷词/结账、编程通关里程碑/补录历史/结账、
 *      阅读推进书架/结账、健身记一组或 PR）；或
 *   2) 当日通过番茄钟累计专注时长达到目标时长（focusedMinutes >= targetMinutes 且 sessionsCount >= 1）。
 * - 未达标时按累计专注分钟占比（focusedMinutes / targetMinutes）平滑推进进度条。
 */
export function evaluateDailyPillars(
  targets: DailyTargets,
  metrics: DailyPillarMetrics,
): {
  pillars: Record<DailyCorePillar, PillarDailyProgress>;
  allCompleted: boolean;
  overallProgressPercent: number;
} {
  const pillars = {} as Record<DailyCorePillar, PillarDailyProgress>;
  let percentSum = 0;
  let allCompleted = true;

  for (const pillar of DAILY_CORE_PILLARS) {
    const targetMinutes = Math.max(1, targets[pillar] || DEFAULT_DAILY_TARGETS[pillar]);
    const focusedMinutes = Math.max(0, metrics.minutesByPillar[pillar] ?? 0);
    const logsCount = Math.max(0, metrics.logsCountByPillar[pillar] ?? 0);
    const sessionsCount = Math.max(0, metrics.sessionsCountByPillar[pillar] ?? 0);

    const hasFocusCompletion =
      focusedMinutes >= targetMinutes && (sessionsCount >= 1 || pillar === 'fitness');
    const icebreakerCompleted = logsCount >= 1;
    const completed = icebreakerCompleted || hasFocusCompletion;

    const completionPercent = Math.min(
      100,
      Math.round((focusedMinutes / targetMinutes) * 100),
    );

    pillars[pillar] = {
      pillar,
      focused_minutes: focusedMinutes,
      target_minutes: targetMinutes,
      completion_percent: completionPercent,
      completed,
      icebreaker_completed: icebreakerCompleted,
      time_goal_completed: hasFocusCompletion,
      logs_count: logsCount,
    };

    percentSum += completionPercent;
    if (!completed) {
      allCompleted = false;
    }
  }

  return {
    pillars,
    allCompleted,
    overallProgressPercent: Math.round(percentSum / DAILY_CORE_PILLARS.length),
  };
}

// ============================================================================
// 6. 用户激励状态读写、每周护盾刷新、全满贯与连胜结算
// ============================================================================

function createDefaultUserStats(): UserStatsRecord {
  return {
    id: 1,
    total_xp: 0,
    current_streak: 0,
    best_streak: 0,
    shield_remaining: 1,
    last_perfect_date: null,
    updated_at: new Date().toISOString(),
  };
}

/**
 * 突破 PostgREST 默认 1000 行上限的通用游标分批读取器。
 */
export async function fetchAllRowsPaginated<T>(
  queryPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>,
  options?: { pageSize?: number; maxRows?: number },
): Promise<{ rows: T[]; truncated: boolean; error: { message: string; code?: string } | null }> {
  const pageSize = Math.max(100, Math.min(1000, options?.pageSize ?? 1000));
  const maxRows = Math.max(pageSize, options?.maxRows ?? 5000);
  const rows: T[] = [];
  let offset = 0;

  while (offset < maxRows) {
    const end = Math.min(offset + pageSize - 1, maxRows - 1);
    const res = await queryPage(offset, end);
    if (res.error) {
      return { rows, truncated: false, error: res.error };
    }
    const batch = Array.isArray(res.data) ? res.data : [];
    rows.push(...batch);
    if (batch.length < pageSize) {
      return { rows, truncated: false, error: null };
    }
    offset += batch.length;
  }

  return { rows, truncated: true, error: null };
}

/**
 * 最佳努力将失败的外部同步通道写入 sync_outbox 死信表（未执行 migration_v5 时静默忽略）。
 */
export async function recordSyncOutboxFailure(
  supabase: SupabaseClient,
  entry: {
    channel: 'notion' | 'sheets' | 'docs';
    dailyLogId: string;
    payload: unknown;
    error: string;
  },
): Promise<void> {
  try {
    const { error } = await supabase.from('sync_outbox').insert({
      channel: entry.channel,
      daily_log_id: entry.dailyLogId,
      payload: entry.payload,
      last_error: entry.error.slice(0, 1000),
      status: 'pending',
    });
    if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
      console.error('[sync_outbox] insert error:', error.message);
    }
  } catch {
    // 兼容尚未执行 migration_v5 的环境，不影响主流程
  }
}

/**
 * 读取全局唯一 user_stats 行，并执行「每周自动补充 1 次免断签护盾」检查。
 */
export async function getOrInitUserStats(
  supabase: SupabaseClient,
  today: string,
  options?: { prefetchedLastRefillWeek?: string | null; prefetchedRow?: UserStatsRecord | null },
): Promise<UserStatsRecord> {
  let existing = options?.prefetchedRow;
  if (existing === undefined) {
    const { data, error } = await supabase
      .from('user_stats')
      .select('*')
      .eq('id', 1)
      .maybeSingle<UserStatsRecord>();

    if (error) {
      throw new Error(`读取 user_stats 失败: ${error.message}`);
    }
    existing = data;
  }

  let stats: UserStatsRecord;
  if (!existing) {
    const { data: inserted, error: insertError } = await supabase
      .from('user_stats')
      .upsert(
        {
          id: 1,
          total_xp: 0,
          current_streak: 0,
          best_streak: 0,
          shield_remaining: 1,
          last_perfect_date: null,
        },
        { onConflict: 'id' },
      )
      .select('*')
      .single<UserStatsRecord>();

    if (insertError || !inserted) {
      throw new Error(`初始化 user_stats 失败: ${insertError?.message ?? '未知错误'}`);
    }
    stats = inserted;
  } else {
    stats = existing;
  }

  // 每周 1 次护盾刷新逻辑（借助 app_settings 存储上次补盾 ISO 周）
  const currentWeek = getIsoWeekKey(today);
  let lastRefillWeek: string | undefined;
  if (options && 'prefetchedLastRefillWeek' in options) {
    lastRefillWeek = options.prefetchedLastRefillWeek ?? undefined;
  } else {
    const { data: refillSetting } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', SHIELD_REFILL_SETTING_KEY)
      .maybeSingle<{ value: string }>();
    lastRefillWeek = refillSetting?.value?.trim();
  }

  if (lastRefillWeek !== currentWeek) {
    if (lastRefillWeek && stats.shield_remaining < 1) {
      const { data: refilled } = await supabase
        .from('user_stats')
        .update({ shield_remaining: 1 })
        .eq('id', 1)
        .select('*')
        .single<UserStatsRecord>();
      if (refilled) {
        stats = refilled;
      }
    }
    await supabase
      .from('app_settings')
      .upsert(
        { key: SHIELD_REFILL_SETTING_KEY, value: currentWeek },
        { onConflict: 'key' },
      );
  }

  return stats;
}

/**
 * 计算展示用的实时有效连胜天数（考虑昨日完成或护盾保护窗口）。
 */
export function getEffectiveCurrentStreak(
  stats: UserStatsRecord,
  today: string,
): number {
  if (!stats.last_perfect_date || stats.current_streak <= 0) {
    return 0;
  }
  const gap = diffCalendarDays(stats.last_perfect_date, today);
  if (gap <= 1) {
    return stats.current_streak;
  }
  // 漏掉 1 天但仍持有护盾：只要今天达标即可保住连胜
  if (gap === 2 && stats.shield_remaining >= 1) {
    return stats.current_streak;
  }
  return 0;
}

export function buildDashboardUserStats(
  stats: UserStatsRecord,
  today: string,
): DashboardUserStats {
  const levelInfo = calculateLevelInfo(stats.total_xp);
  const effectiveStreak = getEffectiveCurrentStreak(stats, today);
  return {
    total_xp: stats.total_xp,
    level: levelInfo.level,
    current_level_xp: levelInfo.current_level_xp,
    next_level_xp: levelInfo.next_level_xp,
    current_streak: effectiveStreak,
    best_streak: Math.max(stats.best_streak, effectiveStreak),
    shield_remaining: stats.shield_remaining,
    shield_active: stats.shield_remaining > 0,
    last_perfect_date: stats.last_perfect_date,
  };
}

/**
 * 原子累加或回退 XP（优先调用 PG add_xp_atomic RPC，未迁移时优雅降级）。
 */
export async function addXpToUserStats(
  supabase: SupabaseClient,
  deltaXp: number,
  today: string,
): Promise<UserStatsRecord> {
  const roundedDelta = Math.round(deltaXp);
  const rpcRes = await supabase.rpc('add_xp_atomic', { p_delta: roundedDelta });
  if (!rpcRes.error && rpcRes.data) {
    const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
    if (row && typeof row === 'object' && 'total_xp' in row) {
      return row as UserStatsRecord;
    }
  }

  const current = await getOrInitUserStats(supabase, today);
  const nextXp = Math.max(0, current.total_xp + roundedDelta);

  const { data: updated, error } = await supabase
    .from('user_stats')
    .update({ total_xp: nextXp })
    .eq('id', 1)
    .select('*')
    .single<UserStatsRecord>();

  if (error || !updated) {
    throw new Error(`更新 user_stats XP 失败: ${error?.message ?? '未知错误'}`);
  }
  return updated;
}

/**
 * 结算基础 XP 并检查是否触发「四大支柱全满贯 +50 XP」与连胜/护盾推进。
 * 优先走 PostgreSQL FOR UPDATE 原子 RPC，未执行 migration_v5 时优雅降级。
 */
export async function applyXpAndCheckGrandSlam(
  supabase: SupabaseClient,
  targetDate: string,
  baseXpDelta: number,
): Promise<{
  stats: UserStatsRecord;
  grandSlamTriggered: boolean;
  shieldConsumed: boolean;
  totalXpAwarded: number;
  pillarMinutes: Record<DailyCorePillar, number>;
}> {
  const settingsMeta = await getAppSettingsWithMeta(supabase);
  const settings = settingsMeta.settings;
  // 先确保每周护盾按 ISO 周完成补给（复用已预取 settingsMeta，零冗余查询）
  const stats = await getOrInitUserStats(supabase, targetDate, {
    prefetchedLastRefillWeek: settingsMeta.shieldLastRefillWeek,
  });

  // 拉取 targetDate 前后各 1 天 UTC 窗口内的 focus_sessions，再按本地日期精确过滤
  const windowStartIso = `${addDaysToDateString(targetDate, -1)}T00:00:00.000Z`;
  const windowEndIso = `${addDaysToDateString(targetDate, 2)}T00:00:00.000Z`;

  const [sessionsRes, logsRes] = await Promise.all([
    supabase
      .from('focus_sessions')
      .select('pillar, duration_minutes, created_at')
      .gte('created_at', windowStartIso)
      .lt('created_at', windowEndIso),
    supabase
      .from('daily_logs')
      .select('pillar, log_date')
      .eq('log_date', targetDate),
  ]);

  if (sessionsRes.error) {
    throw new Error(`查询当日专注记录失败: ${sessionsRes.error.message}`);
  }
  if (logsRes.error) {
    throw new Error(`查询当日结账流水失败: ${logsRes.error.message}`);
  }

  const minutesByPillar: Record<DailyCorePillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
  };
  const sessionsCountByPillar: Record<DailyCorePillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
  };
  const logsCountByPillar: Record<DailyCorePillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
  };

  for (const s of sessionsRes.data ?? []) {
    if (toLocalDateString(s.created_at) !== targetDate) continue;
    if (s.pillar in minutesByPillar) {
      const p = s.pillar as DailyCorePillar;
      minutesByPillar[p] += Number(s.duration_minutes) || 0;
      sessionsCountByPillar[p] += 1;
    }
  }

  for (const l of logsRes.data ?? []) {
    if (l.pillar in logsCountByPillar) {
      const p = l.pillar as DailyCorePillar;
      logsCountByPillar[p] += 1;
    } else if (l.pillar === 'thinking') {
      // thinking 归并阅读口径以点亮阅读支柱破冰
      logsCountByPillar.reading += 1;
    }
  }

  const evaluation = evaluateDailyPillars(settings.daily_targets, {
    minutesByPillar,
    logsCountByPillar,
    sessionsCountByPillar,
  });

  const cleanBaseXp = Math.max(0, Math.round(baseXpDelta));

  // 优先调用单事务行锁原子 RPC，杜绝并发覆盖与双发全满贯
  const atomicRpc = await supabase.rpc('apply_xp_and_grand_slam_atomic', {
    p_target_date: targetDate,
    p_base_xp: cleanBaseXp,
    p_all_completed: evaluation.allCompleted,
    p_grand_slam_bonus: XP_REWARDS.GRAND_SLAM,
  });

  if (!atomicRpc.error && atomicRpc.data) {
    const rpcRow = (Array.isArray(atomicRpc.data) ? atomicRpc.data[0] : atomicRpc.data) as
      | (UserStatsRecord & {
          grand_slam_triggered?: boolean;
          shield_consumed?: boolean;
          total_xp_awarded?: number;
        })
      | undefined;

    if (rpcRow && typeof rpcRow.total_xp === 'number') {
      const rpcGrandSlam = Boolean(rpcRow.grand_slam_triggered);
      const rpcShieldRemaining = Number(rpcRow.shield_remaining) || 0;
      const rpcShieldConsumed =
        typeof rpcRow.shield_consumed === 'boolean'
          ? rpcRow.shield_consumed
          : rpcGrandSlam &&
            stats.shield_remaining > 0 &&
            rpcShieldRemaining === stats.shield_remaining - 1;

      return {
        stats: {
          id: 1,
          total_xp: rpcRow.total_xp,
          current_streak: rpcRow.current_streak,
          best_streak: rpcRow.best_streak,
          shield_remaining: rpcShieldRemaining,
          last_perfect_date: rpcRow.last_perfect_date,
          updated_at: rpcRow.updated_at,
        },
        grandSlamTriggered: rpcGrandSlam,
        shieldConsumed: rpcShieldConsumed,
        totalXpAwarded: Number(rpcRow.total_xp_awarded ?? cleanBaseXp),
        pillarMinutes: minutesByPillar,
      };
    }
  }

  // 降级路径（未执行 migration_v5 时保留原逻辑）
  let totalXpAwarded = cleanBaseXp;
  let grandSlamTriggered = false;
  let shieldConsumed = false;

  let nextStreak = stats.current_streak;
  let nextBestStreak = stats.best_streak;
  let nextShield = stats.shield_remaining;
  let nextLastPerfectDate = stats.last_perfect_date;

  const isForwardPerfectDay =
    !stats.last_perfect_date || diffCalendarDays(stats.last_perfect_date, targetDate) > 0;

  if (evaluation.allCompleted && stats.last_perfect_date !== targetDate && isForwardPerfectDay) {
    grandSlamTriggered = true;
    totalXpAwarded += XP_REWARDS.GRAND_SLAM;

    if (!stats.last_perfect_date) {
      nextStreak = 1;
    } else {
      const gap = diffCalendarDays(stats.last_perfect_date, targetDate);
      if (gap === 1) {
        nextStreak = stats.current_streak + 1;
      } else if (gap === 2 && stats.shield_remaining >= 1) {
        shieldConsumed = true;
        nextShield = stats.shield_remaining - 1;
        nextStreak = stats.current_streak + 1;
      } else {
        nextStreak = 1;
      }
    }

    nextBestStreak = Math.max(stats.best_streak, nextStreak);
    nextLastPerfectDate = targetDate;
  }

  const nextTotalXp = stats.total_xp + totalXpAwarded;

  const { data: updated, error: updateError } = await supabase
    .from('user_stats')
    .update({
      total_xp: nextTotalXp,
      current_streak: nextStreak,
      best_streak: nextBestStreak,
      shield_remaining: nextShield,
      last_perfect_date: nextLastPerfectDate,
    })
    .eq('id', 1)
    .select('*')
    .single<UserStatsRecord>();

  if (updateError || !updated) {
    throw new Error(`更新 user_stats 失败: ${updateError?.message ?? '未知错误'}`);
  }

  return {
    stats: updated,
    grandSlamTriggered,
    shieldConsumed,
    totalXpAwarded,
    pillarMinutes: minutesByPillar,
  };
}

export function getEmptyUserStats(today: string): DashboardUserStats {
  return buildDashboardUserStats(createDefaultUserStats(), today);
}
