/**
 * Pure SSRF / model-allowlist / rate-limit guards for /api/ai/interrogate.
 */

export const DEFAULT_ALLOWED_AI_HOSTS = new Set<string>([
  'api.openai.com',
  'api.deepseek.com',
  'openrouter.ai',
  'generativelanguage.googleapis.com',
  'api.groq.com',
  'api.anthropic.com',
  'api.siliconflow.cn',
  'dashscope.aliyuncs.com',
  'api.moonshot.cn',
  'api.x.ai',
  'api.mistral.ai',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.perplexity.ai',
  'ark.cn-beijing.volces.com',
  'open.bigmodel.cn',
  'developer.amd.com.cn',
]);

export const DEFAULT_ALLOWED_SERVER_GEMINI_MODELS = new Set<string>([
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
]);

export const AI_MAX_REQUEST_BYTES = 128 * 1024;
const AI_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const AI_RATE_LIMIT_MAX_REQUESTS = 30;

const aiRateLimitBuckets = new Map<string, number[]>();

export function parseAllowedAiHosts(extraHostsEnv = process.env.AI_ALLOWED_HOSTS): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_AI_HOSTS);
  if (extraHostsEnv) {
    for (const raw of extraHostsEnv.split(',')) {
      const host = raw.trim().toLowerCase();
      if (host && /^[a-z0-9.-]+$/.test(host) && !host.startsWith('.') && !host.endsWith('.')) {
        allowed.add(host);
      }
    }
  }
  return allowed;
}

/**
 * 显式域名白名单校验 OpenAI 兼容 Base URL：
 * - 仅允许 https: 协议、默认 443 端口、无认证信息、无 IP 字面量
 * - 主机名必须在内置主流推理商白名单或 AI_ALLOWED_HOSTS 环境变量中
 */
export function validateSafeHttpsBaseUrl(
  rawUrl: string,
  extraHostsEnv = process.env.AI_ALLOWED_HOSTS,
): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port !== '' && parsed.port !== '443') return null;
    if (parsed.search || parsed.hash) return null;

    const host = parsed.hostname.toLowerCase();
    // 明确拒绝 IPv4/IPv6 字面量与 localhost
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':') || host === 'localhost') {
      return null;
    }

    const allowedHosts = parseAllowedAiHosts(extraHostsEnv);
    if (!allowedHosts.has(host)) {
      return null;
    }

    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * 使用服务端 GEMINI_API_KEY 时限制模型白名单，防止滥用高价模型。
 */
export function resolveAllowedServerGeminiModel(
  requestedModel: string | undefined,
  configuredDefault = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
): string {
  const safeDefault = configuredDefault.replace(/[^a-zA-Z0-9._-]/g, '') || 'gemini-2.5-flash';
  const cleaned = (requestedModel || safeDefault).replace(/[^a-zA-Z0-9._-]/g, '');
  if (cleaned === safeDefault || DEFAULT_ALLOWED_SERVER_GEMINI_MODELS.has(cleaned)) {
    return cleaned;
  }
  return safeDefault;
}

export function checkAiRateLimit(
  clientKey: string,
  now = Date.now(),
): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
  if (aiRateLimitBuckets.size > 500) {
    for (const [k, ts] of aiRateLimitBuckets) {
      if (ts.every((t) => now - t > AI_RATE_LIMIT_WINDOW_MS)) {
        aiRateLimitBuckets.delete(k);
      }
    }
  }

  const prev = aiRateLimitBuckets.get(clientKey) ?? [];
  const recent = prev.filter((t) => now - t <= AI_RATE_LIMIT_WINDOW_MS);

  if (recent.length >= AI_RATE_LIMIT_MAX_REQUESTS) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + AI_RATE_LIMIT_WINDOW_MS - now) / 1000),
    );
    aiRateLimitBuckets.set(clientKey, recent);
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  recent.push(now);
  aiRateLimitBuckets.set(clientKey, recent);
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, AI_RATE_LIMIT_MAX_REQUESTS - recent.length),
  };
}

export function resetAiRateLimitStoreForTests(): void {
  aiRateLimitBuckets.clear();
}
