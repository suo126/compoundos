// ============================================================================
// CompoundOS v2.6 (A2) — 零依赖结构化服务端错误日志与脱敏助手
// 无 next/* 依赖，Node 单测与 Cloudflare Workers 边缘函数均可直接运行。
// ============================================================================

export interface ApiErrorLogEntry {
  route: string;
  status: number;
  code: string;
  error?: unknown;
  method?: string;
}

const MAX_MESSAGE_LENGTH = 200;

const REDACTION_PATTERNS: ReadonlyArray<RegExp> = [
  // Bearer token
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // Common API keys (sk-..., pk-..., AIza..., ghp_/gho_/ghu_/ghs_/ghr_...)
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9._-]{3,}/gi,
  /\bAIza[0-9A-Za-z_-]{6,}/g,
  /\bgh[pousr]_[0-9A-Za-z_]{6,}/g,
  // JWT-like tokens
  /\beyJ[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]+){0,2}/g,
  // Header / credential key=value or key: value segments
  /\b(?:set-cookie|cookie|authorization|x-api-key)\s*[:=]\s*[^\s;,]+/gi,
  /\b(?:pin|password|passwd|pwd|secret|token|apikey|api_key)\s*[:=]\s*[^\s;,&'"]+/gi,
];

function extractRawErrorText(input: unknown): string {
  if (input === null || input === undefined) return '';
  if (typeof input === 'string') return input;
  if (input instanceof Error) {
    try {
      return typeof input.message === 'string' ? input.message : String(input);
    } catch {
      return 'Error';
    }
  }
  if (typeof input === 'object' && 'message' in input) {
    try {
      const msg = (input as { message?: unknown }).message;
      if (typeof msg === 'string') return msg;
    } catch {
      return 'Error';
    }
  }
  try {
    return String(input);
  } catch {
    return 'unknown error';
  }
}

/**
 * 将任意异常值安全转换为单行脱敏摘要（≤200 字符），绝不抛错。
 */
export function redactErrorMessage(input: unknown): string {
  try {
    let text = extractRawErrorText(input)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) return '';

    for (const pattern of REDACTION_PATTERNS) {
      text = text.replace(pattern, '[redacted]');
    }

    text = text.replace(/\s+/g, ' ').trim();
    if (text.length > MAX_MESSAGE_LENGTH) {
      return text.slice(0, MAX_MESSAGE_LENGTH);
    }
    return text;
  } catch {
    return 'unknown error';
  }
}

/**
 * 输出单行 JSON 结构化错误日志到 stderr，并返回同一 JSON 字符串。绝不抛错。
 */
export function logApiError(entry: ApiErrorLogEntry): string {
  try {
    const payload: Record<string, unknown> = {
      level: 'error',
      ts: new Date().toISOString(),
      route: typeof entry.route === 'string' ? entry.route.slice(0, 120) : '',
      ...(typeof entry.method === 'string' && entry.method.trim()
        ? { method: entry.method.trim().slice(0, 16) }
        : {}),
      status: Number.isFinite(entry.status) ? entry.status : 500,
      code: typeof entry.code === 'string' && entry.code.trim() ? entry.code.trim().slice(0, 60) : 'INTERNAL_ERROR',
      message: redactErrorMessage(entry.error),
    };
    const line = JSON.stringify(payload);
    console.error(line);
    return line;
  } catch {
    const fallback = JSON.stringify({
      level: 'error',
      ts: new Date().toISOString(),
      route: '',
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'logApiError failed',
    });
    try {
      console.error(fallback);
    } catch {
      // ignore stderr errors
    }
    return fallback;
  }
}
