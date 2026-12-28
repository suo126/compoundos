import type { CheckoutPayload, SyncChannelResult } from '@/types/compound';
import { hasMatchingSheetsRow } from '@/lib/sync-outbox-helpers';

// ============================================================================
// 1. 零依赖 Google Service Account Web Crypto RS256 鉴权（Edge / Workers 原生）
//    彻底替代 241 MB googleapis SDK，消除 Cloudflare Workers 体积与冷启动风险
// ============================================================================

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/drive',
].join(' ');

const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const DOCS_API_BASE = 'https://docs.googleapis.com/v1/documents';

const DAILY_LOGS_SHEET = 'Daily_Logs';
const KNOWLEDGE_INDEX_SHEET = 'Knowledge_Index';
const GOOGLE_FETCH_TIMEOUT_MS = 12_000;

const initializedSpreadsheets = new Set<string>();
const textEncoder = new TextEncoder();

interface CachedAccessToken {
  cacheKey: string;
  accessToken: string;
  expiresAtMs: number;
}

let cachedToken: CachedAccessToken | null = null;
let inFlightTokenPromise: Promise<string | null> | null = null;

function normalizePrivateKey(rawKey: string): string {
  let key = rawKey.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n');
}

function getGoogleAuthEnv(): { clientEmail: string; privateKey: string } | null {
  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL?.trim();
  const privateKeyRaw = process.env.GOOGLE_PRIVATE_KEY?.trim();
  if (!clientEmail || !privateKeyRaw) {
    return null;
  }
  return {
    clientEmail,
    privateKey: normalizePrivateKey(privateKeyRaw),
  };
}

export function isGoogleAuthConfigured(): boolean {
  return getGoogleAuthEnv() !== null;
}

export function isGoogleSheetsConfigured(): boolean {
  return isGoogleAuthConfigured() && Boolean(process.env.GOOGLE_SHEET_ID?.trim());
}

