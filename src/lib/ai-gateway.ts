import type { z } from 'zod';
import {
  extractLineFencedBlocks,
  findBalancedJsonRange,
  parseJsonLenientSafe,
} from '@/lib/json-extract';

// ============================================================================
// CompoundOS Unified Server-Side AI Gateway (Phase 1)
// Pure TypeScript module: zero new npm deps, node:test-friendly, server-only.
// ============================================================================

export type AiGatewayMessageRole = 'system' | 'developer' | 'user' | 'assistant';

export interface AiGatewayMessage {
  role: AiGatewayMessageRole;
  content: string;
}

export type AiGatewayMode = 'fast' | 'reasoning' | 'long';

export type AiGatewayAttemptStatus =
  | 'ok'
  | 'rate_limited'
  | 'server_error'
  | 'timeout'
  | 'network_error'
  | 'client_error';

export interface AiGatewayAttempt {
  model: string;
  status: AiGatewayAttemptStatus;
  ms: number;
}

export type AiGatewayErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_UPSTREAM_ERROR'
  | 'AI_EMPTY_REPLY';

export interface AiGatewaySuccess {
  ok: true;
  text: string;
  model_used: string;
  fallback_from: string | null;
  attempts: AiGatewayAttempt[];
}

export interface AiGatewayFailure {
  ok: false;
  code: AiGatewayErrorCode;
  error: string;
  attempts: AiGatewayAttempt[];
}

export type AiGatewayResult = AiGatewaySuccess | AiGatewayFailure;

export interface AiGatewayJsonSuccess<T> {
  ok: true;
  data: T;
  model_used: string;
  fallback_from: string | null;
  attempts: AiGatewayAttempt[];
}

export interface AiGatewayJsonFailure {
  ok: false;
  code: AiGatewayErrorCode | 'AI_INVALID_JSON';
  error: string;
  raw?: string;
  model_used?: string;
  fallback_from?: string | null;
  attempts: AiGatewayAttempt[];
}

export type AiGatewayJsonResult<T> = AiGatewayJsonSuccess<T> | AiGatewayJsonFailure;

export interface AiGatewayConfig {
  baseUrl: string;
  apiKey: string;
  configured: boolean;
  modelFast: string;
  modelReasoning: string;
  modelLong: string;
  fallbackModels: string[];
  timeoutMs: number;
  providerLabel: string;
}

export interface CallAiGatewayInput {
  messages: readonly AiGatewayMessage[];
  mode?: AiGatewayMode;
  model?: string;
  reasoningEffort?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface AiUsage {
  remaining: number | null;
  daily_limit: number | null;
  used: number | null;
  rpm_limit: number | null;
  reset_at: string | null;
  today_requests: number | null;
  today_tokens: number | null;
}

export type AiUsageErrorCode =
  | 'timeout'
  | 'http_401'
  | 'http_403'
  | 'http_404'
  | 'http_429'
  | 'http_5xx'
  | 'bad_json'
  | 'network_error';

export interface AiUsageDiagnostics {
  usage: AiUsage | null;
  usage_error: AiUsageErrorCode | null;
}

const DEFAULT_BASE_URL = 'https://developer.amd.com.cn/radeon/api/v1';
const DEFAULT_MODEL_FAST = 'DeepSeek-V4.1-Flash';
const DEFAULT_MODEL_REASONING = 'DeepSeek-V4.1-Flash';
const DEFAULT_MODEL_LONG = 'DeepSeek-V4.1-Flash';
const DEFAULT_FALLBACK_MODELS = 'GLM-5.3-Flash,DeepSeek-V4-Flash';
const DEFAULT_TIMEOUT_MS = 14_000;
const MIN_TIMEOUT_MS = 3_000;
const MAX_TIMEOUT_MS = 30_000;
export const USAGE_TIMEOUT_MS = 8_000;
const USAGE_CACHE_TTL_MS = 5 * 60 * 1000;

interface UsageCacheEntry {
  beijingDate: string;
  baseUrl: string;
  fetchedAt: number;
  usage: AiUsage;
}

let usageCache: UsageCacheEntry | null = null;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseTimeoutMs(raw: string | undefined): number {
  const num = Number(raw?.trim());
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.round(clampNumber(num, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS));
}

function resolveProviderLabel(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'developer.amd.com.cn') {
      return 'AMD Radeon Token Factory';
    }
    return host || 'AI Gateway';
  } catch {
    return 'AI Gateway';
  }
}

