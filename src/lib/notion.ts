import { Client, isFullDatabase, isFullPage } from '@notionhq/client';
import {
  ALL_PILLARS,
  type CheckoutPayload,
  type Pillar,
  type ReviewAction,
  type ReviewCard,
  type SyncChannelResult,
} from '@/types/compound';
import { addDaysToDateString, getTodayDateString } from '@/lib/supabase';

// ============================================================================
// 1. 常量与配置检测
// ============================================================================

/** 间隔重复复习阶梯（天）：stage 0 -> 1天, 1 -> 3天, 2 -> 7天, 3 -> 14天, 4+ -> 30天 */
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

const PILLAR_SET = new Set<string>(ALL_PILLARS);

let cachedNotionClient: Client | null = null;
let cachedNotionToken = '';
const dataSourceIdCache = new Map<string, string>();

function getNotionEnv(): { token: string; databaseId: string } | null {
  const token = process.env.NOTION_TOKEN?.trim();
  const databaseId = process.env.NOTION_DATABASE_ID?.trim();
  if (!token || !databaseId) {
    return null;
  }
  return { token, databaseId };
}

export function isNotionConfigured(): boolean {
  return getNotionEnv() !== null;
}

function getNotionClient(): { client: Client; databaseId: string } | null {
  const env = getNotionEnv();
  if (!env) return null;

  if (!cachedNotionClient || cachedNotionToken !== env.token) {
    cachedNotionClient = new Client({
      auth: env.token,
      timeoutMs: 10_000,
      retry: {
        maxRetries: 2,
        initialRetryDelayMs: 500,
        maxRetryDelayMs: 3_000,
      },
    });
    cachedNotionToken = env.token;
    dataSourceIdCache.clear();
  }
  return { client: cachedNotionClient, databaseId: env.databaseId };
}

/**
 * Notion SDK v5 (API 2025-09-03+) 查询数据表需要 data_source_id。
 * 通过 databases.retrieve 自动解析并缓存，若传入本身已是 data_source_id 则自动降级直用。
 */
async function resolveDataSourceId(client: Client, databaseId: string): Promise<string> {
  const cached = dataSourceIdCache.get(databaseId);
  if (cached) return cached;

  try {
    const db = await client.databases.retrieve({ database_id: databaseId });
    if (isFullDatabase(db) && Array.isArray(db.data_sources) && db.data_sources.length > 0) {
      const dsId = db.data_sources[0]?.id;
      if (dsId) {
        dataSourceIdCache.set(databaseId, dsId);
        return dsId;
      }
    }
  } catch {
    // 若用户直接配置了 data_source_id 或数据库不可检索，则回退直用原 ID
  }

  return databaseId;
}

// ============================================================================
// 2. 间隔重复调度算法
// ============================================================================

export function computeNextReviewSchedule(
  action: ReviewAction,
  currentStage: number,
  today: string = getTodayDateString(),
): { newStage: number; nextReviewDate: string } {
  const safeCurrent = Number.isFinite(currentStage) ? Math.max(0, Math.floor(currentStage)) : 0;

  if (action === 'forgot') {
    return {
      newStage: 0,
      nextReviewDate: addDaysToDateString(today, REVIEW_INTERVAL_DAYS[0]),
    };
  }

  if (action === 'hard') {
    const days = safeCurrent === 0 ? 1 : Math.min(3, REVIEW_INTERVAL_DAYS[Math.min(safeCurrent, 1)] ?? 2);
    return {
      newStage: safeCurrent,
      nextReviewDate: addDaysToDateString(today, days),
    };
  }

  const newStage = safeCurrent + 1;
  const ladderIndex = Math.min(newStage, REVIEW_INTERVAL_DAYS.length - 1);
  const days = REVIEW_INTERVAL_DAYS[ladderIndex] ?? 30;

  return {
    newStage,
    nextReviewDate: addDaysToDateString(today, days),
  };
}

// ============================================================================
// 3. Notion 文本块与属性构建辅助
// ============================================================================

type NotionRichTextRequest = {
  type: 'text';
  text: { content: string };
};

function chunkRichText(text: string, maxChunkLen = 1900): NotionRichTextRequest[] {
  const clean = text.trim();
  if (!clean) return [];
  const chunks: NotionRichTextRequest[] = [];
  for (let i = 0; i < clean.length; i += maxChunkLen) {
    chunks.push({
      type: 'text',
      text: { content: clean.slice(i, i + maxChunkLen) },
    });
  }
  return chunks.slice(0, 100);
}

