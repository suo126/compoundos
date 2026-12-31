import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse } from '@/types/compound';
import { getClientIp, requireAuth } from '@/lib/auth';
import { checkAiRateLimit } from '@/lib/ai-safety';
import { callAiGatewayJson, getAiGatewayConfig, type AiGatewayMode } from '@/lib/ai-gateway';
import {
  analyzeOutputSchema,
  analyzeRequestSchema,
  buildAnalyzePrompt,
} from '@/lib/v2/output';
import { logApiError } from '@/lib/v2/api-log';
import { gatewayErrorStatus, readJsonBody } from '@/lib/v2/route-helpers';

export const dynamic = 'force-dynamic';

/**
 * POST /api/output/analyze — v2 输出闭环：判断理解 + 一个追问 + 自动生成知识卡片。
 * 复用服务端 AI 网关（DeepSeek 经 AMD Radeon，带 fallback）；用户绝不需要复制粘贴到外部 AI。
 * 带 followup 时是第二轮：结合补答更新判断与卡片。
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

  const body = await readJsonBody(request, analyzeRequestSchema);
  if (!body.ok) return body.response;

  if (!getAiGatewayConfig().configured) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: 'AI 还没配置，可以先存原话', code: 'AI_NOT_CONFIGURED' },
      { status: 503 },
    );
  }

  const requestedMode: AiGatewayMode = body.data.mode === 'reasoning' ? 'reasoning' : 'fast';
  const effectiveMode: AiGatewayMode = body.data.followup ? 'reasoning' : requestedMode;

  const prompt = buildAnalyzePrompt(body.data);
  const res = await callAiGatewayJson(
    {
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user },
      ],
      mode: effectiveMode,
      temperature: 0.3,
      maxTokens: effectiveMode === 'fast' ? 900 : 1200,
      ...(effectiveMode === 'fast' ? { timeoutMs: 6000 } : {}),
    },
    analyzeOutputSchema,
  );

  if (!res.ok) {
    const status = gatewayErrorStatus(res.code);
    if (status >= 500) {
      logApiError({
        route: 'POST /api/output/analyze',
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

  const result = res.data;
  return NextResponse.json({
    ok: true,
    result: {
      ...result,
      followup: body.data.followup ? null : (result.followup?.trim() || null),
    },
    model_used: res.model_used,
    mode: effectiveMode,
  });
}
