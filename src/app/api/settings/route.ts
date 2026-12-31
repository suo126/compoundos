import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  DEFAULT_DAILY_TARGETS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type ApiErrorResponse,
  type AppSettings,
  type GetSettingsResponse,
  type PatchSettingsResponse,
  type SystemDiagnostics,
} from '@/types/compound';
import { getConfiguredPin, requireAuth } from '@/lib/auth';
import { isGoogleDocsConfigured, isGoogleSheetsConfigured } from '@/lib/google';
import { isNotionConfigured } from '@/lib/notion';
import { sanitizeWorkbenchPreferences } from '@/lib/preferences-schema';
import { logApiError } from '@/lib/v2/api-log';
import {
  DEFAULT_ENGLISH_SITE_URL,
  getAppSettings,
  getAppTimeZone,
  getSupabaseClient,
  isSupabaseConfigured,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const targetMinutesSchema = z
  .number()
  .int()
  .min(1, '目标时长至少 1 分钟')
  .max(600, '目标时长不能超过 600 分钟');

const focusMinutesSchema = z
  .number()
  .int()
  .min(5, '默认番茄钟时长至少 5 分钟')
  .max(240, '默认番茄钟时长不能超过 240 分钟');

const aiProviderSchema = z.enum(['gemini', 'chatgpt', 'claude', 'deepseek']);

const preferencesSchema = z
  .object({
    focus_defaults: z
      .object({
        english: focusMinutesSchema.optional(),
        coding: focusMinutesSchema.optional(),
        reading: focusMinutesSchema.optional(),
        fitness: focusMinutesSchema.optional(),
        thinking: focusMinutesSchema.optional(),
      })
      .optional(),
    timer_sound_enabled: z.boolean().optional(),
    timer_vibration_enabled: z.boolean().optional(),
    fitness_default_scheme: z.enum(['bro4', 'ppl']).optional(),
    fitness_default_rest_seconds: z.number().int().min(15).max(600).optional(),
    fitness_auto_rest: z.boolean().optional(),
    fitness_weekly_muscle_target_sets: z.number().int().min(4).max(30).optional(),
    english_quick_words: z.number().int().min(5).max(5000).optional(),
    english_quick_minutes: z.number().int().min(5).max(300).optional(),
    english_draw_count: z.union([z.literal(4), z.literal(6), z.literal(8)]).optional(),
    coding_site_url: z.string().max(500).optional(),
    reading_site_url: z.string().max(500).optional(),
    ai_providers_order: z.array(aiProviderSchema).max(4).optional(),
    ai_providers_enabled: z.array(aiProviderSchema).max(4).optional(),
    english_lab_url: z.string().max(500).optional(),
    english_lab_note: z.string().max(300).optional(),
    atomic_cues: z
      .object({
        english: z.string().max(160).optional(),
        coding: z.string().max(160).optional(),
        reading: z.string().max(160).optional(),
        fitness: z.string().max(160).optional(),
      })
      .optional(),
  })
  .optional();

const patchSettingsSchema = z
  .object({
    english_site_url: z.string().trim().max(500, '英语学习网站 URL 不能超过 500 字符').optional(),
    daily_targets: z
      .object({
        english: targetMinutesSchema.optional(),
        coding: targetMinutesSchema.optional(),
        reading: targetMinutesSchema.optional(),
        fitness: targetMinutesSchema.optional(),
      })
      .optional(),
    preferences: preferencesSchema,
  })
  .refine(
    (data) =>
      data.english_site_url !== undefined ||
      data.daily_targets !== undefined ||
      data.preferences !== undefined,
    { message: '请至少提供 english_site_url、daily_targets 或 preferences 中一项配置' },
  );

function normalizeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return null;
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password ||
      !parsed.hostname
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildSystemDiagnostics(): SystemDiagnostics {
  return {
    supabase_configured: isSupabaseConfigured(),
    notion_configured: isNotionConfigured(),
    google_sheets_configured: isGoogleSheetsConfigured(),
    google_docs_configured: isGoogleDocsConfigured(),
    n8n_configured: Boolean(process.env.N8N_WEBHOOK_URL?.trim()),
    pin_enabled: Boolean(getConfiguredPin()),
    server_timezone: getAppTimeZone(),
    display_timezone: getAppTimeZone(),
  };
}

/**
 * GET /api/settings — 读取应用配置（english_site_url、daily_targets、preferences 及系统连通诊断）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const diagnostics = buildSystemDiagnostics();
  const supabase = getSupabaseClient();
  if (!supabase) {
    const fallback: GetSettingsResponse = {
      ok: true,
      settings: {
        english_site_url: DEFAULT_ENGLISH_SITE_URL,
        daily_targets: { ...DEFAULT_DAILY_TARGETS },
        preferences: {
          ...DEFAULT_WORKBENCH_PREFERENCES,
          focus_defaults: { ...DEFAULT_WORKBENCH_PREFERENCES.focus_defaults },
        },
      },
      diagnostics,
      configured: false,
      warning: 'Supabase 环境变量未配置，设置更改将保存在当前浏览器本地存储。',
    };
    return NextResponse.json(fallback);
  }

  try {
    const settings = await getAppSettings(supabase);
    return NextResponse.json<GetSettingsResponse>({
      ok: true,
      settings,
      diagnostics,
      configured: true,
    });
  } catch (err) {
    logApiError({
      route: 'GET /api/settings',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '读取系统配置失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/settings — 更新 english_site_url、daily_targets 与/或 preferences
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('保存云端系统配置');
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

  const parsed = patchSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '配置参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const current = await getAppSettings(supabase);
    const upserts: Array<{ key: string; value: string }> = [];

    let nextEnglishUrl = current.english_site_url;
    if (parsed.data.english_site_url !== undefined) {
      const trimmedEnglishUrl = parsed.data.english_site_url.trim();
      if (trimmedEnglishUrl === '') {
        // 允许传空字符串清除自定义外链，恢复默认推荐外链
        nextEnglishUrl = DEFAULT_ENGLISH_SITE_URL;
        upserts.push({ key: 'english_site_url', value: '' });
      } else {
        const validUrl = normalizeHttpUrl(trimmedEnglishUrl);
        if (!validUrl) {
          return NextResponse.json<ApiErrorResponse>(
            {
              ok: false,
              error: 'english_site_url 必须是合法的 http:// 或 https:// 网址',
              code: 'VALIDATION_ERROR',
            },
            { status: 400 },
          );
        }
        nextEnglishUrl = validUrl;
        upserts.push({ key: 'english_site_url', value: validUrl });
      }
    }

    let nextTargets = { ...current.daily_targets };
    if (parsed.data.daily_targets !== undefined) {
      nextTargets = {
        english: parsed.data.daily_targets.english ?? current.daily_targets.english,
        coding: parsed.data.daily_targets.coding ?? current.daily_targets.coding,
        reading: parsed.data.daily_targets.reading ?? current.daily_targets.reading,
        fitness: parsed.data.daily_targets.fitness ?? current.daily_targets.fitness,
      };
      upserts.push({
        key: 'daily_targets_json',
        value: JSON.stringify(nextTargets),
      });
    }

    const basePrefs = current.preferences ?? DEFAULT_WORKBENCH_PREFERENCES;
    let nextPreferences = basePrefs;
    if (parsed.data.preferences !== undefined) {
      if (parsed.data.preferences.coding_site_url?.trim()) {
        const validCodingUrl = normalizeHttpUrl(parsed.data.preferences.coding_site_url);
        if (!validCodingUrl) {
          return NextResponse.json<ApiErrorResponse>(
            {
              ok: false,
              error: '编程快捷外链必须是合法的 http:// 或 https:// 网址',
              code: 'VALIDATION_ERROR',
            },
            { status: 400 },
          );
        }
      }
      if (parsed.data.preferences.reading_site_url?.trim()) {
        const validReadingUrl = normalizeHttpUrl(parsed.data.preferences.reading_site_url);
        if (!validReadingUrl) {
          return NextResponse.json<ApiErrorResponse>(
            {
              ok: false,
              error: '阅读快捷外链必须是合法的 http:// 或 https:// 网址',
              code: 'VALIDATION_ERROR',
            },
            { status: 400 },
          );
        }
      }
      if (parsed.data.preferences.english_lab_url?.trim()) {
        const validLabUrl = normalizeHttpUrl(parsed.data.preferences.english_lab_url);
        if (!validLabUrl) {
          return NextResponse.json<ApiErrorResponse>(
            {
              ok: false,
              error: '英语实验精学区链接必须是合法的 http:// 或 https:// 网址',
              code: 'VALIDATION_ERROR',
            },
            { status: 400 },
          );
        }
      }

      nextPreferences = sanitizeWorkbenchPreferences(
        {
          ...basePrefs,
          ...parsed.data.preferences,
          focus_defaults: {
            ...basePrefs.focus_defaults,
            ...(parsed.data.preferences.focus_defaults ?? {}),
          },
          atomic_cues: {
            ...basePrefs.atomic_cues,
            ...(parsed.data.preferences.atomic_cues ?? {}),
          },
        },
        basePrefs,
      );
      upserts.push({
        key: 'workbench_preferences_json',
        value: JSON.stringify(nextPreferences),
      });
    }

    if (upserts.length > 0) {
      const { error } = await supabase
        .from('app_settings')
        .upsert(upserts, { onConflict: 'key' });

      if (error) {
        throw new Error(`保存 app_settings 失败: ${error.message}`);
      }
    }

    const updated: AppSettings = {
      english_site_url: nextEnglishUrl,
      daily_targets: nextTargets,
      preferences: nextPreferences,
    };

    return NextResponse.json<PatchSettingsResponse>({
      ok: true,
      settings: updated,
    });
  } catch (err) {
    logApiError({
      route: 'PATCH /api/settings',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '更新系统配置失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
