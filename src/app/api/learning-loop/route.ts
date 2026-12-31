import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  BookTocChapter,
  BookTocMetaMap,
  CodingCompanionState,
  LearningLoopPayload,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { normalizeBookTocKey } from '@/lib/book-toc';
import { mergeBookTocState, mergeCodingCompanionState } from '@/lib/learning-loop-sync';
import { logApiError } from '@/lib/v2/api-log';
import {
  getSupabaseClient,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const BOOK_TOC_SETTING_KEY = 'v8_book_toc_json';
const BOOK_TOC_META_SETTING_KEY = 'v8_book_toc_meta_json';
const CODING_COMPANION_SETTING_KEY = 'v8_coding_companion_json';

const DEFAULT_CODING_COMPANION: CodingCompanionState = {
  activeMode: 'project',
  activeTopic: '',
  activeSourceUrl: '',
  notes: [],
  milestoneSourceUrls: {},
};

const FORBIDDEN_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_BOOK_TOC_ENTRIES = 100;
const MAX_BOOK_TOC_META_ENTRIES = 200;
const MAX_MILESTONE_SOURCE_URLS = 200;
const MAX_TOMBSTONE_ENTRIES = 400;

function isSafeRecordKey(key: string): boolean {
  return Boolean(key) && !FORBIDDEN_RECORD_KEYS.has(key);
}

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return '';
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password &&
      Boolean(parsed.hostname)
    ) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

const chapterSchema = z
  .object({
    chapter: z.string().trim().min(1).max(60),
    startPage: z.number().int().min(1).max(5000).nullable(),
    endPage: z.number().int().min(1).max(5000).nullable(),
    title: z.string().trim().min(1).max(160),
    keywords: z.array(z.string().trim().min(1).max(40)).max(10),
  })
  .refine(
    (ch) =>
      ch.startPage === null ||
      ch.endPage === null ||
      ch.endPage >= ch.startPage,
    {
      message: '结束页码（endPage）不能小于起始页码（startPage）',
      path: ['endPage'],
    },
  );

const bookTocMetaEntrySchema = z.object({
  updatedAt: z.string().trim().min(1).max(60),
  deleted: z.boolean().optional(),
});

const tombstoneRecordSchema = z
  .record(z.string().trim().min(1).max(120), z.string().trim().min(1).max(60))
  .refine((r) => Object.keys(r).length <= MAX_TOMBSTONE_ENTRIES, {
    message: `删除标记数量不能超过 ${MAX_TOMBSTONE_ENTRIES} 条`,
  });

const microNoteSchema = z.object({
  id: z.string().trim().min(1).max(80),
  tag: z.enum(['blocker', 'error', 'api', 'insight']),
  content: z.string().trim().min(1).max(400),
  topic: z.string().trim().max(160),
  mode: z.enum(['book', 'video', 'project', 'debug']),
  createdAt: z.string().trim().min(1).max(60),
});

const codingCompanionSchema = z.object({
  activeMode: z.enum(['book', 'video', 'project', 'debug']),
  activeTopic: z.string().trim().max(160),
  activeSourceUrl: z.string().trim().max(500),
  notes: z.array(microNoteSchema).max(200),
  milestoneSourceUrls: z
    .record(z.string().trim().min(1).max(100), z.string().max(500))
    .refine((r) => Object.keys(r).length <= MAX_MILESTONE_SOURCE_URLS, {
      message: `里程碑来源链接数量不能超过 ${MAX_MILESTONE_SOURCE_URLS} 条`,
    }),
  updatedAt: z.string().trim().min(1).max(60).optional(),
  deletedNoteIds: tombstoneRecordSchema.optional(),
  deletedMilestoneUrls: tombstoneRecordSchema.optional(),
  milestoneSourceUrlUpdatedAt: tombstoneRecordSchema.optional(),
});

const patchSchema = z
  .object({
    book_toc: z
      .record(z.string().trim().min(1).max(120), z.array(chapterSchema).max(200))
      .refine((r) => Object.keys(r).length <= MAX_BOOK_TOC_ENTRIES, {
        message: `书籍目录地图数量不能超过 ${MAX_BOOK_TOC_ENTRIES} 本`,
      })
      .optional(),
    book_toc_meta: z
      .record(z.string().trim().min(1).max(120), bookTocMetaEntrySchema)
      .refine((r) => Object.keys(r).length <= MAX_BOOK_TOC_META_ENTRIES, {
        message: `书籍目录元数据数量不能超过 ${MAX_BOOK_TOC_META_ENTRIES} 条`,
      })
      .optional(),
    coding_companion: codingCompanionSchema.optional(),
  })
  .refine(
    (data) =>
      data.book_toc !== undefined ||
      data.book_toc_meta !== undefined ||
      data.coding_companion !== undefined,
    { message: '请至少提供 book_toc、book_toc_meta 或 coding_companion 之一' },
  );

