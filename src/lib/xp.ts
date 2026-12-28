import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  DailyLogRecord,
  RecordCompoundActivityParams,
  RecordCompoundActivityResult,
} from '@/types/compound';
import {
  applyXpAndCheckGrandSlam,
  calculateLevelInfo,
  getEffectiveCurrentStreak,
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
} from '@/lib/supabase';

/**
 * V2.0 垂直切片推荐默认激励分值（调用方可按场景直接引用或传入自定义 xp）
 */
export const V2_XP_REWARDS = {
  VOCAB_CARD_REVIEW: 5,
  VOCAB_DECK_BATCH: 15,
  CODING_MILESTONE_DONE: 25,
  CODING_HISTORICAL_IMPORT_ITEM: 15,
  BOOK_PROGRESS_UPDATE: 15,
  BOOK_FINISHED: 40,
  WORKOUT_LOG: 20,
  WORKOUT_PR_BONUS: 15,
  FITNESS_DAILY_SUPPLEMENT: 5,
} as const;

export interface RecordCompoundActivityOptions extends RecordCompoundActivityParams {
  /** 可选传入已初始化的 SupabaseClient；未传时自动使用全局单例 */
  supabase?: SupabaseClient;
}

/**
 * CompoundOS V2.0 共享激励入账入口：
 * 1. 写入 V1 的 `daily_logs`（自动点亮「今日战利品小票」与 90 天热力图产出计数）
 * 2. 若传入 `focusMinutes > 0`，同步写入 `focus_sessions`（xp_earned=0 防重复计算，自动推进今日支柱进度条）
 * 3. 调用 V1 `applyXpAndCheckGrandSlam` 原子累加 `user_stats` XP、检测当日四大支柱全满贯（+50 XP）与连胜/护盾推进
 *
 * 4 个垂直切片 Agent（英语/编程/阅读/健身）只需调用此函数即可无缝联动「今日」仪表盘，无需修改 `/api/dashboard`。
 */
export async function recordCompoundActivity(
  params: RecordCompoundActivityOptions,
): Promise<RecordCompoundActivityResult> {
  const supabase = params.supabase ?? getSupabaseClient();
  if (!supabase) {
    throw new Error(
      'Supabase 环境变量尚未配置，无法执行 recordCompoundActivity 激励入账。',
    );
  }

  const today = getTodayDateString();
  const logDate =
    params.logDate && isValidDateString(params.logDate) ? params.logDate : today;
  const createdAt = new Date().toISOString();

  const cleanTitle = params.title.trim() || '复利活动打卡';
  const cleanLootSummary = params.lootSummary.trim() || cleanTitle;
  const baseXp = Math.max(0, Math.round(params.xp));
  const validFocusMinutes =
    typeof params.focusMinutes === 'number' &&
    Number.isFinite(params.focusMinutes) &&
    params.focusMinutes > 0
      ? Math.min(600, Math.round(params.focusMinutes))
      : 0;

  // 1) 写入 V1 daily_logs
  const { data: insertedLog, error: logError } = await supabase
    .from('daily_logs')
    .insert({
      log_date: logDate,
      pillar: params.pillar,
      title: cleanTitle,
      loot_summary: cleanLootSummary,
      xp_earned: baseXp,
      notion_url: params.notionUrl?.trim() || null,
      doc_ref: params.docRef?.trim() || null,
      raw_payload: params.rawPayload ?? {
        source: 'v2_compound_activity',
        pillar: params.pillar,
        title: cleanTitle,
        loot_summary: cleanLootSummary,
        focus_minutes: validFocusMinutes,
      },
      created_at: createdAt,
    })
    .select(
      'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
    )
    .single<DailyLogRecord>();

  if (logError || !insertedLog) {
    throw new Error(`写入 daily_logs 失败: ${logError?.message ?? '未知错误'}`);
  }

  // 2) 若携带专注/训练分钟数，写入 focus_sessions（xp_earned=0，避免与 daily_logs XP 重复统计）
  if (validFocusMinutes > 0) {
    const sessionCreatedAt =
      logDate === today ? createdAt : `${logDate}T12:00:00.000Z`;
    const { error: sessionError } = await supabase
      .from('focus_sessions')
      .insert({
        pillar: params.pillar,
        duration_minutes: validFocusMinutes,
        xp_earned: 0,
        created_at: sessionCreatedAt,
      });

    if (sessionError) {
      throw new Error(`写入 focus_sessions 失败: ${sessionError.message}`);
    }
  }

  // 3) 原子累加 user_stats XP，并检测当日全满贯（+50 XP）与连胜/护盾推进
  const {
    stats,
    grandSlamTriggered,
    shieldConsumed,
    totalXpAwarded,
    pillarMinutes,
  } = await applyXpAndCheckGrandSlam(supabase, logDate, baseXp);

  // 若本次触发全满贯，将 +50 XP 同步回填到本条战利品小票以便前端一致展示
  let finalLog: DailyLogRecord = insertedLog;
  if (grandSlamTriggered && totalXpAwarded !== insertedLog.xp_earned) {
    const { data: updatedLog } = await supabase
      .from('daily_logs')
      .update({ xp_earned: totalXpAwarded })
      .eq('id', insertedLog.id)
      .select(
        'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
      )
      .single<DailyLogRecord>();

    if (updatedLog) {
      finalLog = updatedLog;
    }
  }

  const levelInfo = calculateLevelInfo(stats.total_xp);
  const previousTotalXp = Math.max(0, stats.total_xp - totalXpAwarded);
  const previousLevel = calculateLevelInfo(previousTotalXp).level;
  const levelUp = levelInfo.level > previousLevel;
  const currentStreak = getEffectiveCurrentStreak(stats, logDate);

  return {
    log: finalLog,
    xpEarned: totalXpAwarded,
    totalXp: stats.total_xp,
    level: levelInfo.level,
    previousLevel,
    levelUp,
    currentStreak,
    bestStreak: Math.max(stats.best_streak, currentStreak),
    grandSlamTriggered,
    shieldConsumed,
    shieldRemaining: stats.shield_remaining,
    pillarMinutes,
  };
}