export function getAiGatewayConfig(): AiGatewayConfig {
  const baseUrl = (process.env.AI_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey =
    process.env.AI_API_KEY?.trim() ||
    process.env.AMD_RADEON_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    '';

  const modelFast = process.env.AI_MODEL_FAST?.trim() || DEFAULT_MODEL_FAST;
  const modelReasoning = process.env.AI_MODEL_REASONING?.trim() || DEFAULT_MODEL_REASONING;
  const modelLong = process.env.AI_MODEL_LONG?.trim() || DEFAULT_MODEL_LONG;

  const fallbackRaw = process.env.AI_MODEL_FALLBACKS?.trim() || DEFAULT_FALLBACK_MODELS;
  const fallbackModels = fallbackRaw
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

  const timeoutMs = parseTimeoutMs(process.env.AI_UPSTREAM_TIMEOUT_MS);

  return {
    baseUrl,
    apiKey,
    configured: Boolean(apiKey),
    modelFast,
    modelReasoning,
    modelLong,
    fallbackModels,
    timeoutMs,
    providerLabel: resolveProviderLabel(baseUrl),
  };
}

function isGlmModel(model: string): boolean {
  return /^glm-/i.test(model.trim());
}

/**
 * 模型能力守卫：GLM-* 收到 role:'developer' 会返回 422，统一转为 'system'；其余模型原样保留。
 */
export function sanitizeMessagesForModel(
  model: string,
  messages: readonly AiGatewayMessage[],
): AiGatewayMessage[] {
  if (isGlmModel(model)) {
    return messages.map((msg) => ({
      role: msg.role === 'developer' ? 'system' : msg.role,
      content: msg.content,
    }));
  }
  return messages.map((msg) => ({
    role: msg.role,
    content: msg.content,
  }));
}

export type SanitizedReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high';

/**
 * 推理档位守卫：
 * - 全模型永不输出 'xhigh' / 'max'（一律夹到 'high'）
 * - GLM-* 仅接受 low / medium / high，'none' / 'minimal' 映射为 'low'
 * - DeepSeek 等其余模型保留 'high' 等合法档位
 */
export function sanitizeReasoningEffortForModel(
  model: string,
  effort: string | undefined,
): SanitizedReasoningEffort {
  const normalized = (effort ?? 'high').trim().toLowerCase();

  const clamped =
    normalized === 'xhigh' || normalized === 'max' ? 'high' : normalized;

  if (isGlmModel(model)) {
    if (clamped === 'low' || clamped === 'medium' || clamped === 'high') {
      return clamped;
    }
    if (clamped === 'none' || clamped === 'minimal') {
      return 'low';
    }
    return 'high';
  }

  if (
    clamped === 'none' ||
    clamped === 'minimal' ||
    clamped === 'low' ||
    clamped === 'medium' ||
    clamped === 'high'
  ) {
    return clamped;
  }
  return 'high';
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  return name === 'AbortError' || name === 'TimeoutError';
}

function extractCompletionContent(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const first = choices[0];
  if (!first || typeof first !== 'object') return '';
  const message = (first as { message?: unknown }).message;
  if (!message || typeof message !== 'object') return '';
  const content = (message as { content?: unknown }).content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

function buildModelChain(startModel: string, fallbackModels: readonly string[]): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const raw of [startModel, ...fallbackModels]) {
    const clean = raw.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    chain.push(clean);
  }
  return chain;
}