function safeParseBookToc(raw?: string | null): Record<string, BookTocChapter[]> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, BookTocChapter[]> = {};
    let count = 0;
    for (const [bookKey, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_BOOK_TOC_ENTRIES) break;
      const normalizedKey = normalizeBookTocKey(bookKey);
      if (!isSafeRecordKey(normalizedKey) || !Array.isArray(list)) continue;
      const validList = list
        .map((item) => chapterSchema.safeParse(item))
        .filter((r) => r.success)
        .map((r) => r.data);
      if (validList.length > 0) {
        if (!(normalizedKey in out)) count += 1;
        out[normalizedKey] = validList.slice(0, 200);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function safeParseBookTocMeta(raw?: string | null): BookTocMetaMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: BookTocMetaMap = {};
    let count = 0;
    for (const [bookKey, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_BOOK_TOC_META_ENTRIES) break;
      const normalizedKey = normalizeBookTocKey(bookKey);
      if (!isSafeRecordKey(normalizedKey)) continue;
      const validated = bookTocMetaEntrySchema.safeParse(entry);
      if (!validated.success) continue;
      if (!Number.isFinite(Date.parse(validated.data.updatedAt))) continue;
      if (!(normalizedKey in out)) count += 1;
      out[normalizedKey] = validated.data;
    }
    return out;
  } catch {
    return {};
  }
}

function sanitizeTombstones(
  raw?: Record<string, string>,
): Record<string, string> | undefined {
  if (!raw) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [id, ts] of Object.entries(raw)) {
    if (count >= MAX_TOMBSTONE_ENTRIES) break;
    const trimmedId = id.trim().slice(0, 120);
    if (!isSafeRecordKey(trimmedId)) continue;
    if (!Number.isFinite(Date.parse(ts))) continue;
    out[trimmedId] = ts.trim().slice(0, 60);
    count += 1;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function safeParseCodingCompanion(raw?: string | null): CodingCompanionState {
  if (!raw) return { ...DEFAULT_CODING_COMPANION, notes: [], milestoneSourceUrls: {} };
  try {
    const parsed = codingCompanionSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return { ...DEFAULT_CODING_COMPANION, notes: [], milestoneSourceUrls: {} };
    }
    const cleanMilestoneUrls: Record<string, string> = {};
    let urlCount = 0;
    for (const [id, url] of Object.entries(parsed.data.milestoneSourceUrls)) {
      if (urlCount >= MAX_MILESTONE_SOURCE_URLS) break;
      const trimmedId = id.trim().slice(0, 100);
      if (!isSafeRecordKey(trimmedId)) continue;
      const cleaned = sanitizeHttpUrl(url);
      if (cleaned) {
        cleanMilestoneUrls[trimmedId] = cleaned;
        urlCount += 1;
      }
    }
    const deletedNoteIds = sanitizeTombstones(parsed.data.deletedNoteIds);
    const deletedMilestoneUrls = sanitizeTombstones(
      parsed.data.deletedMilestoneUrls,
    );
    const milestoneSourceUrlUpdatedAt = sanitizeTombstones(
      parsed.data.milestoneSourceUrlUpdatedAt,
    );
    const updatedAt =
      parsed.data.updatedAt && Number.isFinite(Date.parse(parsed.data.updatedAt))
        ? parsed.data.updatedAt
        : undefined;
    return {
      activeMode: parsed.data.activeMode,
      activeTopic: parsed.data.activeTopic,
      activeSourceUrl: sanitizeHttpUrl(parsed.data.activeSourceUrl),
      notes: parsed.data.notes.slice(-200),
      milestoneSourceUrls: cleanMilestoneUrls,
      ...(updatedAt ? { updatedAt } : {}),
      ...(deletedNoteIds ? { deletedNoteIds } : {}),
      ...(deletedMilestoneUrls ? { deletedMilestoneUrls } : {}),
      ...(milestoneSourceUrlUpdatedAt ? { milestoneSourceUrlUpdatedAt } : {}),
    };
  } catch {
    return { ...DEFAULT_CODING_COMPANION, notes: [], milestoneSourceUrls: {} };
  }
}

