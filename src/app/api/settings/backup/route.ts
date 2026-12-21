import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { getSupabaseClient, getTodayDateString } from '@/lib/supabase';

/**
 * GET /api/settings/backup
 * 导出全站结构化 JSON 数据备份快照（兼容 V1/V2 全表及未配置 Supabase 的本地演示模式）。
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const exportedAt = new Date().toISOString();
  const today = getTodayDateString();
  const supabase = getSupabaseClient();

  if (!supabase) {
    return NextResponse.json({
      ok: true,
      version: 'compoundos-v5',
      exported_at: exportedAt,
      date: today,
      configured: false,
      warning: 'Supabase 未配置，当前仅导出浏览器端工作台偏好快照。',
      counts: {
        daily_logs: 0,
        focus_sessions: 0,
        vocab_cards: 0,
        coding_milestones: 0,
        books: 0,
        reading_inbox: 0,
        workout_logs: 0,
        fitness_daily: 0,
      },
      data: {
        app_settings: [],
        user_stats: [],
        daily_logs: [],
        focus_sessions: [],
        vocab_cards: [],
        coding_milestones: [],
        books: [],
        reading_inbox: [],
        workout_logs: [],
        fitness_daily: [],
      },
    });
  }

  try {
    const [
      settingsRes,
      statsRes,
      logsRes,
      sessionsRes,
      vocabCardsRes,
      milestonesRes,
      booksRes,
      inboxRes,
      workoutsRes,
      fitnessDailyRes,
    ] = await Promise.all([
      supabase.from('app_settings').select('*'),
      supabase.from('user_stats').select('*'),
      supabase
        .from('daily_logs')
        .select('*')
        .order('log_date', { ascending: false })
        .limit(5000),
      supabase
        .from('focus_sessions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(5000),
      supabase
        .from('vocab_cards')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(5000),
      supabase
        .from('coding_milestones')
        .select('*')
        .order('sort_order', { ascending: true }),
      supabase
        .from('books')
        .select('*')
        .order('updated_at', { ascending: false }),
      supabase
        .from('reading_inbox')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(2000),
      supabase
        .from('workout_logs')
        .select('*')
        .order('log_date', { ascending: false })
        .limit(5000),
      supabase
        .from('fitness_daily')
        .select('*')
        .order('log_date', { ascending: false })
        .limit(1000),
    ]);

    const safeRows = <T>(res: { data: T[] | null; error: unknown }): T[] =>
      !res.error && Array.isArray(res.data) ? res.data : [];

    const data = {
      app_settings: safeRows(settingsRes),
      user_stats: safeRows(statsRes),
      daily_logs: safeRows(logsRes),
      focus_sessions: safeRows(sessionsRes),
      vocab_cards: safeRows(vocabCardsRes),
      coding_milestones: safeRows(milestonesRes),
      books: safeRows(booksRes),
      reading_inbox: safeRows(inboxRes),
      workout_logs: safeRows(workoutsRes),
      fitness_daily: safeRows(fitnessDailyRes),
    };

    return NextResponse.json({
      ok: true,
      version: 'compoundos-v5',
      exported_at: exportedAt,
      date: today,
      configured: true,
      counts: {
        daily_logs: data.daily_logs.length,
        focus_sessions: data.focus_sessions.length,
        vocab_cards: data.vocab_cards.length,
        coding_milestones: data.coding_milestones.length,
        books: data.books.length,
        reading_inbox: data.reading_inbox.length,
        workout_logs: data.workout_logs.length,
        fitness_daily: data.fitness_daily.length,
      },
      data,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成全站数据备份失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
