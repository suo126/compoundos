import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { getClientIp, requireAuth } from '@/lib/auth';
import { AI_MAX_REQUEST_BYTES, checkAiRateLimit } from '@/lib/ai-safety';
import { callAiGatewayJson, getAiGatewayConfig } from '@/lib/ai-gateway';
import {
  assistRequestSchema,
  buildAssistPrompt,
  codingBreakdownOutputSchema,
  codingDebugOutputSchema,
  readingPromptsOutputSchema,
  vaultPolishOutputSchema,
} from '@/lib/ai-assist';

export const dynamic = 'force-dynamic';

const OUTPUT_SCHEMA_BY_TASK = {
  reading_prompts: readingPromptsOutputSchema,
  vault_polish: vaultPolishOutputSchema,
  coding_breakdown: codingBreakdownOutputSchema,
  coding_debug: codingDebugOutputSchema,
} as const;

/**
 * POST /api/ai/assist — 统一结构化 AI 辅助接口（阅读追问 / 复利库润色 / 编程拆解 / 报错速诊）
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > AI_MAX_REQUEST_BYTES) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体过大（上限 128 KB）', code: 'PAYLOAD_TOO_LARGE' },
      { status: 413 },
    );
  }

  const rl = checkAiRateLimit(getClientIp(request));
  if (!rl.allowed) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: 'AI 辅助请求过于频繁，请稍后再试',
        code: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rl.retryAfterSeconds) },
      },
    );
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '读取请求体失败', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  if (Buffer.byteLength(rawText, 'utf8') > AI_MAX_REQUEST_BYTES) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体过大（上限 128 KB）', code: 'PAYLOAD_TOO_LARGE' },
      { status: 413 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  const parsed = assistRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请求参数格式有误，请检查输入内容',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const config = getAiGatewayConfig();
  if (!config.configured) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '服务端尚未配置 AI 服务密钥，当前仍可手动记录',
        code: 'AI_NOT_CONFIGURED',
      },
      { status: 503 },
    );
  }

  const data = parsed.data;
  const built = buildAssistPrompt(data.task, data as unknown as Record<string, unknown>);
  const outputSchema: z.ZodType<unknown> = OUTPUT_SCHEMA_BY_TASK[data.task];

  const gwRes = await callAiGatewayJson(
    {
      messages: [
        { role: 'system', content: built.system },
        { role: 'user', content: built.user },
      ],
      mode: built.mode,
      temperature: 0.4,
      maxTokens: 1200,
    },
    outputSchema,
  );

  if (!gwRes.ok) {
    const status =
      gwRes.code === 'AI_NOT_CONFIGURED' || gwRes.code === 'AI_RATE_LIMITED'
        ? 503
        : gwRes.code === 'AI_TIMEOUT'
          ? 504
          : 502;
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: gwRes.error,
        code: gwRes.code,
      },
      { status },
    );
  }

  return NextResponse.json({
    ok: true,
    task: data.task,
    result: gwRes.data,
    model_used: gwRes.model_used,
    fallback_from: gwRes.fallback_from,
  });
}