export function isGoogleDocsConfigured(): boolean {
  return isGoogleAuthConfigured() && Boolean(process.env.GOOGLE_DOCS_FOLDER_ID?.trim());
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlEncodeString(input: string): string {
  return base64UrlEncodeBytes(textEncoder.encode(input));
}

function pemToPkcs8Bytes(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * 使用标准 Web Crypto API 签发 Google OAuth2 Service Account RS256 JWT（零外部依赖）。
 */
export async function mintGoogleServiceAccountJwt(
  clientEmail: string,
  privateKeyPem: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const headerB64 = base64UrlEncodeString(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimsB64 = base64UrlEncodeString(
    JSON.stringify({
      iss: clientEmail,
      scope: GOOGLE_SCOPES,
      aud: GOOGLE_TOKEN_URI,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signingInput = `${headerB64}.${claimsB64}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Bytes(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    textEncoder.encode(signingInput),
  );

  return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options?: { maxRetries?: number; retryOnError?: boolean },
): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD' || url === GOOGLE_TOKEN_URI;
  const maxRetries = options?.maxRetries ?? (isIdempotent ? 2 : 0);
  const retryOnError = options?.retryOnError ?? isIdempotent;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
      });
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries && isIdempotent) {
        const retryAfterSec = Number(res.headers.get('retry-after') ?? '0');
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(3000, retryAfterSec * 1000)
            : 300 * (attempt + 1);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (retryOnError && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Google API 网络请求失败');
}

async function getGoogleAccessToken(): Promise<string | null> {
  const env = getGoogleAuthEnv();
  if (!env) return null;

  const cacheKey = `${env.clientEmail}::${env.privateKey.slice(0, 48)}`;
  if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAtMs > Date.now() + 60_000) {
    return cachedToken.accessToken;
  }

  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  inFlightTokenPromise = (async () => {
    const assertion = await mintGoogleServiceAccountJwt(env.clientEmail, env.privateKey);
    const res = await fetchWithRetry(
      GOOGLE_TOKEN_URI,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
      },
      { maxRetries: 1, retryOnError: true },
    );

    const data = (await res.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    } | null;

    if (!res.ok || !data?.access_token) {
      throw new Error(
        `Google OAuth2 换取令牌失败 (${res.status}): ${data?.error_description ?? data?.error ?? '未知错误'}`,
      );
    }

    const expiresInSec = Math.max(120, Number(data.expires_in) || 3600);
    cachedToken = {
      cacheKey,
      accessToken: data.access_token,
      expiresAtMs: Date.now() + (expiresInSec - 120) * 1000,
    };
    return data.access_token;
  })();

  try {
    return await inFlightTokenPromise;
  } finally {
    inFlightTokenPromise = null;
  }
}

async function googleApiJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetchWithRetry(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 401) {
    cachedToken = null;
  }

  const body = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;

  if (!res.ok) {
    const errMsg = body?.error?.message ?? `HTTP ${res.status}`;
    const err = new Error(`Google API 请求失败 (${res.status}): ${errMsg}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  return (body ?? ({} as T)) as T;
}

/** 仅在测试时清理令牌与工作表缓存 */
export function resetGoogleClientCachesForTests(): void {
  cachedToken = null;
  inFlightTokenPromise = null;
  initializedSpreadsheets.clear();
}

// ============================================================================
// 2. Google Sheets：双表追加（RAW 写入防止公式注入 =+-@）
// ============================================================================

export function sanitizeSheetCell(value: string | number): string | number {
  if (typeof value === 'number') return value;
  const trimmed = value.replace(/\r\n/g, '\n');
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

async function ensureSheetTabsExist(
  accessToken: string,
  spreadsheetId: string,
): Promise<void> {
  if (initializedSpreadsheets.has(spreadsheetId)) return;

  const meta = await googleApiJson<{
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    accessToken,
  );

  const existingTitles = new Set(
    (meta.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  );

  const missingTabs: string[] = [];
  if (!existingTitles.has(DAILY_LOGS_SHEET)) missingTabs.push(DAILY_LOGS_SHEET);
  if (!existingTitles.has(KNOWLEDGE_INDEX_SHEET)) missingTabs.push(KNOWLEDGE_INDEX_SHEET);

  if (missingTabs.length > 0) {
    await googleApiJson(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      },
    );

    const headerWrites: Promise<unknown>[] = [];
    if (missingTabs.includes(DAILY_LOGS_SHEET)) {
      headerWrites.push(
        googleApiJson(
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${DAILY_LOGS_SHEET}!A1:I1`)}?valueInputOption=RAW`,
          accessToken,
          {
            method: 'PUT',
            body: JSON.stringify({
              values: [
                [
                  'Date',
                  'Timestamp',
                  'Pillar',
                  'SourceType',
                  'Title',
                  'LootSummary',
                  'XP',
                  'DurationMinutes',
                  'Tags',
                ],
              ],
            }),
          },
        ),
      );
    }

    if (missingTabs.includes(KNOWLEDGE_INDEX_SHEET)) {
      headerWrites.push(
        googleApiJson(
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${KNOWLEDGE_INDEX_SHEET}!A1:I1`)}?valueInputOption=RAW`,
          accessToken,
          {
            method: 'PUT',
            body: JSON.stringify({
              values: [
                [
                  'Date',
                  'Pillar',
                  'Title',
                  'Takeaways',
                  'ActionScenario',
                  'ReviewQuestion',
                  'Tags',
                  'SourceType',
                  'LootSummary',
                ],
              ],
            }),
          },
        ),
      );
    }

    await Promise.all(headerWrites);
  }

  initializedSpreadsheets.add(spreadsheetId);
}

export interface GoogleSheetsAppendMeta {
  logDate: string;
  createdAt: string;
  xpEarned: number;
  durationMinutes?: number;
  /** 重放死信时先查重，避免同一笔结账重复追加两行 */
  dedupeBeforeAppend?: boolean;
}

/**
 * 同时向 Google Sheets 的 Daily_Logs 与 Knowledge_Index 追加一行记录（RAW 模式防公式注入）。
 */
export async function appendToGoogleSheets(
  payload: CheckoutPayload,
  meta: GoogleSheetsAppendMeta,
): Promise<SyncChannelResult> {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID?.trim();
  if (!isGoogleAuthConfigured() || !spreadsheetId) {
    return {
      status: 'skipped',
      error:
        'Google Sheets 环境变量未配置（GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY / GOOGLE_SHEET_ID）',
      ref: null,
    };
  }

  try {
    const accessToken = await getGoogleAccessToken();
    if (!accessToken) {
      return { status: 'skipped', error: 'Google 鉴权未配置', ref: null };
    }

    await ensureSheetTabsExist(accessToken, spreadsheetId);

    if (meta.dedupeBeforeAppend) {
      try {
        const existingData = await googleApiJson<{ values?: unknown[][] }>(
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${DAILY_LOGS_SHEET}!A:E`)}`,
          accessToken,
        );
        if (
          Array.isArray(existingData.values) &&
          hasMatchingSheetsRow(existingData.values, {
            logDate: meta.logDate,
            createdAt: meta.createdAt,
            title: payload.title,
          })
        ) {
          return {
            status: 'ok',
            error: null,
            ref: `${DAILY_LOGS_SHEET} (deduplicated)`,
          };
        }
      } catch {
        // 查重读取异常时不阻塞正常补发，依赖上层 daily_logs 幂等标记与行锁
      }
    }

    const tagsJoined = payload.tags.join(', ');
    const takeawaysJoined = payload.takeaways.join(' | ');

    const dailyLogRow = [
      meta.logDate,
      meta.createdAt,
      payload.pillar,
      payload.source_type,
      payload.title,
      payload.loot_summary,
      meta.xpEarned,
      meta.durationMinutes ?? 0,
      tagsJoined,
    ].map(sanitizeSheetCell);

    const knowledgeIndexRow = [
      meta.logDate,
      payload.pillar,
      payload.title,
      takeawaysJoined,
      payload.action_scenario,
      payload.review_question,
      tagsJoined,
      payload.source_type,
      payload.loot_summary,
    ].map(sanitizeSheetCell);

    const [dailyRes, indexRes] = await Promise.all([
      googleApiJson<{ updates?: { updatedRange?: string } }>(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${DAILY_LOGS_SHEET}!A:I`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({ values: [dailyLogRow] }),
        },
      ),
      googleApiJson<{ updates?: { updatedRange?: string } }>(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${KNOWLEDGE_INDEX_SHEET}!A:I`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({ values: [knowledgeIndexRow] }),
        },
      ),
    ]);

    const dailyRange = dailyRes.updates?.updatedRange ?? DAILY_LOGS_SHEET;
    const indexRange = indexRes.updates?.updatedRange ?? KNOWLEDGE_INDEX_SHEET;

    return {
      status: 'ok',
      error: null,
      ref: `${dailyRange} & ${indexRange}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google Sheets 追加写入失败';
    return {
      status: 'error',
      error: message,
      ref: null,
    };
  }
}

// ============================================================================
// 3. Google Docs：按月冷存档聚合文档（CompoundOS_冷存档_YYYY-MM）
// ============================================================================

function escapeDriveQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export interface GoogleDocsAppendMeta {
  logDate: string;
  createdAt: string;
}

/**
 * 在 GOOGLE_DOCS_FOLDER_ID 目录下查找或创建当月聚合文档 `CompoundOS_冷存档_YYYY-MM`，
 * 并在末尾追加带日期与标题的 Heading 2 及完整 full_notes 正文，返回文档 URL。
 */
export async function appendToMonthlyGoogleDoc(
  payload: CheckoutPayload,
  meta: GoogleDocsAppendMeta,
): Promise<SyncChannelResult> {
  const folderId = process.env.GOOGLE_DOCS_FOLDER_ID?.trim();
  if (!isGoogleAuthConfigured() || !folderId) {
    return {
      status: 'skipped',
      error:
        'Google Docs 环境变量未配置（GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY / GOOGLE_DOCS_FOLDER_ID）',
      ref: null,
    };
  }

  try {
    const accessToken = await getGoogleAccessToken();
    if (!accessToken) {
      return { status: 'skipped', error: 'Google 鉴权未配置', ref: null };
    }

    const yearMonth = meta.logDate.slice(0, 7);
    const docTitle = `CompoundOS_冷存档_${yearMonth}`;

    const q = `name = '${escapeDriveQueryString(docTitle)}' and '${escapeDriveQueryString(folderId)}' in parents and mimeType = 'application/vnd.google-apps.document' and trashed = false`;
    const listParams = new URLSearchParams({
      q,
      fields: 'files(id, name, webViewLink)',
      orderBy: 'createdTime asc',
      pageSize: '1',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const listRes = await googleApiJson<{
      files?: Array<{ id?: string; name?: string; webViewLink?: string }>;
    }>(`${DRIVE_API_BASE}?${listParams.toString()}`, accessToken);

    let docId = listRes.files?.[0]?.id ?? null;
    let docUrl = listRes.files?.[0]?.webViewLink ?? null;

    if (!docId) {
      const createParams = new URLSearchParams({
        fields: 'id, webViewLink',
        supportsAllDrives: 'true',
      });
      const createRes = await googleApiJson<{ id?: string; webViewLink?: string }>(
        `${DRIVE_API_BASE}?${createParams.toString()}`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            name: docTitle,
            mimeType: 'application/vnd.google-apps.document',
            parents: [folderId],
          }),
        },
      );
      docId = createRes.id ?? null;
      docUrl = createRes.webViewLink ?? null;
    }

    if (!docId) {
      throw new Error('无法创建或获取当月 Google Doc 文档 ID');
    }

    const performDocAppend = async (retryOnConflict: boolean): Promise<void> => {
      const docRes = await googleApiJson<{
        revisionId?: string;
        body?: { content?: Array<{ endIndex?: number }> };
      }>(`${DOCS_API_BASE}/${encodeURIComponent(docId!)}`, accessToken);

      const bodyContent = docRes.body?.content ?? [];
      const lastElement = bodyContent[bodyContent.length - 1];
      const insertIndex = Math.max(1, (lastElement?.endIndex ?? 2) - 1);

      const leadingGap = insertIndex > 1 ? '\n' : '';
      const headingLine = `[${meta.logDate}] ${payload.title} · #${payload.pillar}\n`;
      const bodyText = [
        `标签：${payload.tags.join(', ')}  |  来源：${payload.source_type}`,
        `战利品摘要：${payload.loot_summary}`,
        `行动迁移场景：${payload.action_scenario}`,
        `主动回忆考题：${payload.review_question}`,
        '',
        '核心收获：',
        ...payload.takeaways.map((t, idx) => `${idx + 1}. ${t}`),
        '',
        '完整复盘笔记：',
        payload.full_notes.trim(),
        '',
        '------------------------------------------------------------',
        '',
      ].join('\n');

      const fullInsertText = `${leadingGap}${headingLine}${bodyText}`;
      const headingStart = insertIndex + leadingGap.length;
      const headingEnd = headingStart + headingLine.length;
      const bodyStart = headingEnd;
      const bodyEnd = insertIndex + fullInsertText.length;

      try {
        await googleApiJson(
          `${DOCS_API_BASE}/${encodeURIComponent(docId!)}:batchUpdate`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              ...(docRes.revisionId
                ? { writeControl: { requiredRevisionId: docRes.revisionId } }
                : {}),
              requests: [
                {
                  insertText: {
                    location: { index: insertIndex },
                    text: fullInsertText,
                  },
                },
                {
                  updateParagraphStyle: {
                    range: {
                      startIndex: headingStart,
                      endIndex: headingEnd,
                    },
                    paragraphStyle: {
                      namedStyleType: 'HEADING_2',
                    },
                    fields: 'namedStyleType',
                  },
                },
                {
                  updateParagraphStyle: {
                    range: {
                      startIndex: bodyStart,
                      endIndex: bodyEnd,
                    },
                    paragraphStyle: {
                      namedStyleType: 'NORMAL_TEXT',
                    },
                    fields: 'namedStyleType',
                  },
                },
              ],
            }),
          },
        );
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (retryOnConflict && (status === 400 || status === 409) && docRes.revisionId) {
          await performDocAppend(false);
          return;
        }
        throw err;
      }
    };

    await performDocAppend(true);

    const finalUrl = docUrl || `https://docs.google.com/document/d/${docId}/edit`;
    return {
      status: 'ok',
      error: null,
      ref: finalUrl,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google Docs 归档写入失败';
    return {
      status: 'error',
      error: message,
      ref: null,
    };
  }
}
