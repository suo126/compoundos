import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  DAILY_CORE_PILLARS,
  type ApiErrorResponse,
  type CheckoutPayload,
  type CheckoutResponse,
  type DailyCorePillar,
  type DailyLogRecord,
  type SyncChannelResult,
  type SyncStatus,
  type UserStatsRecord,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { appendToGoogleSheets, appendToMonthlyGoogleDoc } from '@/lib/google';
import {
  createNotionKnowledgeCard,
  updateNotionCardGoogleDocUrl,
  type NotionWriteResult,
} from '@/lib/notion';
import { normalizeCheckoutPayload, parseCheckoutText } from '@/lib/parser';
import { logApiError } from '@/lib/v2/api-log';
import {
  XP_REWARDS,
  addDaysToDateString,
  applyXpAndCheckGrandSlam,
  calculateLevelInfo,
  evaluateDailyPillars,
  getAppSettings,
  getEffectiveCurrentStreak,
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
  recordSyncOutboxFailure,
  supabaseNotConfiguredResponse,
  toLocalDateString,
} from '@/lib/supabase';

const recentIdempotencyCache = new Map<string, { expiresAt: number; response: CheckoutResponse }>();

function getRecentIdempotentCheckout(key: string): CheckoutResponse | null {
  const now = Date.now();
  if (recentIdempotencyCache.size > 200) {
    for (const [k, v] of recentIdempotencyCache) {
      if (v.expiresAt <= now) recentIdempotencyCache.delete(k);
    }
  }
  const hit = recentIdempotencyCache.get(key);
  if (!hit || hit.expiresAt <= now) {
    recentIdempotencyCache.delete(key);
    return null;
  }
  return hit.response;
}

function saveRecentIdempotentCheckout(key: string, response: CheckoutResponse): void {
  recentIdempotencyCache.set(key, {
    expiresAt: Date.now() + 10 * 60 * 1000,
    response,
  });
}

const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidDateString, { message: 'log_date 必须是 YYYY-MM-DD 格式' });

const geminiCheckoutSchema = z
  .object({
    mode: z.literal('gemini_json'),
    raw_json: z.string().max(100_000, 'raw_json 超过 100KB 上限').optional(),
    payload: z.unknown().optional(),
    duration_minutes: z.number().int().min(1).max(600).optional(),
    skip_focus_session: z.boolean().optional(),
    log_date: dateStringSchema.optional(),
    practiced_vocab_ids: z.array(z.string().uuid()).max(100).optional(),
  })
  .refine(
    (data) =>
      data.payload !== undefined ||
      (typeof data.raw_json === 'string' && data.raw_json.trim().length > 0),
    { message: 'gemini_json 模式必须提供 payload 或 raw_json' },
  );

const quickLootCheckoutSchema = z.object({
  mode: z.literal('quick_loot'),
  pillar: z.enum(['english', 'coding', 'reading', 'thinking', 'fitness']),
  title: z.string().trim().min(1, '标题不能为空').max(200),
  loot_summary: z.string().trim().min(1, '战利品摘要不能为空').max(500),
  duration_minutes: z.number().int().min(1).max(600).optional(),
  skip_focus_session: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(30).optional(),
  notes: z.string().max(50_000, '笔记长度超过 50KB 上限').optional(),
  log_date: dateStringSchema.optional(),
});

const checkoutRequestSchema = z.discriminatedUnion('mode', [
  geminiCheckoutSchema,
  quickLootCheckoutSchema,
]);

function unwrapSettledChannel(
  settled: PromiseSettledResult<SyncChannelResult>,
  fallbackError: string,
): SyncChannelResult {
  if (settled.status === 'fulfilled') {
    return {
      status: settled.value.status,
      error: settled.value.error ?? null,
      ref: settled.value.ref ?? null,
    };
  }
  const message =
    settled.reason instanceof Error ? settled.reason.message : fallbackError;
  return {
    status: 'error',
    error: message,
    ref: null,
  };
}

/**
 * 非阻塞 n8n Webhook 旁路推送（严格 HTTPS、禁止重定向、5 秒超时，且绝不向客户端泄露完整 Webhook URL）。
 */
