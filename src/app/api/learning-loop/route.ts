import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  BookTocChapter,
  CodingCompanionState,
  LearningLoopPayload,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const BOOK_TOC_SETTING_KEY = 'v8_book_toc_json';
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
const MAX_MILESTONE_SOURCE_URLS = 200;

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

const chapterSchema = z.object({
  chapter: z.string().trim().min(1).max(60),
  startPage: z.number().int().min(1).max(5000).nullable(),
  endPage: z.number().int().min(1).max(5000).nullable(),
  title: z.string().trim().min(1).max(160),
  keywords: z.array(z.string().trim().min(1).max(40)).max(10),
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
});

const patchSchema = z
  .object({
    book_toc: z
      .record(z.string().trim().min(1).max(120), z.array(chapterSchema).max(200))
      .refine((r) => Object.keys(r).length <= MAX_BOOK_TOC_ENTRIES, {
        message: `书籍目录地图数量不能超过 ${MAX_BOOK_TOC_ENTRIES} 本`,
      })
      .optional(),
    coding_companion: codingCompanionSchema.optional(),
  })
  .refine(
    (data) => data.book_toc !== undefined || data.coding_companion !== undefined,
    { message: '请至少提供 book_toc 或 coding_companion 之一' },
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
      const trimmedKey = bookKey.trim().slice(0, 120);
      if (!isSafeRecordKey(trimmedKey) || !Array.isArray(list)) continue;
      const validList = list
        .map((item) => chapterSchema.safeParse(item))
        .filter((r) => r.success)
        .map((r) => r.data);
      if (validList.length > 0) {
        out[trimmedKey] = validList.slice(0, 200);
        count += 1;
      }
    }
    return out;
  } catch {
    return {};
  }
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
    return {
      activeMode: parsed.data.activeMode,
      activeTopic: parsed.data.activeTopic,
      activeSourceUrl: sanitizeHttpUrl(parsed.data.activeSourceUrl),
      notes: parsed.data.notes.slice(-200),
      milestoneSourceUrls: cleanMilestoneUrls,
    };
  } catch {
    return { ...DEFAULT_CODING_COMPANION, notes: [], milestoneSourceUrls: {} };
  }
}

/**
 * GET /api/learning-loop — 读取 V8 书籍目录地图与编程伴学状态（零 DB 迁移，复用 app_settings）
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<LearningLoopPayload>({
      ok: true,
      book_toc: {},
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
      .in('key', [BOOK_TOC_SETTING_KEY, CODING_COMPANION_SETTING_KEY]);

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
      coding_companion: safeParseCodingCompanion(
        rowMap.get(CODING_COMPANION_SETTING_KEY),
      ),
      configured: true,
    });
  } catch (err) {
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
  const authError = requireAuth(request);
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
      .in('key', [BOOK_TOC_SETTING_KEY, CODING_COMPANION_SETTING_KEY]);

    const rowMap = new Map<string, string>();
    for (const row of existingRows ?? []) {
      if (row && typeof row.key === 'string' && typeof row.value === 'string') {
        rowMap.set(row.key, row.value);
      }
    }

    const upserts: Array<{ key: string; value: string }> = [];
    let nextBookToc = safeParseBookToc(rowMap.get(BOOK_TOC_SETTING_KEY));
    let nextCompanion = safeParseCodingCompanion(
      rowMap.get(CODING_COMPANION_SETTING_KEY),
    );

    if (parsed.data.book_toc !== undefined) {
      const cleanMap: Record<string, BookTocChapter[]> = {};
      let count = 0;
      for (const [bookKey, chapters] of Object.entries(parsed.data.book_toc)) {
        if (count >= MAX_BOOK_TOC_ENTRIES) break;
        const trimmedKey = bookKey.trim().slice(0, 120);
        if (!isSafeRecordKey(trimmedKey)) continue;
        cleanMap[trimmedKey] = chapters.slice(0, 200);
        count += 1;
      }
      nextBookToc = cleanMap;
      upserts.push({
        key: BOOK_TOC_SETTING_KEY,
        value: JSON.stringify(nextBookToc),
      });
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

      nextCompanion = {
        activeMode: incoming.activeMode,
        activeTopic: incoming.activeTopic,
        activeSourceUrl: safeActiveUrl,
        notes: incoming.notes.slice(-200),
        milestoneSourceUrls: cleanUrls,
      };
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
      coding_companion: nextCompanion,
      configured: true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '保存学习闭环状态失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
