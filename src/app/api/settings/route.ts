import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  DEFAULT_DAILY_TARGETS,
  type ApiErrorResponse,
  type AppSettings,
  type GetSettingsResponse,
  type PatchSettingsResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  DEFAULT_ENGLISH_SITE_URL,
  getAppSettings,
  getSupabaseClient,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const targetMinutesSchema = z.number().int().min(1, '目标时长至少 1 分钟').max(600, '目标时长不能超过 600 分钟');

const patchSettingsSchema = z
  .object({
    english_site_url: z.string().trim().min(1, '英语学习网站 URL 不能为空').optional(),
    daily_targets: z
      .object({
        english: targetMinutesSchema.optional(),
        coding: targetMinutesSchema.optional(),
        reading: targetMinutesSchema.optional(),
        fitness: targetMinutesSchema.optional(),
      })
      .optional(),
  })
  .refine(
    (data) => data.english_site_url !== undefined || data.daily_targets !== undefined,
    { message: '请至少提供 english_site_url 或 daily_targets 中一项配置' },
  );

function normalizeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * GET /api/settings — 读取应用配置（english_site_url、daily_targets）
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    const fallback: GetSettingsResponse & { configured: boolean; warning: string } = {
      ok: true,
      settings: {
        english_site_url: DEFAULT_ENGLISH_SITE_URL,
        daily_targets: { ...DEFAULT_DAILY_TARGETS },
      },
      configured: false,
      warning: 'Supabase 环境变量未配置，当前返回默认配置值。',
    };
    return NextResponse.json(fallback);
  }

  try {
    const settings = await getAppSettings(supabase);
    return NextResponse.json<GetSettingsResponse>({
      ok: true,
      settings,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取系统配置失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/settings — 更新 english_site_url 与/或 daily_targets
 */
export async function PATCH(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('保存系统配置');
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
      const validUrl = normalizeHttpUrl(parsed.data.english_site_url);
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
    };

    return NextResponse.json<PatchSettingsResponse>({
      ok: true,
      settings: updated,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新系统配置失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