function dispatchN8nWebhookNonBlocking(body: Record<string, unknown>): SyncChannelResult {
  const webhookUrl = process.env.N8N_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return {
      status: 'skipped',
      error: 'N8N_WEBHOOK_URL 未配置',
      ref: null,
    };
  }

  let parsedWebhook: URL;
  try {
    parsedWebhook = new URL(webhookUrl);
    if (parsedWebhook.protocol !== 'https:') {
      return {
        status: 'error',
        error: 'N8N_WEBHOOK_URL 必须使用 https:// 协议',
        ref: null,
      };
    }
  } catch {
    return {
      status: 'error',
      error: 'N8N_WEBHOOK_URL 格式无效',
      ref: null,
    };
  }

  const fire = async () => {
    try {
      await fetch(parsedWebhook.toString(), {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'CompoundOS/1.0',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // 旁路练手通道：严格吞掉超时、DNS、网络或 5xx 异常，绝不影响主流程
    }
  };

  try {
    after(fire);
  } catch {
    void fire();
  }

  return {
    status: 'ok',
    error: null,
    ref: null,
  };
}

/**
 * 预计算包含本次待落库日志/时长后，当日四大核心支柱是否全部达标。
 */
async function computeProjectedAllCompleted(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  targetDate: string,
  incomingPillar: string,
  incomingDurationMinutes: number | undefined,
): Promise<{ allCompleted: boolean; previousShieldRemaining: number | null }> {
  const [settings, sessionsRes, logsRes, statsRes] = await Promise.all([
    getAppSettings(supabase),
    supabase
      .from('focus_sessions')
      .select('pillar, duration_minutes, created_at')
      .gte('created_at', `${addDaysToDateString(targetDate, -1)}T00:00:00.000Z`)
      .lt('created_at', `${addDaysToDateString(targetDate, 2)}T00:00:00.000Z`),
    supabase
      .from('daily_logs')
      .select('pillar')
      .eq('log_date', targetDate),
    supabase
      .from('user_stats')
      .select('shield_remaining')
      .eq('id', 1)
      .maybeSingle<{ shield_remaining: number }>(),
  ]);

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
      logsCountByPillar[l.pillar as DailyCorePillar] += 1;
    } else if (l.pillar === 'thinking') {
      logsCountByPillar.reading += 1;
    }
  }

  if ((DAILY_CORE_PILLARS as readonly string[]).includes(incomingPillar)) {
    const p = incomingPillar as DailyCorePillar;
    logsCountByPillar[p] += 1;
    if (incomingDurationMinutes && incomingDurationMinutes > 0) {
      minutesByPillar[p] += incomingDurationMinutes;
      sessionsCountByPillar[p] += 1;
    }
  } else if (incomingPillar === 'thinking') {
    logsCountByPillar.reading += 1;
  }

  const prevShield =
    statsRes.data && typeof statsRes.data.shield_remaining === 'number'
      ? statsRes.data.shield_remaining
      : null;

  return {
    allCompleted: evaluateDailyPillars(settings.daily_targets, {
      minutesByPillar,
      logsCountByPillar,
      sessionsCountByPillar,
    }).allCompleted,
    previousShieldRemaining: prevShield,
  };
}