export async function callAiGateway(input: CallAiGatewayInput): Promise<AiGatewayResult> {
  const config = getAiGatewayConfig();
  if (!config.configured) {
    return {
      ok: false,
      code: 'AI_NOT_CONFIGURED',
      error: '服务端尚未配置 AI 服务密钥，当前仍可手动记录',
      attempts: [],
    };
  }

  const mode: AiGatewayMode = input.mode ?? 'reasoning';
  const startModel =
    input.model?.trim() ||
    (mode === 'fast'
      ? config.modelFast
      : mode === 'long'
        ? config.modelLong
        : config.modelReasoning);

  const chain = buildModelChain(startModel, config.fallbackModels);
  const timeoutMs =
    typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
      ? Math.round(clampNumber(input.timeoutMs, 50, MAX_TIMEOUT_MS))
      : config.timeoutMs;
  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const endpoint = `${config.baseUrl}/chat/completions`;
  const attempts: AiGatewayAttempt[] = [];

  for (const candidateModel of chain) {
    const sanitizedMessages = sanitizeMessagesForModel(candidateModel, input.messages);
    const body: Record<string, unknown> = {
      model: candidateModel,
      messages: sanitizedMessages,
      stream: false,
    };

    if (typeof input.temperature === 'number' && Number.isFinite(input.temperature)) {
      body.temperature = input.temperature;
    }
    if (typeof input.maxTokens === 'number' && Number.isFinite(input.maxTokens)) {
      body.max_tokens = Math.round(input.maxTokens);
    }
    if (mode !== 'fast') {
      body.reasoning_effort = sanitizeReasoningEffortForModel(
        candidateModel,
        input.reasoningEffort ?? 'high',
      );
    }

    const startedAt = Date.now();
    let res: Response;
    try {
      res = await fetchFn(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const ms = Math.max(0, Date.now() - startedAt);
      attempts.push({
        model: candidateModel,
        status: isTimeoutError(err) ? 'timeout' : 'network_error',
        ms,
      });
      continue;
    }

    const ms = Math.max(0, Date.now() - startedAt);

    if (!res.ok) {
      if (res.status === 429) {
        attempts.push({ model: candidateModel, status: 'rate_limited', ms });
        continue;
      }
      if (res.status >= 500) {
        attempts.push({ model: candidateModel, status: 'server_error', ms });
        continue;
      }
      attempts.push({ model: candidateModel, status: 'client_error', ms });
      return {
        ok: false,
        code: 'AI_UPSTREAM_ERROR',
        error: `AI 服务请求异常（HTTP ${res.status}），请稍后重试`,
        attempts,
      };
    }

    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    const text = extractCompletionContent(payload);
    attempts.push({ model: candidateModel, status: 'ok', ms });

    if (!text) {
      return {
        ok: false,
        code: 'AI_EMPTY_REPLY',
        error: '模型返回为空，请重试',
        attempts,
      };
    }

    return {
      ok: true,
      text,
      model_used: candidateModel,
      fallback_from: candidateModel !== startModel ? startModel : null,
      attempts,
    };
  }

  const allRateLimited =
    attempts.length > 0 && attempts.every((a) => a.status === 'rate_limited');
  const allTimeout =
    attempts.length > 0 && attempts.every((a) => a.status === 'timeout');
  const lastStatus = attempts[attempts.length - 1]?.status;

  if (allRateLimited || lastStatus === 'rate_limited') {
    return {
      ok: false,
      code: 'AI_RATE_LIMITED',
      error: 'AI 模型当前请求繁忙，请稍后再试',
      attempts,
    };
  }

  if (allTimeout || lastStatus === 'timeout') {
    return {
      ok: false,
      code: 'AI_TIMEOUT',
      error: 'AI 响应超时，请稍后重试',
      attempts,
    };
  }

  return {
    ok: false,
    code: 'AI_UPSTREAM_ERROR',
    error: 'AI 上游服务暂时不可用，请稍后重试',
    attempts,
  };
}

function tryExtractAndParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const candidates: string[] = [];

  const fencedBlocks = extractLineFencedBlocks(text);
  for (const block of fencedBlocks) {
    if (block.lang === '' || block.lang === 'json' || block.lang === 'jsonc') {
      const innerRange = findBalancedJsonRange(block.inner, { allowArray: true });
      if (innerRange) {
        candidates.push(innerRange.slice);
      }
    }
  }

  const fullRange = findBalancedJsonRange(text, { allowArray: true });
  if (fullRange && !candidates.includes(fullRange.slice)) {
    candidates.push(fullRange.slice);
  }

  for (const slice of candidates) {
    const parsed = parseJsonLenientSafe(slice);
    if (parsed.ok) {
      return { ok: true, value: parsed.value };
    }
  }

  return { ok: false };
}