type CreatePageParams = Parameters<Client['pages']['create']>[0];
type NotionBlockRequest = NonNullable<CreatePageParams['children']>[number];

/**
 * 将 full_notes（Markdown 文本）和摘要转换为 Notion 页面正文块（自动限长防 2000 字符报错）。
 */
function buildNotesBlocks(payload: CheckoutPayload, logDate: string): NotionBlockRequest[] {
  const blocks: NotionBlockRequest[] = [];

  blocks.push({
    object: 'block',
    type: 'heading_2',
    heading_2: {
      rich_text: chunkRichText(`战利品摘要（${logDate}）`),
    },
  });

  blocks.push({
    object: 'block',
    type: 'paragraph',
    paragraph: {
      rich_text: chunkRichText(payload.loot_summary),
    },
  });

  blocks.push({
    object: 'block',
    type: 'heading_2',
    heading_2: {
      rich_text: chunkRichText('核心复盘笔记'),
    },
  });

  const lines = payload.full_notes.replace(/\r\n/g, '\n').split('\n');
  let inCodeFence = false;
  let codeLines: string[] = [];

  const flushCodeBlock = () => {
    if (codeLines.length === 0) return;
    blocks.push({
      object: 'block',
      type: 'code',
      code: {
        language: 'plain text',
        rich_text: chunkRichText(codeLines.join('\n')),
      },
    });
    codeLines = [];
  };

  for (const rawLine of lines) {
    if (blocks.length >= 450) break;
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      if (inCodeFence) {
        flushCodeBlock();
        inCodeFence = false;
      } else {
        inCodeFence = true;
        codeLines = [];
      }
      continue;
    }

    if (inCodeFence) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) continue;

    if (trimmed.startsWith('### ')) {
      blocks.push({
        object: 'block',
        type: 'heading_3',
        heading_3: { rich_text: chunkRichText(trimmed.slice(4)) },
      });
    } else if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
      blocks.push({
        object: 'block',
        type: 'heading_2',
        heading_2: { rich_text: chunkRichText(trimmed.replace(/^#+\s+/, '')) },
      });
    } else if (/^[-*•]\s+/.test(trimmed)) {
      blocks.push({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: { rich_text: chunkRichText(trimmed.replace(/^[-*•]\s+/, '')) },
      });
    } else {
      blocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: { rich_text: chunkRichText(trimmed) },
      });
    }
  }
  if (inCodeFence) {
    flushCodeBlock();
  }

  return blocks;
}

// ============================================================================
// 4. 写入 Knowledge_Cards 数据库
// ============================================================================

export interface NotionWriteResult extends SyncChannelResult {
  pageId?: string | null;
}

