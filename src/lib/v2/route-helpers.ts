import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { AI_MAX_REQUEST_BYTES } from '@/lib/ai-safety';

/**
 * 读取并校验 JSON 请求体（带体积上限）。成功返回 data，失败返回可直接 return 的响应。
 */
export async function readJsonBody<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse<ApiErrorResponse> }> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '读取请求体失败', code: 'VALIDATION_ERROR' },
        { status: 400 },
      ),
    };
  }
  if (Buffer.byteLength(rawText, 'utf8') > AI_MAX_REQUEST_BYTES) {
    return {
      ok: false,
      response: NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '请求体过大（上限 128 KB）', code: 'PAYLOAD_TOO_LARGE' },
        { status: 413 },
      ),
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      response: NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '请求体必须是有效的 JSON', code: 'VALIDATION_ERROR' },
        { status: 400 },
      ),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message;
    return {
      ok: false,
      response: NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: first ? `参数有误：${first}` : '参数有误',
          code: 'VALIDATION_ERROR',
          details: z.flattenError(parsed.error),
        },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function gatewayErrorStatus(code: string): number {
  if (code === 'AI_NOT_CONFIGURED' || code === 'AI_RATE_LIMITED') return 503;
  if (code === 'AI_TIMEOUT') return 504;
  return 502;
}