/**
 * GET /api/learning-loop — 读取 V8 书籍目录地图与编程伴学状态（零 DB 迁移，复用 app_settings）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<LearningLoopPayload>({
      ok: true,
      book_toc: {},
      book_toc_meta: {},
      coding_companion: {
        ...DEFAULT_CODING_COMPANION,
        notes: [],
        milestoneSourceUrls: {},
      },
      configured: false,
      warning: 'Supabase 环境变量未配置，V8 目录地图与编程伴学数据仅保存在当前浏览器本地。',
    });
  }

  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value')
      .in('key', [
        BOOK_TOC_SETTING_KEY,
        BOOK_TOC_META_SETTING_KEY,
        CODING_COMPANION_SETTING_KEY,
      ]);

    if (error) {
      throw new Error(`读取 learning-loop 设置失败: ${error.message}`);
    }

    const rowMap = new Map<string, string>();
    for (const row of data ?? []) {
      if (row && typeof row.key === 'string' && typeof row.value === 'string') {
        rowMap.set(row.key, row.value);
      }
    }

    return NextResponse.json<LearningLoopPayload>({
      ok: true,
      book_toc: safeParseBookToc(rowMap.get(BOOK_TOC_SETTING_KEY)),
      book_toc_meta: safeParseBookTocMeta(rowMap.get(BOOK_TOC_META_SETTING_KEY)),
      coding_companion: safeParseCodingCompanion(
        rowMap.get(CODING_COMPANION_SETTING_KEY),
      ),
      configured: true,
    });
  } catch (err) {
    logApiError({
      route: 'GET /api/learning-loop',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '读取学习闭环状态失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/learning-loop — 持久化 V8 书籍目录地图与编程伴学状态
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('同步 V8 学习闭环状态');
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

  const parsed = patchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '学习闭环参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const { data: existingRows } = await supabase
      .from('app_settings')
      .select('key, value')
      .in('key', [
        BOOK_TOC_SETTING_KEY,
        BOOK_TOC_META_SETTING_KEY,
        CODING_COMPANION_SETTING_KEY,
      ]);

    const rowMap = new Map<string, string>();
    for (const row of existingRows ?? []) {
      if (row && typeof row.key === 'string' && typeof row.value === 'string') {
        rowMap.set(row.key, row.value);
      }
    }

    const upserts: Array<{ key: string; value: string }> = [];
    let nextBookToc = safeParseBookToc(rowMap.get(BOOK_TOC_SETTING_KEY));
    let nextBookTocMeta = safeParseBookTocMeta(
      rowMap.get(BOOK_TOC_META_SETTING_KEY),
    );
    let nextCompanion = safeParseCodingCompanion(
      rowMap.get(CODING_COMPANION_SETTING_KEY),
    );

    if (parsed.data.book_toc !== undefined || parsed.data.book_toc_meta !== undefined) {
      const incomingToc: Record<string, BookTocChapter[]> = {};
      if (parsed.data.book_toc !== undefined) {
        let count = 0;
        for (const [bookKey, chapters] of Object.entries(parsed.data.book_toc)) {
          if (count >= MAX_BOOK_TOC_ENTRIES) break;
          const normalizedKey = normalizeBookTocKey(bookKey);
          if (!isSafeRecordKey(normalizedKey)) continue;
          if (!(normalizedKey in incomingToc)) count += 1;
          incomingToc[normalizedKey] = chapters.slice(0, 200);
        }
      }

      const incomingMeta: BookTocMetaMap = {};
      if (parsed.data.book_toc_meta !== undefined) {
        let count = 0;
        for (const [bookKey, entry] of Object.entries(parsed.data.book_toc_meta)) {
          if (count >= MAX_BOOK_TOC_META_ENTRIES) break;
          const normalizedKey = normalizeBookTocKey(bookKey);
          if (!isSafeRecordKey(normalizedKey)) continue;
          if (!Number.isFinite(Date.parse(entry.updatedAt))) continue;
          if (!(normalizedKey in incomingMeta)) count += 1;
          incomingMeta[normalizedKey] = {
            updatedAt: entry.updatedAt.trim().slice(0, 60),
            ...(entry.deleted === true ? { deleted: true } : {}),
          };
        }
      }

      // 服务端执行时间戳 + 墓碑合并，防止双设备同时编辑互相盲覆盖
      const mergedToc = mergeBookTocState(
        {
          toc: parsed.data.book_toc !== undefined ? incomingToc : nextBookToc,
          meta: parsed.data.book_toc_meta !== undefined ? incomingMeta : nextBookTocMeta,
        },
        { toc: nextBookToc, meta: nextBookTocMeta },
      );

      nextBookToc = mergedToc.toc;
      nextBookTocMeta = mergedToc.meta;
      upserts.push(
        { key: BOOK_TOC_SETTING_KEY, value: JSON.stringify(nextBookToc) },
        { key: BOOK_TOC_META_SETTING_KEY, value: JSON.stringify(nextBookTocMeta) },
      );
    }

    if (parsed.data.coding_companion !== undefined) {
      const incoming = parsed.data.coding_companion;
      const cleanUrls: Record<string, string> = {};
      let urlCount = 0;
      for (const [id, rawUrl] of Object.entries(incoming.milestoneSourceUrls)) {
        if (urlCount >= MAX_MILESTONE_SOURCE_URLS) break;
        const trimmedId = id.trim().slice(0, 100);
        if (!isSafeRecordKey(trimmedId)) continue;
        if (!rawUrl.trim()) continue;
        const safeUrl = sanitizeHttpUrl(rawUrl);
        if (!safeUrl) {
          return NextResponse.json<ApiErrorResponse>(
            {
              ok: false,
              error: '学习来源链接必须是合法的 http:// 或 https:// 网址',
              code: 'VALIDATION_ERROR',
            },
            { status: 400 },
          );
        }
        cleanUrls[trimmedId] = safeUrl;
        urlCount += 1;
      }

      const rawActiveUrl = incoming.activeSourceUrl.trim();
      const safeActiveUrl = rawActiveUrl ? sanitizeHttpUrl(rawActiveUrl) : '';
      if (rawActiveUrl && !safeActiveUrl) {
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error: '当前学习来源链接必须是合法的 http:// 或 https:// 网址',
            code: 'VALIDATION_ERROR',
          },
          { status: 400 },
        );
      }

      const deletedNoteIds = sanitizeTombstones(incoming.deletedNoteIds);
      const deletedMilestoneUrls = sanitizeTombstones(
        incoming.deletedMilestoneUrls,
      );
      const milestoneSourceUrlUpdatedAt = sanitizeTombstones(
        incoming.milestoneSourceUrlUpdatedAt,
      );
      const updatedAt =
        incoming.updatedAt && Number.isFinite(Date.parse(incoming.updatedAt))
          ? incoming.updatedAt
          : undefined;

      const incomingCompanion: CodingCompanionState = {
        activeMode: incoming.activeMode,
        activeTopic: incoming.activeTopic,
        activeSourceUrl: safeActiveUrl,
        notes: incoming.notes.slice(-200),
        milestoneSourceUrls: cleanUrls,
        ...(updatedAt ? { updatedAt } : {}),
        ...(deletedNoteIds ? { deletedNoteIds } : {}),
        ...(deletedMilestoneUrls ? { deletedMilestoneUrls } : {}),
        ...(milestoneSourceUrlUpdatedAt ? { milestoneSourceUrlUpdatedAt } : {}),
      };

      // 服务端与库内状态合并，杜绝多设备同时添加笔记/改链接互相抹掉
      const mergedComp = mergeCodingCompanionState(incomingCompanion, nextCompanion);
      nextCompanion = mergedComp.state;
      upserts.push({
        key: CODING_COMPANION_SETTING_KEY,
        value: JSON.stringify(nextCompanion),
      });
    }

    if (upserts.length > 0) {
      const { error } = await supabase
        .from('app_settings')
        .upsert(upserts, { onConflict: 'key' });
      if (error) {
        throw new Error(`保存 learning-loop 设置失败: ${error.message}`);
      }
    }

    return NextResponse.json<LearningLoopPayload>({
      ok: true,
      book_toc: nextBookToc,
      book_toc_meta: nextBookTocMeta,
      coding_companion: nextCompanion,
      configured: true,
    });
  } catch (err) {
    logApiError({
      route: 'PATCH /api/learning-loop',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '保存学习闭环状态失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