export async function createNotionKnowledgeCard(
  payload: CheckoutPayload,
  options?: {
    googleDocUrl?: string | null;
    logDate?: string;
  },
): Promise<NotionWriteResult> {
  const ctx = getNotionClient();
  if (!ctx) {
    return {
      status: 'skipped',
      error: 'Notion 环境变量未配置（NOTION_TOKEN / NOTION_DATABASE_ID）',
      ref: null,
      pageId: null,
    };
  }

  const logDate = options?.logDate ?? getTodayDateString();
  const nextReviewDate = addDaysToDateString(logDate, REVIEW_INTERVAL_DAYS[0]);

  const sanitizedTags = payload.tags
    .map((t) => t.replace(/,/g, ' ').trim().slice(0, 100))
    .filter((t) => t.length > 0)
    .slice(0, 15)
    .map((name) => ({ name }));

  try {
    const dataSourceId = await resolveDataSourceId(ctx.client, ctx.databaseId);
    const parent =
      dataSourceId !== ctx.databaseId
        ? { type: 'data_source_id' as const, data_source_id: dataSourceId }
        : { type: 'database_id' as const, database_id: ctx.databaseId };

    const allBlocks = buildNotesBlocks(payload, logDate);
    const response = await ctx.client.pages.create({
      parent,
      properties: {
        Title: {
          title: chunkRichText(payload.title),
        },
        Pillar: {
          select: { name: payload.pillar },
        },
        Takeaways: {
          rich_text: chunkRichText(
            payload.takeaways.map((item, idx) => `${idx + 1}. ${item}`).join('\n'),
          ),
        },
        ActionScenario: {
          rich_text: chunkRichText(payload.action_scenario),
        },
        ReviewQuestion: {
          rich_text: chunkRichText(payload.review_question),
        },
        Tags: {
          multi_select: sanitizedTags,
        },
        ReviewStage: {
          number: 0,
        },
        NextReviewDate: {
          date: { start: nextReviewDate },
        },
        GoogleDocURL: {
          url: options?.googleDocUrl?.trim() || null,
        },
      },
      children: allBlocks.slice(0, 100),
    });

    // 超出 Notion 单次 100 块限制时分批追加，避免长笔记静默截断
    if (allBlocks.length > 100) {
      for (let i = 100; i < allBlocks.length; i += 100) {
        await ctx.client.blocks.children.append({
          block_id: response.id,
          children: allBlocks.slice(i, i + 100),
        });
      }
    }

    const url = isFullPage(response)
      ? response.url
      : `https://www.notion.so/${response.id.replace(/-/g, '')}`;
    return {
      status: 'ok',
      error: null,
      ref: url,
      pageId: response.id,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Notion 写入失败';
    return {
      status: 'error',
      error: message,
      ref: null,
      pageId: null,
    };
  }
}

/**
 * 并发写入完成后，若 Google Docs 与 Notion 均成功，将文档 URL 回填至 Notion 卡片的 GoogleDocURL 字段。
 */
export async function updateNotionCardGoogleDocUrl(
  pageId: string,
  googleDocUrl: string,
): Promise<void> {
  const ctx = getNotionClient();
  if (!ctx || !pageId || !googleDocUrl) return;

  try {
    await ctx.client.pages.update({
      page_id: pageId,
      properties: {
        GoogleDocURL: {
          url: googleDocUrl,
        },
      },
    });
  } catch {
    // 非核心回填，静默忽略异常以免影响主流程
  }
}

// ============================================================================
// 5. 查询到期旧知复习卡片（NextReviewDate <= 今天，升序最多 3 条）
// ============================================================================

type NotionPageProperties = Extract<
  Awaited<ReturnType<Client['pages']['retrieve']>>,
  { properties: Record<string, unknown> }
>['properties'];

function extractPlainTextFromProperty(prop: NotionPageProperties[string] | undefined): string {
  if (!prop) return '';
  if (prop.type === 'title') {
    return prop.title.map((r) => r.plain_text).join('').trim();
  }
  if (prop.type === 'rich_text') {
    return prop.rich_text.map((r) => r.plain_text).join('').trim();
  }
  return '';
}

function extractPillarFromProperty(prop: NotionPageProperties[string] | undefined): Pillar {
  if (prop?.type === 'select' && prop.select?.name) {
    const candidate = prop.select.name.trim().toLowerCase();
    if (PILLAR_SET.has(candidate)) {
      return candidate as Pillar;
    }
  }
  return 'thinking';
}

function extractTagsFromProperty(prop: NotionPageProperties[string] | undefined): string[] {
  if (prop?.type === 'multi_select') {
    return prop.multi_select.map((o) => o.name.trim()).filter(Boolean);
  }
  return [];
}

function extractNumberFromProperty(
  prop: NotionPageProperties[string] | undefined,
  fallback = 0,
): number {
  if (prop?.type === 'number' && typeof prop.number === 'number') {
    return prop.number;
  }
  return fallback;
}

function extractDateFromProperty(prop: NotionPageProperties[string] | undefined): string | null {
  if (prop?.type === 'date' && prop.date?.start) {
    return prop.date.start.slice(0, 10);
  }
  return null;
}

function parseTakeawaysText(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split('\n')
    .map((line) => line.replace(/^[-*•\d.)、\s]+/, '').trim())
    .filter((line) => line.length > 0);
}

export interface DueReviewsQueryResult {
  configured: boolean;
  cards: ReviewCard[];
  warning: string | null;
}