export async function callAiGatewayJson<T>(
  input: CallAiGatewayInput,
  zodSchema: z.ZodType<T>,
): Promise<AiGatewayJsonResult<T>> {
  const gw = await callAiGateway(input);
  if (!gw.ok) {
    return gw;
  }

  const extracted = tryExtractAndParseJson(gw.text);
  if (!extracted.ok) {
    return {
      ok: false,
      code: 'AI_INVALID_JSON',
      error: '模型返回格式异常，请重试',
      raw: gw.text.slice(0, 500),
      model_used: gw.model_used,
      fallback_from: gw.fallback_from,
      attempts: gw.attempts,
    };
  }

  const validated = zodSchema.safeParse(extracted.value);
  if (!validated.success) {
    return {
      ok: false,
      code: 'AI_INVALID_JSON',
      error: '模型返回格式异常，请重试',
      raw: gw.text.slice(0, 500),
      model_used: gw.model_used,
      fallback_from: gw.fallback_from,
      attempts: gw.attempts,
    };
  }

  return {
    ok: true,
    data: validated.data,
    model_used: gw.model_used,
    fallback_from: gw.fallback_from,
    attempts: gw.attempts,
  };
}

function getBeijingDateString(now: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function toFiniteNumberOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Number(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toNonEmptyStringOrNull(v: unknown): string | null {
  if (typeof v === 'string' && v.trim().length > 0) {
    return v.trim();
  }
  return null;
}

function classifyUsageHttpError(status: number): AiUsageErrorCode {
  if (status === 401) return 'http_401';
  if (status === 403) return 'http_403';
  if (status === 404) return 'http_404';
  if (status === 429) return 'http_429';
  if (status >= 500) return 'http_5xx';
  return 'network_error';
}

export async function getAiUsageDiagnostics(opts?: {
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<AiUsageDiagnostics> {
  const config = getAiGatewayConfig();
  if (!config.configured) {
    return { usage: null, usage_error: null };
  }

  const nowDate = opts?.now ?? new Date();
  const nowMs = nowDate.getTime();
  const beijingDate = getBeijingDateString(nowDate);

  if (
    usageCache &&
    usageCache.beijingDate === beijingDate &&
    usageCache.baseUrl === config.baseUrl &&
    nowMs - usageCache.fetchedAt >= 0 &&
    nowMs - usageCache.fetchedAt < USAGE_CACHE_TTL_MS
  ) {
    return { usage: usageCache.usage, usage_error: null };
  }

  const fetchFn = opts?.fetchImpl ?? globalThis.fetch;

  let res: Response;
  try {
    res = await fetchFn(`${config.baseUrl}/usage`, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
        'User-Agent': 'CompoundOS/1.0',
      },
      signal: AbortSignal.timeout(USAGE_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      usage: null,
      usage_error: isTimeoutError(err) ? 'timeout' : 'network_error',
    };
  }

  if (!res.ok) {
    return {
      usage: null,
      usage_error: classifyUsageHttpError(res.status),
    };
  }

  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    return { usage: null, usage_error: 'bad_json' };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { usage: null, usage_error: 'bad_json' };
  }

  const obj = raw as Record<string, unknown>;
  const todayObj =
    obj.today && typeof obj.today === 'object' && !Array.isArray(obj.today)
      ? (obj.today as Record<string, unknown>)
      : null;

  const usage: AiUsage = {
    remaining: toFiniteNumberOrNull(obj.daily_cost_remaining_usd),
    daily_limit: toFiniteNumberOrNull(obj.daily_cost_limit_usd),
    used: toFiniteNumberOrNull(obj.daily_cost_used_usd),
    rpm_limit: toFiniteNumberOrNull(obj.rpm_limit),
    reset_at: toNonEmptyStringOrNull(obj.daily_reset_at),
    today_requests: toFiniteNumberOrNull(todayObj?.requests),
    today_tokens: toFiniteNumberOrNull(todayObj?.total_tokens),
  };

  usageCache = {
    beijingDate,
    baseUrl: config.baseUrl,
    fetchedAt: nowMs,
    usage,
  };

  return { usage, usage_error: null };
}

export async function getAiUsageSummary(opts?: {
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<AiUsage | null> {
  const { usage } = await getAiUsageDiagnostics(opts);
  return usage;
}

export function clearAiGatewayCacheForTests(): void {
  usageCache = null;
}
