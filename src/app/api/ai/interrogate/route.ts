import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { parseSmartCheckoutText } from '@/lib/parser';
import { buildInterrogationPrompt, buildPrompt, type InterrogationPillar } from '@/lib/prompts';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(8000),
});

const interrogateRequestSchema = z.object({
  pillar: z.enum(['english', 'coding', 'reading', 'thinking']),
  action: z.enum(['chat', 'checkout']).default('chat'),
  provider: z.enum(['gemini', 'openai_compat']).default('gemini'),
  model: z.string().trim().min(1).max(120).optional(),
  base_url: z.string().trim().max(300).optional(),
  messages: z.array(messageSchema).min(1).max(24),
  system_prompt_override: z.string().trim().max(12000).optional(),
});

const BLOCKED_PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fc/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
];

function validateSafeHttpsBaseUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * GET /api/ai/interrogate — 检测服务端是否已预配默认 GEMINI_API_KEY（不暴露任何密钥）
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  return NextResponse.json({
    ok: true,
    server_gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    default_gemini_model: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
  });
}

/**
 * POST /api/ai/interrogate — 站内 BYOK 零剪贴板反流畅性错觉拷问 & 一键结构化结账
 * - 密钥可来自服务端 GEMINI_API_KEY 或浏览器本地传入的 x-ai-api-key（不落盘、不打日志）
 * - 支持 Gemini REST API 与 OpenAI-Compatible 接口
 */
export async function POST(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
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

  const { pillar, action, provider, model, base_url, messages, system_prompt_override } =
    parsed.data;

  const headerKey = request.headers.get('x-ai-api-key')?.trim() || '';
  const serverKey = provider === 'gemini' ? process.env.GEMINI_API_KEY?.trim() || '' : '';
  const apiKey = headerKey || serverKey;

  if (!apiKey) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请先填入你的 API Key（仅存本机浏览器），或在服务端配置 GEMINI_API_KEY。',
        code: 'AI_KEY_REQUIRED',
      },
      { status: 400 },
    );
  }

  const systemPrompt =
    system_prompt_override || buildInterrogationPrompt(pillar as InterrogationPillar);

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
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error: `Gemini API 调用失败 (${res.status}): ${data?.error?.message ?? '请检查 API Key 或模型名称'}`,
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
            error: 'OpenAI 兼容接口地址必须是合法的公网 HTTPS URL',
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
        return NextResponse.json<ApiErrorResponse>(
          {
            ok: false,
            error: `模型接口调用失败 (${res.status}): ${data?.error?.message ?? '请检查 Base URL、模型名与 API Key'}`,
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
      });
    }

    return NextResponse.json({
      ok: true,
      action,
      reply: replyText,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '站内 AI 拷问请求失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
