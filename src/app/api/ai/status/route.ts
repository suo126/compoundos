import { NextResponse, type NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAiGatewayConfig, getAiUsageSummary } from '@/lib/ai-gateway';

export const dynamic = 'force-dynamic';

/**
 * GET /api/ai/status — 返回服务端 AI 网关状态、模型路由与当日用量（绝不暴露 apiKey/baseUrl 凭证）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const config = getAiGatewayConfig();
  const usage = config.configured ? await getAiUsageSummary() : null;

  return NextResponse.json(
    {
      ok: true,
      configured: config.configured,
      provider_label: config.providerLabel,
      model_fast: config.modelFast,
      model_reasoning: config.modelReasoning,
      fallback_models: config.fallbackModels,
      usage,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
