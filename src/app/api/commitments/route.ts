import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, Pillar } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import {
  getCommitmentWeekContext,
  isValidIsoWeekKey,
} from '@/lib/weekly-commitments';

const SETTINGS_FALLBACK_KEY = 'weekly_commitments_v1';

export interface WeeklyCommitmentRecord {
  id: string;
  week_key: string;
  pillar: Pillar | null;
  trigger_if: string;
  action_then: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

const createCommitmentSchema = z.object({
  week_key: z.string().trim().regex(/^\d{4}-W\d{2}$/).optional(),
  pillar: z.enum(['english', 'coding', 'reading', 'thinking', 'fitness']).nullable().optional(),
  trigger_if: z.string().trim().min(1, '请填写触发情境（如果…）').max(200),
  action_then: z.string().trim().min(1, '请填写执行动作（那么…）').max(300),
});

const patchCommitmentSchema = z.object({
  id: z.string().uuid('id 必须是有效 UUID'),
  week_key: z.string().trim().regex(/^\d{4}-W\d{2}$/).optional(),
  completed: z.boolean().optional(),
  trigger_if: z.string().trim().min(1).max(200).optional(),
  action_then: z.string().trim().min(1).max(300).optional(),
});

function isTableMissing(error: { code?: string; message?: string } | null): boolean {
  return Boolean(
    error &&
      (error.code === '42P01' ||
        error.code === 'PGRST205' ||
        error.message?.includes('weekly_commitments')),
  );
}

async function readFallbackCommitments(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
): Promise<WeeklyCommitmentRecord[]> {
  const { data } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', SETTINGS_FALLBACK_KEY)
    .maybeSingle<{ value: string }>();
  if (!data?.value) return [];
  try {
    const parsed = JSON.parse(data.value) as unknown;
    return Array.isArray(parsed) ? (parsed as WeeklyCommitmentRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeFallbackCommitments(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  items: WeeklyCommitmentRecord[],
): Promise<void> {
  const { error } = await supabase.from('app_settings').upsert(
    {
      key: SETTINGS_FALLBACK_KEY,
      value: JSON.stringify(items.slice(0, 50)),
    },
    { onConflict: 'key' },
  );
  if (error) {
    throw new Error(`保存周承诺配置失败: ${error.message}`);
  }
}

/**
 * GET /api/commitments — 读取本周（或指定 ?week=YYYY-Www）的 If-Then 行为承诺列表
 * - 返回 current_week_key / next_week_key / prev_week_key / recommended_week_key / is_weekend
 * - 查看本周时顺带返回上周未完成的 carryover_candidates，周一清晨绝不静默归零
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const today = getTodayDateString();
  const weekCtx = getCommitmentWeekContext(today);
  const rawWeekParam = request.nextUrl.searchParams.get('week')?.trim() ?? '';
  if (rawWeekParam && !isValidIsoWeekKey(rawWeekParam)) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '无效的周参数 week，格式需为 YYYY-Www', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }
  const weekParam = rawWeekParam || weekCtx.currentWeekKey;
  const supabase = getSupabaseClient();

  const weekMeta = {
    week_key: weekParam,
    current_week_key: weekCtx.currentWeekKey,
    next_week_key: weekCtx.nextWeekKey,
    prev_week_key: weekCtx.prevWeekKey,
    recommended_week_key: weekCtx.recommendedWeekKey,
    is_weekend: weekCtx.isWeekend,
  };

  if (!supabase) {
    return NextResponse.json({
      ok: true,
      ...weekMeta,
      commitments: [] as WeeklyCommitmentRecord[],
      carryover_candidates: [] as WeeklyCommitmentRecord[],
      configured: false,
    });
  }

  try {
    const queryWeeks =
      weekParam === weekCtx.currentWeekKey
        ? [weekParam, weekCtx.prevWeekKey]
        : [weekParam];

    const { data, error } = await supabase
      .from('weekly_commitments')
      .select('id, week_key, pillar, trigger_if, action_then, completed, completed_at, created_at')
      .in('week_key', queryWeeks)
      .order('completed', { ascending: true })
      .order('created_at', { ascending: true });

    if (isTableMissing(error)) {
      const all = await readFallbackCommitments(supabase);
      const filtered = all.filter((c) => c.week_key === weekParam);
      const carryover =
        weekParam === weekCtx.currentWeekKey
          ? all.filter((c) => c.week_key === weekCtx.prevWeekKey && !c.completed)
          : [];
      return NextResponse.json({
        ok: true,
        ...weekMeta,
        commitments: filtered,
        carryover_candidates: carryover,
        configured: true,
        storage: 'settings_fallback',
      });
    }

    if (error) {
      throw new Error(`读取本周承诺失败: ${error.message}`);
    }

    const rows = (data ?? []) as WeeklyCommitmentRecord[];
    const commitments = rows.filter((c) => c.week_key === weekParam);
    const carryover =
      weekParam === weekCtx.currentWeekKey
        ? rows.filter((c) => c.week_key === weekCtx.prevWeekKey && !c.completed)
        : [];

    return NextResponse.json({
      ok: true,
      ...weekMeta,
      commitments,
      carryover_candidates: carryover,
      configured: true,
      storage: 'table',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取周承诺失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/commitments — 新增一条 If-Then 周承诺并钉选至今日工作台
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('创建本周 If-Then 行为承诺');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = createCommitmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '周承诺参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const weekKey =
    parsed.data.week_key ?? getCommitmentWeekContext(getTodayDateString()).currentWeekKey;
  const nowIso = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from('weekly_commitments')
      .insert({
        week_key: weekKey,
        pillar: parsed.data.pillar ?? null,
        trigger_if: parsed.data.trigger_if,
        action_then: parsed.data.action_then,
        completed: false,
      })
      .select('id, week_key, pillar, trigger_if, action_then, completed, completed_at, created_at')
      .single<WeeklyCommitmentRecord>();

    if (isTableMissing(error)) {
      const record: WeeklyCommitmentRecord = {
        id: crypto.randomUUID(),
        week_key: weekKey,
        pillar: parsed.data.pillar ?? null,
        trigger_if: parsed.data.trigger_if,
        action_then: parsed.data.action_then,
        completed: false,
        completed_at: null,
        created_at: nowIso,
      };
      const all = await readFallbackCommitments(supabase);
      await writeFallbackCommitments(supabase, [record, ...all]);
      return NextResponse.json({ ok: true, commitment: record }, { status: 201 });
    }

    if (error || !data) {
      throw new Error(`创建周承诺失败: ${error?.message ?? '未知错误'}`);
    }

    return NextResponse.json({ ok: true, commitment: data }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : '创建周承诺失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/commitments — 勾选完成或编辑一条 If-Then 周承诺
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('更新本周 If-Then 行为承诺');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = patchCommitmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '更新周承诺参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { id, week_key, completed, trigger_if, action_then } = parsed.data;
  const patch: Record<string, unknown> = {};
  if (week_key !== undefined) patch.week_key = week_key;
  if (completed !== undefined) {
    patch.completed = completed;
    patch.completed_at = completed ? new Date().toISOString() : null;
  }
  if (trigger_if !== undefined) patch.trigger_if = trigger_if;
  if (action_then !== undefined) patch.action_then = action_then;

  try {
    const { data, error } = await supabase
      .from('weekly_commitments')
      .update(patch)
      .eq('id', id)
      .select('id, week_key, pillar, trigger_if, action_then, completed, completed_at, created_at')
      .maybeSingle<WeeklyCommitmentRecord>();

    if (isTableMissing(error)) {
      const all = await readFallbackCommitments(supabase);
      const idx = all.findIndex((c) => c.id === id);
      if (idx === -1) {
        return NextResponse.json<ApiErrorResponse>(
          { ok: false, error: '未找到该承诺记录', code: 'NOT_FOUND' },
          { status: 404 },
        );
      }
      const updated: WeeklyCommitmentRecord = {
        ...all[idx]!,
        ...(week_key !== undefined ? { week_key } : {}),
        ...(completed !== undefined
          ? { completed, completed_at: completed ? new Date().toISOString() : null }
          : {}),
        ...(trigger_if !== undefined ? { trigger_if } : {}),
        ...(action_then !== undefined ? { action_then } : {}),
      };
      all[idx] = updated;
      await writeFallbackCommitments(supabase, all);
      return NextResponse.json({ ok: true, commitment: updated });
    }

    if (error) {
      throw new Error(`更新周承诺失败: ${error.message}`);
    }
    if (!data) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该承诺记录', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ ok: true, commitment: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新周承诺失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/commitments?id=<uuid> — 删除一条 If-Then 周承诺
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除本周 If-Then 行为承诺');
  }

  const id = request.nextUrl.searchParams.get('id')?.trim() ?? '';
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '缺少有效的承诺 id (UUID)', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    const { error } = await supabase.from('weekly_commitments').delete().eq('id', id);
    if (isTableMissing(error)) {
      const all = await readFallbackCommitments(supabase);
      await writeFallbackCommitments(
        supabase,
        all.filter((c) => c.id !== id),
      );
      return NextResponse.json({ ok: true, id });
    }
    if (error) {
      throw new Error(`删除周承诺失败: ${error.message}`);
    }
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    const message = err instanceof Error ? err.message : '删除周承诺失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
