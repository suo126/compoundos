import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse } from '@/types/compound';
import { getClientIp, requireAuth } from '@/lib/auth';
import { checkAiRateLimit } from '@/lib/ai-safety';
import { callAiGatewayJson, getAiGatewayConfig } from '@/lib/ai-gateway';
import { buildRecallPrompt, recallOutputSchema, recallRequestSchema } from '@/lib/v2/output';
import { logApiError } from '@/lib/v2/api-log';
import { gatewayErrorStatus, readJsonBody } from '@/lib/v2/route-helpers';

export const dynamic = 'force-dynamic';

/**
 * POST /api/output/recall — 复习时对用户凭记忆的回答给一句快评 + 建议评分。
 * 评分本身仍由用户决定，并通过 PATCH /api/reviews（FSRS）落库。
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const rl = checkAiRateLimit(getClientIp(request));
  if (!rl.allowed) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: 'AI 请求太频繁，稍等一会儿', code: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } },
    );
  }

  const body = await readJsonBody(request, recallRequestSchema);
  if (!body.ok) return body.response;

  if (!getAiGatewayConfig().configured) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: 'AI 还没配置，自己对照卡片打分吧', code: 'AI_NOT_CONFIGURED' },
      { status: 503 },
    );
  }

  const prompt = buildRecallPrompt(body.data);
  const res = await callAiGatewayJson(
    {
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      mode: 'fast',
      temperature: 0.2,
      maxTokens: 300,
    },
    recallOutputSchema,
  );

  if (!res.ok) {
    const status = gatewayErrorStatus(res.code);
    if (status >= 500) {
      logApiError({
        route: 'POST /api/output/recall',
        status,
        code: res.code,
        error: res.error,
      });
    }
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: res.error, code: res.code },
      { status },
    );
  }

  return NextResponse.json({ ok: true, result: res.data });
}
