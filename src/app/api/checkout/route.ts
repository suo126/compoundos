import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  CheckoutPayload,
  CheckoutResponse,
  DailyLogRecord,
  SyncChannelResult,
  SyncStatus,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { appendToGoogleSheets, appendToMonthlyGoogleDoc } from '@/lib/google';
import {
  createNotionKnowledgeCard,
  updateNotionCardGoogleDocUrl,
  type NotionWriteResult,
} from '@/lib/notion';
import { normalizeCheckoutPayload, parseCheckoutText } from '@/lib/parser';
import {
  XP_REWARDS,
  applyXpAndCheckGrandSlam,
  calculateLevelInfo,
  getEffectiveCurrentStreak,
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
  recordSyncOutboxFailure,
  supabaseNotConfiguredResponse,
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
    raw_json: z.string().optional(),
    payload: z.unknown().optional(),
    duration_minutes: z.number().int().min(1).max(600).optional(),
    log_date: dateStringSchema.optional(),
    practiced_vocab_ids: z.array(z.string().uuid()).optional(),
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
  tags: z.array(z.string().trim().min(1)).optional(),
  notes: z.string().optional(),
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
 * 非阻塞 n8n Webhook 旁路推送（5 秒超时，吞掉全部异常，绝不阻塞主响应）。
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

  const fire = async () => {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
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
    // 非 Next.js 请求上下文（如单元测试）降级为 detached Promise
    void fire();
  }

  return {
    status: 'ok',
    error: null,
    ref: webhookUrl,
  };
}

/**
 * POST /api/checkout — 高可用并发双写结账引擎
 * 1. 先落库 Supabase daily_logs + 可选 focus_sessions + user_stats（含全满贯与连胜/护盾）
 * 2. Promise.allSettled 并行同步 Notion / Google Sheets / Google Docs（隔离失败、未配置跳过）
 * 3. 非阻塞 5s 超时推送 n8n Webhook 旁路
 */
export async function POST(request: NextRequest) {
  const authError = requireAuth(request);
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
      return NextResponse.json<CheckoutResponse>(cached, {
        headers: { 'X-Idempotent-Replay': 'true' },
      });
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
  let effectiveDurationMinutes: number | undefined = input.duration_minutes;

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
      effectiveDurationMinutes === undefined &&
      parseResult.extractedDurationMinutes
    ) {
      effectiveDurationMinutes = parseResult.extractedDurationMinutes;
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
    // 1.5) 跨实例幂等校验：若携带 Idempotency-Key 且数据库近期已落库同键记录，直接返回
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
          .maybeSingle<{
            total_xp: number;
            current_streak: number;
            best_streak: number;
            shield_remaining: number;
            last_perfect_date: string | null;
            updated_at: string;
            id: number;
          }>();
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

    const rawPayloadToStore = idempotencyKey
      ? { ...payload, _idempotency_key: idempotencyKey }
      : payload;

    // 2) 主通道优先写入 Supabase（确保主流程必成功）
    const { data: insertedLog, error: logInsertError } = await supabase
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

    if (logInsertError || !insertedLog) {
      throw new Error(`写入 daily_logs 失败: ${logInsertError?.message ?? '未知错误'}`);
    }

    // 若附带专注/运动时长，同步记录一条 focus_sessions（xp_earned=0，避免与结账 XP 重复计算）
    if (effectiveDurationMinutes && effectiveDurationMinutes > 0) {
      const sessionCreatedAt =
        logDate === today ? createdAt : `${logDate}T12:00:00.000Z`;
      const { error: sessionInsertErr } = await supabase.from('focus_sessions').insert({
        pillar: payload.pillar,
        duration_minutes: effectiveDurationMinutes,
        xp_earned: 0,
        created_at: sessionCreatedAt,
      });
      if (sessionInsertErr) {
        console.error('[checkout] focus_sessions insert warning:', sessionInsertErr.message);
      }
    }

    // 若本次英语结账携带已练生词 ID，批量标记 practiced = true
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

    // 3) 结算 XP 与四大支柱全满贯（+50 XP + Streak/护盾）
    const { stats, grandSlamTriggered, totalXpAwarded } = await applyXpAndCheckGrandSlam(
      supabase,
      logDate,
      baseXp,
    );

    // 4) 高可用并发多写：Promise.allSettled 并行执行 Notion / Google Sheets / Google Docs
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

    // 若 Notion 与 Google Docs 均写入成功，异步将 GoogleDocURL 回填至 Notion 页面属性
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

    // 回填 daily_logs 的外部链接与最终 XP（若触发全满贯）
    const notionUrl = notionStatus.status === 'ok' ? notionStatus.ref ?? null : null;
    const docRef = docsStatus.status === 'ok' ? docsStatus.ref ?? null : null;

    let finalLog: DailyLogRecord = insertedLog;
    if (notionUrl || docRef || grandSlamTriggered) {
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

    // 5) n8n 练手旁路（非阻塞，5 秒超时，吞掉全部异常）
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

    // 将失败的外部同步通道最佳努力记入 sync_outbox 死信队列以便后续补发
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
    const currentStreak = getEffectiveCurrentStreak(stats, logDate);

    const responsePayload: CheckoutResponse = {
      ok: true,
      log: finalLog,
      payload,
      xp_earned: totalXpAwarded,
      total_xp: stats.total_xp,
      level: levelInfo.level,
      current_streak: currentStreak,
      sync_status: syncStatus,
    };
    if (idempotencyKey) {
      saveRecentIdempotentCheckout(idempotencyKey, responsePayload);
    }
    return NextResponse.json<CheckoutResponse>(responsePayload);
  } catch (err) {
    const message = err instanceof Error ? err.message : '结账处理失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
