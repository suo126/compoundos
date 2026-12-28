import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  CodingMilestone,
  DailyLogRecord,
  SyncChannelResult,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { appendToGoogleSheets, appendToMonthlyGoogleDoc } from '@/lib/google';
import {
  createNotionKnowledgeCard,
  updateNotionCardGoogleDocUrl,
  type NotionWriteResult,
} from '@/lib/notion';
import {
  applyXpAndCheckGrandSlam,
  calculateLevelInfo,
  getOrInitUserStats,
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
  recordSyncOutboxFailure,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import { V2_XP_REWARDS } from '@/lib/xp';
import {
  extractHistoricalCodingCandidates,
  normalizeHistoricalCodingItem,
  toCodingCheckoutPayload,
  type HistoricalImportChannelKey,
  type HistoricalImportChannelSummary,
  type HistoricalImportItemResult,
  type HistoricalImportResponse,
} from '@/lib/coding-utils';

const MAX_BATCH_ITEMS = 10;

const importHistoryRequestSchema = z
  .object({
    raw_json: z.string().max(200_000, 'raw_json 超过 200KB 上限').optional(),
    raw_text: z.string().max(200_000, 'raw_text 超过 200KB 上限').optional(),
    items: z.array(z.unknown()).max(MAX_BATCH_ITEMS, `单批最多导入 ${MAX_BATCH_ITEMS} 条`).optional(),
    log_date: z
      .string()
      .trim()
      .refine(isValidDateString, { message: 'log_date 必须是 YYYY-MM-DD 格式' })
      .optional(),
    sync_to_roadmap: z.boolean().optional(),
    syncToRoadmap: z.boolean().optional(),
    roadmap_phase: z.string().trim().max(80).optional(),
    roadmapPhase: z.string().trim().max(80).optional(),
  })
  .refine(
    (data) =>
      (Array.isArray(data.items) && data.items.length > 0) ||
      (typeof data.raw_json === 'string' && data.raw_json.trim().length > 0) ||
      (typeof data.raw_text === 'string' && data.raw_text.trim().length > 0),
    { message: '请提供粘贴的历史课程 JSON 文本（raw_json / raw_text）或 items 数组' },
  );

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

function createEmptyChannelSummary(): HistoricalImportChannelSummary {
  return {
    supabase: { ok: 0, skipped: 0, error: 0 },
    notion: { ok: 0, skipped: 0, error: 0 },
    sheets: { ok: 0, skipped: 0, error: 0 },
    docs: { ok: 0, skipped: 0, error: 0 },
    roadmap: { ok: 0, skipped: 0, error: 0 },
  };
}

function tallyChannels(
  summary: HistoricalImportChannelSummary,
  channels: Record<HistoricalImportChannelKey, SyncChannelResult>,
) {
  const keys: HistoricalImportChannelKey[] = [
    'supabase',
    'notion',
    'sheets',
    'docs',
    'roadmap',
  ];
  for (const key of keys) {
    const state = channels[key].status;
    summary[key][state] += 1;
  }
}

/**
 * POST /api/coding/import-history
 * 历史编程课程批量同步器：
 * 1) 容错剥离 Markdown 围栏并提取 JSON 数组或单条 JSON 对象
 * 2) 逐条写入 Supabase daily_logs，并并发同步 Notion / Google Sheets / Google Docs
 * 3) 单条失败绝不中断整批，汇总返回 importedCount / failedCount 与各通道详细状态
 * 4) 若勾选 sync_to_roadmap，则在 coding_milestones 中自动插入/点亮对应的 done 节点
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('批量同步历史编程课程');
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

  const parsedReq = importHistoryRequestSchema.safeParse(rawBody);
  if (!parsedReq.success) {
    const flattened = z.flattenError(parsedReq.error);
    const firstMsg =
      Object.values(flattened.fieldErrors).flat()[0] ||
      flattened.formErrors[0] ||
      '历史课程批量导入参数校验失败';
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: firstMsg,
        code: 'VALIDATION_ERROR',
        details: flattened,
      },
      { status: 400 },
    );
  }

  const input = parsedReq.data;
  const today = getTodayDateString();
  const logDate = input.log_date ?? today;
  if (logDate > today) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `log_date 不能晚于今天（${today}）`,
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }
  const syncToRoadmap = Boolean(input.sync_to_roadmap ?? input.syncToRoadmap ?? false);
  const roadmapPhase =
    (input.roadmap_phase ?? input.roadmapPhase)?.trim() || '历史补录 · 已掌握';

  // 1) 提取候选数组
  let candidates: unknown[];
  if (Array.isArray(input.items) && input.items.length > 0) {
    candidates = input.items;
  } else {
    const rawSource = input.raw_json?.trim() || input.raw_text?.trim() || '';
    const extracted = extractHistoricalCodingCandidates(rawSource);
    if (!extracted.ok) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: extracted.error,
          code: 'VALIDATION_ERROR',
        },
        { status: 400 },
      );
    }
    candidates = extracted.candidates;
  }

  if (candidates.length === 0) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '未解析到任何可导入的历史编程课程条目',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  if (candidates.length > MAX_BATCH_ITEMS) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `单次批量导入上限为 ${MAX_BATCH_ITEMS} 条，当前共 ${candidates.length} 条，请分批粘贴提交。`,
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  // 若勾选同步路线图，预先加载现有里程碑以做智能去重与 sort_order 递增
  let existingMilestonesByTitle = new Map<string, CodingMilestone>();
  let nextSortOrder = 1;
  let roadmapTableError: string | null = null;

  if (syncToRoadmap) {
    const { data: existingRows, error: msErr } = await supabase
      .from('coding_milestones')
      .select(
        'id, sort_order, phase, title, description, status, completed_at, key_takeaway, notion_url',
      )
      .order('sort_order', { ascending: true });

    if (msErr) {
      roadmapTableError = msErr.message;
    } else {
      const list = (existingRows ?? []) as CodingMilestone[];
      existingMilestonesByTitle = new Map(
        list.map((m) => [m.title.trim().toLowerCase(), m]),
      );
      const maxSort = list.reduce(
        (acc, m) => (m.sort_order > acc ? m.sort_order : acc),
        0,
      );
      nextSortOrder = maxSort + 1;
    }
  }

  const results: HistoricalImportItemResult[] = [];
  const channelSummary = createEmptyChannelSummary();
  let importedCount = 0;
  let failedCount = 0;
  let roadmapSyncedCount = 0;
  const itemXp = V2_XP_REWARDS.CODING_HISTORICAL_IMPORT_ITEM;

  // 2) 逐条串行处理（避免并发写入同一篇 Google Docs 出现索引竞态），单条内部三通道并发容错
  for (let i = 0; i < candidates.length; i += 1) {
    const normalized = normalizeHistoricalCodingItem(candidates[i], i);

    if (!normalized.ok) {
      failedCount += 1;
      const failedChannels: Record<HistoricalImportChannelKey, SyncChannelResult> = {
        supabase: { status: 'error', error: normalized.error, ref: null },
        notion: { status: 'skipped', error: '该条格式校验未通过', ref: null },
        sheets: { status: 'skipped', error: '该条格式校验未通过', ref: null },
        docs: { status: 'skipped', error: '该条格式校验未通过', ref: null },
        roadmap: { status: 'skipped', error: '该条格式校验未通过', ref: null },
      };
      tallyChannels(channelSummary, failedChannels);
      results.push({
        lesson_title: normalized.label,
        ok: false,
        error: normalized.error,
        channels: failedChannels,
      });
      continue;
    }

    const item = normalized.item;
    const payload = toCodingCheckoutPayload(item);
    const createdAt = new Date().toISOString();

    try {
      // 2.1 主通道：写入 Supabase daily_logs
      const { data: insertedLog, error: logInsertError } = await supabase
        .from('daily_logs')
        .insert({
          log_date: logDate,
          pillar: 'coding',
          title: payload.title,
          loot_summary: payload.loot_summary,
          xp_earned: itemXp,
          notion_url: null,
          doc_ref: null,
          raw_payload: {
            ...payload,
            imported_from: 'historical_coding',
          },
          created_at: createdAt,
        })
        .select(
          'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
        )
        .single<DailyLogRecord>();

      if (logInsertError || !insertedLog) {
        throw new Error(
          `写入 daily_logs 失败: ${logInsertError?.message ?? '未知错误'}`,
        );
      }

      // 2.2 并发三路同步：Notion / Google Sheets / Google Docs（单通道异常隔离）
      const [notionSettled, sheetsSettled, docsSettled] = await Promise.allSettled([
        createNotionKnowledgeCard(payload, { logDate }),
        appendToGoogleSheets(payload, {
          logDate,
          createdAt,
          xpEarned: itemXp,
          durationMinutes: 0,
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

      const notionUrl = notionStatus.status === 'ok' ? notionStatus.ref ?? null : null;
      const docRef = docsStatus.status === 'ok' ? docsStatus.ref ?? null : null;

      // 若 Notion 与 Google Docs 均成功，异步回填 GoogleDocURL 属性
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

      // 回填 daily_logs 外部链接
      if (notionUrl || docRef) {
        await supabase
          .from('daily_logs')
          .update({
            notion_url: notionUrl,
            doc_ref: docRef,
          })
          .eq('id', insertedLog.id);
      }

      // 将失败的外部同步通道记入 sync_outbox 以便后续重放
      const outboxPromises: Promise<void>[] = [];
      if (notionStatus.status === 'error') {
        outboxPromises.push(
          recordSyncOutboxFailure(supabase, {
            channel: 'notion',
            dailyLogId: insertedLog.id,
            payload: { logDate, payload },
            error: notionStatus.error ?? 'Notion 同步失败',
          }),
        );
      }
      if (sheetsStatus.status === 'error') {
        outboxPromises.push(
          recordSyncOutboxFailure(supabase, {
            channel: 'sheets',
            dailyLogId: insertedLog.id,
            payload: { logDate, createdAt, xpEarned: itemXp, durationMinutes: 0, payload },
            error: sheetsStatus.error ?? 'Google Sheets 同步失败',
          }),
        );
      }
      if (docsStatus.status === 'error') {
        outboxPromises.push(
          recordSyncOutboxFailure(supabase, {
            channel: 'docs',
            dailyLogId: insertedLog.id,
            payload: { logDate, createdAt, payload },
            error: docsStatus.error ?? 'Google Docs 归档失败',
          }),
        );
      }
      if (outboxPromises.length > 0) {
        await Promise.allSettled(outboxPromises);
      }

      // 2.3 可选：同步生成/点亮 coding_milestones 中的 done 节点
      let roadmapStatus: SyncChannelResult;
      let milestoneId: string | null = null;

      if (!syncToRoadmap) {
        roadmapStatus = {
          status: 'skipped',
          error: '未勾选同步写入路线图',
          ref: null,
        };
      } else if (roadmapTableError) {
        roadmapStatus = {
          status: 'error',
          error: `路线图表不可用：${roadmapTableError}`,
          ref: null,
        };
      } else {
        try {
          const titleKey = payload.title.trim().toLowerCase();
          const matchedExisting = existingMilestonesByTitle.get(titleKey);
          const mergedTakeaway = payload.takeaways
            .map((t, idx) => `${idx + 1}. ${t}`)
            .join('\n');

          if (matchedExisting) {
            const { data: updatedMs, error: updErr } = await supabase
              .from('coding_milestones')
              .update({
                status: 'done',
                completed_at: matchedExisting.completed_at ?? createdAt,
                key_takeaway: matchedExisting.key_takeaway?.trim()
                  ? matchedExisting.key_takeaway
                  : mergedTakeaway,
                notion_url: matchedExisting.notion_url ?? notionUrl,
              })
              .eq('id', matchedExisting.id)
              .select(
                'id, sort_order, phase, title, description, status, completed_at, key_takeaway, notion_url',
              )
              .single<CodingMilestone>();

            if (updErr || !updatedMs) {
              throw new Error(updErr?.message ?? '更新同名路线图节点失败');
            }
            existingMilestonesByTitle.set(titleKey, updatedMs);
            milestoneId = updatedMs.id;
            roadmapSyncedCount += 1;
            roadmapStatus = {
              status: 'ok',
              error: null,
              ref: '已匹配并点亮现有路线图节点',
            };
          } else {
            const assignedOrder = nextSortOrder;
            nextSortOrder += 1;
            const { data: insertedMs, error: insErr } = await supabase
              .from('coding_milestones')
              .insert({
                sort_order: assignedOrder,
                phase: roadmapPhase,
                title: payload.title,
                description: payload.loot_summary,
                status: 'done',
                completed_at: createdAt,
                key_takeaway: mergedTakeaway,
                notion_url: notionUrl,
              })
              .select(
                'id, sort_order, phase, title, description, status, completed_at, key_takeaway, notion_url',
              )
              .single<CodingMilestone>();

            if (insErr || !insertedMs) {
              throw new Error(insErr?.message ?? '插入路线图节点失败');
            }
            existingMilestonesByTitle.set(titleKey, insertedMs);
            milestoneId = insertedMs.id;
            roadmapSyncedCount += 1;
            roadmapStatus = {
              status: 'ok',
              error: null,
              ref: '已新增路线图通关节点',
            };
          }
        } catch (msCatchErr) {
          roadmapStatus = {
            status: 'error',
            error:
              msCatchErr instanceof Error
                ? msCatchErr.message
                : '同步路线图节点失败',
            ref: null,
          };
        }
      }

      const itemChannels: Record<HistoricalImportChannelKey, SyncChannelResult> = {
        supabase: { status: 'ok', error: null, ref: insertedLog.id },
        notion: notionStatus,
        sheets: sheetsStatus,
        docs: docsStatus,
        roadmap: roadmapStatus,
      };

      tallyChannels(channelSummary, itemChannels);
      importedCount += 1;

      results.push({
        lesson_title: payload.title,
        ok: true,
        log_id: insertedLog.id,
        notion_url: notionUrl,
        doc_ref: docRef,
        milestone_id: milestoneId,
        channels: itemChannels,
      });
    } catch (itemErr) {
      failedCount += 1;
      const errMsg = itemErr instanceof Error ? itemErr.message : '单条历史课程写入失败';
      const failedChannels: Record<HistoricalImportChannelKey, SyncChannelResult> = {
        supabase: { status: 'error', error: errMsg, ref: null },
        notion: { status: 'skipped', error: '主库写入失败，已跳过', ref: null },
        sheets: { status: 'skipped', error: '主库写入失败，已跳过', ref: null },
        docs: { status: 'skipped', error: '主库写入失败，已跳过', ref: null },
        roadmap: { status: 'skipped', error: '主库写入失败，已跳过', ref: null },
      };
      tallyChannels(channelSummary, failedChannels);
      results.push({
        lesson_title: payload.title,
        ok: false,
        error: errMsg,
        channels: failedChannels,
      });
    }
  }

  // 3) 统一结算本批次补录 XP（不写 focus_sessions，不虚增当日专注时长）
  let xpEarned = 0;
  let totalXp = 0;
  let level: number | undefined;
  let previousLevel: number | undefined;
  let levelUp = false;
  let grandSlamTriggered = false;
  let shieldConsumed = false;
  let shieldRemaining: number | undefined;

  try {
    if (importedCount > 0) {
      const batchBaseXp = importedCount * itemXp;
      const xpResult = await applyXpAndCheckGrandSlam(supabase, logDate, batchBaseXp);
      xpEarned = xpResult.totalXpAwarded;
      totalXp = xpResult.stats.total_xp;
      grandSlamTriggered = xpResult.grandSlamTriggered;
      shieldConsumed = xpResult.shieldConsumed;
      shieldRemaining = xpResult.stats.shield_remaining;
      const levelInfo = calculateLevelInfo(totalXp);
      const prevLv = calculateLevelInfo(Math.max(0, totalXp - xpEarned)).level;
      level = levelInfo.level;
      previousLevel = prevLv;
      levelUp = levelInfo.level > prevLv;

      // 若本次批量补录触发今日全满贯，将 +50 XP 回填至本批最后一条战利品小票以便汇总口径一致
      if (grandSlamTriggered && xpEarned > batchBaseXp) {
        const lastOkResult = [...results].reverse().find((r) => r.ok && r.log_id);
        if (lastOkResult?.log_id) {
          await supabase
            .from('daily_logs')
            .update({ xp_earned: itemXp + (xpEarned - batchBaseXp) })
            .eq('id', lastOkResult.log_id);
        }
      }
    } else {
      const stats = await getOrInitUserStats(supabase, logDate);
      totalXp = stats.total_xp;
      level = calculateLevelInfo(totalXp).level;
      previousLevel = level;
      shieldRemaining = stats.shield_remaining;
    }
  } catch {
    // 即使 XP 统计异常也不掩盖已落库的历史课程结果
    xpEarned = importedCount * itemXp;
  }

  return NextResponse.json<HistoricalImportResponse>({
    ok: true,
    imported_count: importedCount,
    failed_count: failedCount,
    importedCount,
    failedCount,
    xp_earned: xpEarned,
    total_xp: totalXp,
    level,
    previous_level: previousLevel,
    level_up: levelUp,
    roadmap_synced_count: roadmapSyncedCount,
    grand_slam_triggered: grandSlamTriggered,
    shield_consumed: shieldConsumed,
    shield_remaining: shieldRemaining,
    channel_summary: channelSummary,
    results,
  });
}