/**
 * POST /api/checkout — 高可用并发双写结账引擎
 * 1. 优先通过单事务 RPC (checkout_log_and_xp_atomic) 原子完成幂等判重 + 落库 + XP 结算
 * 2. Promise.allSettled 并行同步 Notion / Google Sheets / Google Docs（隔离失败、失败入 sync_outbox）
 * 3. 非阻塞 5s 超时推送 n8n Webhook 旁路（零敏感 URL 回传）
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('提交结账与战利品归档');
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

  const parsedReq = checkoutRequestSchema.safeParse(rawBody);
  if (!parsedReq.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '结账请求参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsedReq.error),
      },
      { status: 400 },
    );
  }

  const input = parsedReq.data;
  const idempotencyKey =
    request.headers.get('idempotency-key')?.trim().slice(0, 128) || null;
  if (idempotencyKey) {
    const cached = getRecentIdempotentCheckout(idempotencyKey);
    if (cached) {
      return NextResponse.json<CheckoutResponse>(
        {
          ...cached,
          grand_slam_triggered: false,
          shield_consumed: false,
          level_up: false,
          previous_level: cached.level,
        },
        {
          headers: { 'X-Idempotent-Replay': 'true' },
        },
      );
    }
  }

  const today = getTodayDateString();
  const logDate = input.log_date ?? today;
  if (logDate > today) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `log_date 不能晚于今天（${today}），请核对日期后重试`,
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }
  const createdAt = new Date().toISOString();

  // 1) 标准化为严格 CheckoutPayload
  let payload: CheckoutPayload;
  let baseXp: number;
  let effectiveDurationMinutes: number | undefined = input.skip_focus_session
    ? undefined
    : input.duration_minutes;

  if (input.mode === 'gemini_json') {
    const parseResult =
      input.payload !== undefined
        ? normalizeCheckoutPayload(input.payload)
        : parseCheckoutText(input.raw_json ?? '');

    if (!parseResult.ok) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: parseResult.error,
          code: 'VALIDATION_ERROR',
          details: parseResult.details,
        },
        { status: 400 },
      );
    }

    payload = parseResult.data;
    baseXp = XP_REWARDS.CHECKOUT;
    if (
      !input.skip_focus_session &&
      effectiveDurationMinutes === undefined &&
      parseResult.extractedDurationMinutes
    ) {
      // P0-10 服务端兜底防双倍记时：若同支柱 20 分钟内已有专注记录，则不自动从文本提取时长二次写 focus_sessions
      const twentyMinAgoIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      const { data: recentSessions } = await supabase
        .from('focus_sessions')
        .select('id')
        .eq('pillar', payload.pillar)
        .gte('created_at', twentyMinAgoIso)
        .limit(1);
      if (!recentSessions || recentSessions.length === 0) {
        effectiveDurationMinutes = parseResult.extractedDurationMinutes;
      }
    }
  } else {
    const cleanTags =
      input.tags && input.tags.length > 0
        ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
        : [input.pillar, 'quick_loot'];

    const extraNotes = input.notes?.trim();
    payload = {
      title: input.title,
      pillar: input.pillar,
      takeaways: [input.loot_summary],
      action_scenario:
        input.pillar === 'fitness'
          ? '保持规律训练节奏，在下次训练中复盘动作质量与体感负荷。'
          : '在下次遇到同类情境时快速回想本次极速记录的核心要点。',
      review_question: `回顾「${input.title}」：当时最关键的触发点或收获是什么？`,
      loot_summary: input.loot_summary,
      tags: cleanTags,
      source_type: input.pillar === 'fitness' ? 'fitness' : 'quick_loot',
      full_notes: extraNotes
        ? `## ${input.title}\n\n${input.loot_summary}\n\n${extraNotes}`
        : `## ${input.title}\n\n${input.loot_summary}`,
    };
    baseXp = XP_REWARDS.QUICK_LOOT;
  }

  try {
    const rawPayloadToStore = idempotencyKey
      ? { ...payload, _idempotency_key: idempotencyKey }
      : payload;

    const sessionCreatedAt =
      logDate === today ? createdAt : `${logDate}T12:00:00.000Z`;

    let insertedLog: DailyLogRecord | null = null;
    let stats: UserStatsRecord | null = null;
    let grandSlamTriggered = false;
    let shieldConsumed = false;
    let totalXpAwarded = baseXp;
    let atomicHandled = false;

    // 2) 优先走单事务原子结账 RPC（数据库级 UNIQUE(idempotency_key) + 原子 XP/全满贯结算）
    const {
      allCompleted: projectedAllCompleted,
      previousShieldRemaining,
    } = await computeProjectedAllCompleted(
      supabase,
      logDate,
      payload.pillar,
      effectiveDurationMinutes,
    );

    const atomicRes = await supabase.rpc('checkout_log_and_xp_atomic', {
      p_idempotency_key: idempotencyKey,
      p_log_date: logDate,
      p_pillar: payload.pillar,
      p_title: payload.title,
      p_loot_summary: payload.loot_summary,
      p_base_xp: baseXp,
      p_raw_payload: rawPayloadToStore,
      p_created_at: createdAt,
      p_duration_minutes:
        effectiveDurationMinutes && effectiveDurationMinutes > 0
          ? effectiveDurationMinutes
          : null,
      p_session_created_at: sessionCreatedAt,
      p_all_completed: projectedAllCompleted,
      p_grand_slam_bonus: XP_REWARDS.GRAND_SLAM,
    });

    if (!atomicRes.error && atomicRes.data) {
      const row = (Array.isArray(atomicRes.data) ? atomicRes.data[0] : atomicRes.data) as
        | {
            is_duplicate: boolean;
            log_id: string;
            log_date: string;
            pillar: DailyLogRecord['pillar'];
            title: string;
            loot_summary: string;
            xp_earned: number;
            notion_url: string | null;
            doc_ref: string | null;
            raw_payload: Record<string, unknown>;
            created_at: string;
            total_xp: number;
            current_streak: number;
            best_streak: number;
            shield_remaining: number;
            last_perfect_date: string | null;
            stats_updated_at: string;
            grand_slam_triggered: boolean;
            total_xp_awarded: number;
          }
        | undefined;

      if (row && row.log_id) {
        const logRow: DailyLogRecord = {
          id: row.log_id,
          log_date: row.log_date,
          pillar: row.pillar,
          title: row.title,
          loot_summary: row.loot_summary,
          xp_earned: Number(row.xp_earned) || 0,
          notion_url: row.notion_url,
          doc_ref: row.doc_ref,
          raw_payload: row.raw_payload,
          created_at: row.created_at,
        };
        const statsRow: UserStatsRecord = {
          id: 1,
          total_xp: Number(row.total_xp) || 0,
          current_streak: Number(row.current_streak) || 0,
          best_streak: Number(row.best_streak) || 0,
          shield_remaining: Number(row.shield_remaining) || 0,
          last_perfect_date: row.last_perfect_date,
          updated_at: row.stats_updated_at,
        };

        if (row.is_duplicate) {
          const levelInfo = calculateLevelInfo(statsRow.total_xp);
          const replayResp: CheckoutResponse = {
            ok: true,
            log: logRow,
            payload,
            xp_earned: 0,
            total_xp: statsRow.total_xp,
            level: levelInfo.level,
            previous_level: levelInfo.level,
            level_up: false,
            grand_slam_triggered: false,
            shield_consumed: false,
            shield_remaining: statsRow.shield_remaining,
            current_streak: getEffectiveCurrentStreak(statsRow, logDate),
            sync_status: {
              notion: { status: logRow.notion_url ? 'ok' : 'skipped', error: null, ref: logRow.notion_url },
              sheets: { status: 'skipped', error: '幂等重放跳过外部双写', ref: null },
              docs: { status: logRow.doc_ref ? 'ok' : 'skipped', error: null, ref: logRow.doc_ref },
              n8n: { status: 'skipped', error: '幂等重放跳过旁路推送', ref: null },
            },
          };
          if (idempotencyKey) {
            saveRecentIdempotentCheckout(idempotencyKey, replayResp);
          }
          return NextResponse.json<CheckoutResponse>(replayResp, {
            headers: { 'X-Idempotent-Replay': 'true' },
          });
        }

        insertedLog = logRow;
        stats = statsRow;
        grandSlamTriggered = Boolean(row.grand_slam_triggered);
        shieldConsumed =
          grandSlamTriggered &&
          previousShieldRemaining !== null &&
          previousShieldRemaining > 0 &&
          statsRow.shield_remaining === previousShieldRemaining - 1;
        totalXpAwarded = Number(row.total_xp_awarded) || baseXp;
        atomicHandled = true;
      }
    } else if (
      atomicRes.error &&
      atomicRes.error.code !== '42883' &&
      atomicRes.error.code !== 'PGRST202'
    ) {
      throw new Error(`原子结账 RPC 失败: ${atomicRes.error.message}`);
    }

    // 2b) 降级路径（兼容尚未执行 migration_v6 的环境；带回滚补偿防孤儿行毒化）
    if (!atomicHandled) {
      if (idempotencyKey) {
        const { data: existingIdempotent } = await supabase
          .from('daily_logs')
          .select(
            'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
          )
          .contains('raw_payload', { _idempotency_key: idempotencyKey })
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle<DailyLogRecord>();

        if (existingIdempotent) {
          const { data: statsRow } = await supabase
            .from('user_stats')
            .select('*')
            .eq('id', 1)
            .maybeSingle<UserStatsRecord>();
          const totalXp = Number(statsRow?.total_xp) || existingIdempotent.xp_earned;
          const levelInfo = calculateLevelInfo(totalXp);
          const currentStreak = statsRow ? getEffectiveCurrentStreak(statsRow, logDate) : 0;
          const replayResp: CheckoutResponse = {
            ok: true,
            log: existingIdempotent,
            payload,
            xp_earned: 0,
            total_xp: totalXp,
            level: levelInfo.level,
            previous_level: levelInfo.level,
            level_up: false,
            grand_slam_triggered: false,
            shield_consumed: false,
            shield_remaining: Number(statsRow?.shield_remaining) || 0,
            current_streak: currentStreak,
            sync_status: {
              notion: { status: existingIdempotent.notion_url ? 'ok' : 'skipped', error: null, ref: existingIdempotent.notion_url },
              sheets: { status: 'skipped', error: '幂等重放跳过外部双写', ref: null },
              docs: { status: existingIdempotent.doc_ref ? 'ok' : 'skipped', error: null, ref: existingIdempotent.doc_ref },
              n8n: { status: 'skipped', error: '幂等重放跳过旁路推送', ref: null },
            },
          };
          saveRecentIdempotentCheckout(idempotencyKey, replayResp);
          return NextResponse.json<CheckoutResponse>(replayResp, {
            headers: { 'X-Idempotent-Replay': 'true' },
          });
        }
      }

      const { data: fallbackLog, error: logInsertError } = await supabase
        .from('daily_logs')
        .insert({
          log_date: logDate,
          pillar: payload.pillar,
          title: payload.title,
          loot_summary: payload.loot_summary,
          xp_earned: baseXp,
          notion_url: null,
          doc_ref: null,
          raw_payload: rawPayloadToStore,
          created_at: createdAt,
        })
        .select(
          'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
        )
        .single<DailyLogRecord>();

      if (logInsertError || !fallbackLog) {
        throw new Error(`写入 daily_logs 失败: ${logInsertError?.message ?? '未知错误'}`);
      }

      let insertedSessionId: string | null = null;
      try {
        if (effectiveDurationMinutes && effectiveDurationMinutes > 0) {
          const { data: sessionRow, error: sessionInsertErr } = await supabase
            .from('focus_sessions')
            .insert({
              pillar: payload.pillar,
              duration_minutes: effectiveDurationMinutes,
              xp_earned: 0,
              created_at: sessionCreatedAt,
            })
            .select('id')
            .maybeSingle<{ id: string }>();
          if (sessionInsertErr) {
            console.error('[checkout] focus_sessions insert warning:', sessionInsertErr.message);
          } else {
            insertedSessionId = sessionRow?.id ?? null;
          }
        }

        const xpResult = await applyXpAndCheckGrandSlam(supabase, logDate, baseXp);
        insertedLog = fallbackLog;
        stats = xpResult.stats;
        grandSlamTriggered = xpResult.grandSlamTriggered;
        shieldConsumed = xpResult.shieldConsumed;
        totalXpAwarded = xpResult.totalXpAwarded;
      } catch (xpErr) {
        // 补偿回滚：XP 结算失败时删除刚插入的日志与专注记录，防止重试命中孤儿幂等键永久丢 XP
        await supabase.from('daily_logs').delete().eq('id', fallbackLog.id);
        if (insertedSessionId) {
          await supabase.from('focus_sessions').delete().eq('id', insertedSessionId);
        }
        throw xpErr;
      }
    }

    if (!insertedLog || !stats) {
      throw new Error('结账事务返回状态异常');
    }

    // 2.5) 若本次英语结账携带已练生词 ID，批量标记 practiced = true
    if (
      input.mode === 'gemini_json' &&
      input.practiced_vocab_ids &&
      input.practiced_vocab_ids.length > 0
    ) {
      const { error: vocabErr } = await supabase
        .from('vocab_queue')
        .update({ practiced: true })
        .in('id', input.practiced_vocab_ids);
      if (vocabErr) {
        console.error('[checkout] vocab_queue update warning:', vocabErr.message);
      }
    }

    // 3) 高可用并发多写：Promise.allSettled 并行执行 Notion / Google Sheets / Google Docs
    const [notionSettled, sheetsSettled, docsSettled] = await Promise.allSettled([
      createNotionKnowledgeCard(payload, { logDate }),
      appendToGoogleSheets(payload, {
        logDate,
        createdAt,
        xpEarned: totalXpAwarded,
        durationMinutes: effectiveDurationMinutes,
      }),
      appendToMonthlyGoogleDoc(payload, {
        logDate,
        createdAt,
      }),
    ]);

    const notionRaw: NotionWriteResult | null =
      notionSettled.status === 'fulfilled' ? notionSettled.value : null;

    const notionStatus = unwrapSettledChannel(notionSettled, 'Notion 同步异常');
    const sheetsStatus = unwrapSettledChannel(sheetsSettled, 'Google Sheets 同步异常');
    const docsStatus = unwrapSettledChannel(docsSettled, 'Google Docs 归档异常');

    if (
      notionRaw?.status === 'ok' &&
      notionRaw.pageId &&
      docsStatus.status === 'ok' &&
      docsStatus.ref
    ) {
      const pageId = notionRaw.pageId;
      const docUrl = docsStatus.ref;
      try {
        after(() => updateNotionCardGoogleDocUrl(pageId, docUrl));
      } catch {
        void updateNotionCardGoogleDocUrl(pageId, docUrl);
      }
    }

    const notionUrl = notionStatus.status === 'ok' ? notionStatus.ref ?? null : null;
    const docRef = docsStatus.status === 'ok' ? docsStatus.ref ?? null : null;

    let finalLog: DailyLogRecord = insertedLog;
    if (notionUrl || docRef || (!atomicHandled && grandSlamTriggered)) {
      const { data: updatedLog } = await supabase
        .from('daily_logs')
        .update({
          notion_url: notionUrl,
          doc_ref: docRef,
          xp_earned: totalXpAwarded,
        })
        .eq('id', insertedLog.id)
        .select(
          'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
        )
        .single<DailyLogRecord>();

      if (updatedLog) {
        finalLog = updatedLog;
      }
    }

    // 4) n8n 旁路推送（非阻塞，不回传敏感 Webhook URL）
    const n8nStatus = dispatchN8nWebhookNonBlocking({
      event: 'compoundos.checkout',
      mode: input.mode,
      log_id: finalLog.id,
      log_date: logDate,
      created_at: createdAt,
      xp_earned: totalXpAwarded,
      grand_slam_triggered: grandSlamTriggered,
      duration_minutes: effectiveDurationMinutes ?? 0,
      notion_url: notionUrl,
      doc_ref: docRef,
      payload,
    });

    const syncStatus: SyncStatus = {
      notion: notionStatus,
      sheets: sheetsStatus,
      docs: docsStatus,
      n8n: n8nStatus,
    };

    // 将失败的外部同步通道记入 sync_outbox 死信队列以便 /api/sync-outbox 重放补发
    const outboxWrites: Promise<void>[] = [];
    if (notionStatus.status === 'error') {
      outboxWrites.push(
        recordSyncOutboxFailure(supabase, {
          channel: 'notion',
          dailyLogId: insertedLog.id,
          payload: { logDate, payload },
          error: notionStatus.error ?? 'Notion 同步失败',
        }),
      );
    }
    if (sheetsStatus.status === 'error') {
      outboxWrites.push(
        recordSyncOutboxFailure(supabase, {
          channel: 'sheets',
          dailyLogId: insertedLog.id,
          payload: { logDate, createdAt, xpEarned: totalXpAwarded, durationMinutes: effectiveDurationMinutes, payload },
          error: sheetsStatus.error ?? 'Google Sheets 同步失败',
        }),
      );
    }
    if (docsStatus.status === 'error') {
      outboxWrites.push(
        recordSyncOutboxFailure(supabase, {
          channel: 'docs',
          dailyLogId: insertedLog.id,
          payload: { logDate, createdAt, payload },
          error: docsStatus.error ?? 'Google Docs 归档失败',
        }),
      );
    }
    if (outboxWrites.length > 0) {
      await Promise.allSettled(outboxWrites);
    }

    const levelInfo = calculateLevelInfo(stats.total_xp);
    const previousTotalXp = Math.max(0, stats.total_xp - totalXpAwarded);
    const previousLevel = calculateLevelInfo(previousTotalXp).level;
    const levelUp = levelInfo.level > previousLevel;
    const currentStreak = getEffectiveCurrentStreak(stats, logDate);

    const responsePayload: CheckoutResponse = {
      ok: true,
      log: finalLog,
      payload,
      xp_earned: totalXpAwarded,
      total_xp: stats.total_xp,
      level: levelInfo.level,
      previous_level: previousLevel,
      level_up: levelUp,
      grand_slam_triggered: grandSlamTriggered,
      shield_consumed: shieldConsumed,
      shield_remaining: stats.shield_remaining,
      current_streak: currentStreak,
      sync_status: syncStatus,
    };
    if (idempotencyKey) {
      saveRecentIdempotentCheckout(idempotencyKey, responsePayload);
    }
    return NextResponse.json<CheckoutResponse>(responsePayload);
  } catch (err) {
    logApiError({
      route: 'POST /api/checkout',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '结账处理失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
