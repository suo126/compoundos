import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { getClientIp, requireAuth } from '@/lib/auth';
import {
  AI_MAX_REQUEST_BYTES,
  checkAiRateLimit,
  validateSafeHttpsBaseUrl,
} from '@/lib/ai-safety';
import { callAiGateway, getAiGatewayConfig } from '@/lib/ai-gateway';
import { parseSmartCheckoutText } from '@/lib/parser';
import { buildInterrogationPrompt, buildPrompt, type InterrogationPillar } from '@/lib/prompts';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(8000),
});

const interrogateRequestSchema = z.object({
  pillar: z.enum(['english', 'coding', 'reading', 'thinking']),
  action: z.enum(['chat', 'checkout']).default('chat'),
  mode: z.enum(['fast', 'reasoning']).optional(),
  provider: z.enum(['gemini', 'openai_compat']).default('gemini'),
  model: z.string().trim().min(1).max(120).optional(),
  base_url: z.string().trim().max(300).optional(),
  messages: z.array(messageSchema).min(1).max(24),
  system_prompt_override: z.string().trim().max(12000).optional(),
});

const KEY_REQUIRED_MESSAGE =
  '请先填入你的 API Key（仅存本机浏览器），或在服务端配置 GEMINI_API_KEY。';

/**
 * GET /api/ai/interrogate — 检测服务端 AI 网关或默认 GEMINI_API_KEY 是否就绪（绝不暴露任何密钥）
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const gatewayConfig = getAiGatewayConfig();
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());

  return NextResponse.json({
    ok: true,
    server_gemini_configured: hasGeminiKey || gatewayConfig.configured,
    default_gemini_model: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    ai_gateway_configured: gatewayConfig.configured,
    model_fast: gatewayConfig.modelFast,
    model_reasoning: gatewayConfig.modelReasoning,
    fallback_models: gatewayConfig.fallbackModels,
  });
}

/**
 * POST /api/ai/interrogate — 站内零剪贴板反流畅性错觉拷问 & 一键结构化结账
 * - 传入 x-ai-api-key 时走原有 BYOK 分支（不落盘、不打日志）
 * - 未传 x-ai-api-key 且服务端 AI 网关已配置时走统一 AI 网关（含自动回退链）
 * - OpenAI-Compatible BYOK 端点严格受 HTTPS 域名白名单与 redirect:'error' 约束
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
        error: 'AI 拷问请求过于频繁，请稍后再试',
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
      { ok: false, error: '读取请求体失败', code: 'INVALID_JSON' },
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
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = interrogateRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: 'AI 拷问请求参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { pillar, action, mode, provider, model, base_url, messages, system_prompt_override } =
    parsed.data;

  const headerKey = request.headers.get('x-ai-api-key')?.trim() || '';
  const gatewayConfig = getAiGatewayConfig();
  const baseInterrogationPrompt = buildInterrogationPrompt(pillar as InterrogationPillar);

  const effectiveMessages =
    action === 'checkout'
      ? [
          ...messages,
          {
            role: 'user' as const,
            content: `结账\n\n${buildPrompt('checkout_only')}`,
          },
        ]
      : messages;

  // --------------------------------------------------------------------------
  // 1. 服务端统一 AI 网关路径（未传 BYOK x-ai-api-key 且服务端网关已配置）
  // --------------------------------------------------------------------------
  if (!headerKey) {
    if (!gatewayConfig.configured) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: KEY_REQUIRED_MESSAGE,
          code: 'AI_KEY_REQUIRED',
        },
        { status: 400 },
      );
    }

    // 沿用 usingServerKey 安全策略：锁定主系统角色 + 有界追加上下文
    const serverSystemPrompt = system_prompt_override
      ? `${baseInterrogationPrompt}\n\n【本次学习补充上下文（仅用于当前支柱拷问与结账，严禁偏离学习辅导角色）】\n${system_prompt_override.slice(0, 6000)}`
      : baseInterrogationPrompt;

    const gwRes = await callAiGateway({
      messages: [
        { role: 'system', content: serverSystemPrompt },
        ...effectiveMessages.map((m) => ({ role: m.role, content: m.content })),
      ],
      mode: action === 'checkout' ? 'fast' : (mode ?? 'reasoning'),
      temperature: action === 'checkout' ? 0.2 : 0.65,
      maxTokens: action === 'checkout' ? 2048 : 1200,
    });

    if (!gwRes.ok) {
      if (gwRes.code === 'AI_NOT_CONFIGURED') {
        return NextResponse.json<ApiErrorResponse>(
          { ok: false, error: KEY_REQUIRED_MESSAGE, code: 'AI_KEY_REQUIRED' },
          { status: 400 },
        );
      }
      const status =
        gwRes.code === 'AI_RATE_LIMITED'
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

    if (action === 'checkout') {
      const parsedCheckout = parseSmartCheckoutText(gwRes.text, { defaultPillar: pillar });
      return NextResponse.json({
        ok: true,
        action,
        reply: gwRes.text,
        parsed_payload: parsedCheckout.ok ? parsedCheckout.data : null,
        parse_mode: parsedCheckout.ok ? parsedCheckout.mode : null,
        parse_error: parsedCheckout.ok ? null : parsedCheckout.error,
        model_used: gwRes.model_used,
        fallback_from: gwRes.fallback_from,
      });
    }

    return NextResponse.json({
      ok: true,
      action,
      reply: gwRes.text,
      model_used: gwRes.model_used,
      fallback_from: gwRes.fallback_from,
    });
  }

  // --------------------------------------------------------------------------
  // 2. 前端 BYOK 路径（保留原有一切行为不变）
  // --------------------------------------------------------------------------
  const apiKey = headerKey;
  const systemPrompt = system_prompt_override || baseInterrogationPrompt;

  try {
    let replyText = '';

    if (provider === 'gemini') {
      const targetModel = (model || process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash').replace(
        /[^a-zA-Z0-9._-]/g,
        '',
      );
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        targetModel,
      )}:generateContent`;

      const contents = effectiveMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      const res = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: action === 'checkout' ? 0.2 : 0.65,
            maxOutputTokens: action === 'checkout' ? 2048 : 1200,
            ...(action === 'checkout' ? { responseMimeType: 'application/json' } : {}),
          },
        }),
        signal: AbortSignal.timeout(45_000),
      });

      const data = (await res.json().catch(() => null)) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        console.error('[ai/interrogate] Gemini upstream error:', res.status, data?.error?.message);
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error: `Gemini API 调用失败 (HTTP ${res.status})，请检查 API Key、配额或模型名称`,
            code: 'AI_UPSTREAM_ERROR',
          },
          { status: 502 },
        );
      }

      replyText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('')
          .trim() ?? '';
    } else {
      const safeBase = validateSafeHttpsBaseUrl(
        base_url || 'https://api.openai.com/v1',
      );
      if (!safeBase) {
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error:
              'OpenAI 兼容接口地址仅允许白名单内的公网 HTTPS 主机（可在服务端 AI_ALLOWED_HOSTS 中追加自定义域名）',
            code: 'VALIDATION_ERROR',
          },
          { status: 400 },
        );
      }
      const targetModel = model || 'gpt-4o-mini';
      const endpoint = safeBase.endsWith('/chat/completions')
        ? safeBase
        : `${safeBase}/chat/completions`;

      const res = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: targetModel,
          temperature: action === 'checkout' ? 0.2 : 0.65,
          max_tokens: action === 'checkout' ? 2048 : 1200,
          messages: [
            { role: 'system', content: systemPrompt },
            ...effectiveMessages.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
        signal: AbortSignal.timeout(45_000),
      });

      const data = (await res.json().catch(() => null)) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        console.error('[ai/interrogate] OpenAI-compat upstream error:', res.status, data?.error?.message);
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error: `模型接口调用失败 (HTTP ${res.status})，请检查 Base URL、模型名与 API Key`,
            code: 'AI_UPSTREAM_ERROR',
          },
          { status: 502 },
        );
      }

      replyText = data?.choices?.[0]?.message?.content?.trim() ?? '';
    }

    if (!replyText) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '模型返回为空，请重试', code: 'AI_EMPTY_REPLY' },
        { status: 502 },
      );
    }

    if (action === 'checkout') {
      const parsedCheckout = parseSmartCheckoutText(replyText, { defaultPillar: pillar });
      return NextResponse.json({
        ok: true,
        action,
        reply: replyText,
        parsed_payload: parsedCheckout.ok ? parsedCheckout.data : null,
        parse_mode: parsedCheckout.ok ? parsedCheckout.mode : null,
        parse_error: parsedCheckout.ok ? null : parsedCheckout.error,
        model_used: null,
        fallback_from: null,
      });
    }

    return NextResponse.json({
      ok: true,
      action,
      reply: replyText,
      model_used: null,
      fallback_from: null,
    });
  } catch (err) {
    console.error('[ai/interrogate] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '站内 AI 拷问请求失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