export async function getDueNotionReviewCards(
  today: string = getTodayDateString(),
  limit = 3,
  pillarFilter?: Pillar,
): Promise<DueReviewsQueryResult> {
  const ctx = getNotionClient();
  if (!ctx) {
    return {
      configured: false,
      cards: [],
      warning: 'Notion 环境变量未配置（NOTION_TOKEN / NOTION_DATABASE_ID），旧知盲盒暂未启用。',
    };
  }

  try {
    const dataSourceId = await resolveDataSourceId(ctx.client, ctx.databaseId);
    const targetCount = Math.max(1, Math.min(limit, 50));
    const dateFilter = {
      property: 'NextReviewDate',
      date: {
        on_or_before: today,
      },
    };
    const queryFilter = pillarFilter
      ? {
          and: [
            dateFilter,
            {
              property: 'Pillar',
              select: { equals: pillarFilter },
            },
          ],
        }
      : dateFilter;

    const cards: ReviewCard[] = [];
    let nextCursor: string | undefined;
    let pagesFetched = 0;

    while (cards.length < targetCount && pagesFetched < 3) {
      const response = await ctx.client.dataSources.query({
        data_source_id: dataSourceId,
        filter: queryFilter,
        sorts: [
          {
            property: 'NextReviewDate',
            direction: 'ascending',
          },
        ],
        page_size: Math.min(25, targetCount - cards.length),
        ...(nextCursor ? { start_cursor: nextCursor } : {}),
      });
      pagesFetched += 1;

      for (const item of response.results) {
        if (!isFullPage(item)) continue;
        const props = item.properties;
        const title = extractPlainTextFromProperty(props.Title) || '未命名知识卡片';
        const pillar = extractPillarFromProperty(props.Pillar);
        const takeawaysRaw = extractPlainTextFromProperty(props.Takeaways);
        const takeaways = parseTakeawaysText(takeawaysRaw);
        const actionScenario = extractPlainTextFromProperty(props.ActionScenario);
        const reviewQuestion =
          extractPlainTextFromProperty(props.ReviewQuestion) ||
          `请不看笔记，回忆「${title}」的核心要点与迁移场景？`;
        const tags = extractTagsFromProperty(props.Tags);
        const reviewStage = extractNumberFromProperty(props.ReviewStage, 0);
        const nextReviewDate = extractDateFromProperty(props.NextReviewDate);

        cards.push({
          id: item.id,
          source: 'notion',
          title,
          pillar,
          review_question: reviewQuestion,
          takeaways: takeaways.length > 0 ? takeaways : [title],
          action_scenario: actionScenario,
          loot_summary: takeaways[0] ?? title,
          tags,
          review_stage: reviewStage,
          next_review_date: nextReviewDate,
          last_reviewed_at: item.last_edited_time ?? null,
          notion_url: item.url ?? null,
          created_at: item.created_time,
        });
        if (cards.length >= targetCount) break;
      }

      if (!response.has_more || !response.next_cursor) break;
      nextCursor = response.next_cursor;
    }

    return {
      configured: true,
      cards,
      warning: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Notion 查询失败';
    return {
      configured: true,
      cards: [],
      warning: `Notion 到期复习卡片查询失败：${message}`,
    };
  }
}

// ============================================================================
// 6. 回写复习状态（间隔阶梯 [1, 3, 7, 14, 30] 天）
// ============================================================================

export async function updateNotionReviewStatus(
  cardId: string,
  action: ReviewAction,
  options?: {
    currentStage?: number;
    today?: string;
  },
): Promise<{
  ok: true;
  newStage: number;
  nextReviewDate: string;
} | {
  ok: false;
  configured: boolean;
  error: string;
}> {
  const ctx = getNotionClient();
  const today = options?.today ?? getTodayDateString();

  if (!ctx) {
    return {
      ok: false,
      configured: false,
      error: 'Notion 环境变量未配置（NOTION_TOKEN / NOTION_DATABASE_ID）',
    };
  }

  try {
    // 始终从 Notion 服务端读取真实 ReviewStage，避免陈旧客户端传入过期阶段覆盖进度
    let currentStage = 0;
    const page = await ctx.client.pages.retrieve({ page_id: cardId });
    if (isFullPage(page)) {
      currentStage = extractNumberFromProperty(page.properties.ReviewStage, 0);
    } else if (options?.currentStage !== undefined) {
      currentStage = options.currentStage;
    }

    const { newStage, nextReviewDate } = computeNextReviewSchedule(
      action,
      currentStage,
      today,
    );

    await ctx.client.pages.update({
      page_id: cardId,
      properties: {
        ReviewStage: {
          number: newStage,
        },
        NextReviewDate: {
          date: {
            start: nextReviewDate,
          },
        },
      },
    });

    return {
      ok: true,
      newStage,
      nextReviewDate,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Notion 回写复习状态失败';
    return {
      ok: false,
      configured: true,
      error: message,
    };
  }
}
