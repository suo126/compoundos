import { google, type sheets_v4 } from 'googleapis';
import type { CheckoutPayload, SyncChannelResult } from '@/types/compound';

// ============================================================================
// 1. Google Service Account 零过期鉴权
// ============================================================================

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/drive',
];

const DAILY_LOGS_SHEET = 'Daily_Logs';
const KNOWLEDGE_INDEX_SHEET = 'Knowledge_Index';

const initializedSpreadsheets = new Set<string>();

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

function createGoogleJwtClient() {
  const env = getGoogleAuthEnv();
  if (!env) return null;

  return new google.auth.JWT({
    email: env.clientEmail,
    key: env.privateKey,
    scopes: GOOGLE_SCOPES,
  });
}

// ============================================================================
// 2. Google Sheets：双表追加（Daily_Logs 流水 + Knowledge_Index 镜像索引）
// ============================================================================

async function ensureSheetTabsExist(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
): Promise<void> {
  if (initializedSpreadsheets.has(spreadsheetId)) return;

  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties.title',
  });

  const existingTitles = new Set(
    (meta.data.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  );

  const missingTabs: string[] = [];
  if (!existingTitles.has(DAILY_LOGS_SHEET)) missingTabs.push(DAILY_LOGS_SHEET);
  if (!existingTitles.has(KNOWLEDGE_INDEX_SHEET)) missingTabs.push(KNOWLEDGE_INDEX_SHEET);

  if (missingTabs.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: missingTabs.map((title) => ({
          addSheet: { properties: { title } },
        })),
      },
    });

    const headerWrites: Promise<unknown>[] = [];
    if (missingTabs.includes(DAILY_LOGS_SHEET)) {
      headerWrites.push(
        sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `${DAILY_LOGS_SHEET}!A1:I1`,
          valueInputOption: 'USER_ENTERED',
          requestBody: {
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
          },
        }),
      );
    }

    if (missingTabs.includes(KNOWLEDGE_INDEX_SHEET)) {
      headerWrites.push(
        sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `${KNOWLEDGE_INDEX_SHEET}!A1:I1`,
          valueInputOption: 'USER_ENTERED',
          requestBody: {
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
          },
        }),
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
}

/**
 * 同时向 Google Sheets 的 Daily_Logs 与 Knowledge_Index 追加一行记录。
 */
export async function appendToGoogleSheets(
  payload: CheckoutPayload,
  meta: GoogleSheetsAppendMeta,
): Promise<SyncChannelResult> {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID?.trim();
  const auth = createGoogleJwtClient();
  if (!auth || !spreadsheetId) {
    return {
      status: 'skipped',
      error: 'Google Sheets 环境变量未配置（GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY / GOOGLE_SHEET_ID）',
      ref: null,
    };
  }

  try {
    const sheets = google.sheets({ version: 'v4', auth });
    await ensureSheetTabsExist(sheets, spreadsheetId);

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
    ];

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
    ];

    const [dailyRes, indexRes] = await Promise.all([
      sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${DAILY_LOGS_SHEET}!A:I`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [dailyLogRow] },
      }),
      sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${KNOWLEDGE_INDEX_SHEET}!A:I`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [knowledgeIndexRow] },
      }),
    ]);

    const dailyRange = dailyRes.data.updates?.updatedRange ?? DAILY_LOGS_SHEET;
    const indexRange = indexRes.data.updates?.updatedRange ?? KNOWLEDGE_INDEX_SHEET;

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
  const auth = createGoogleJwtClient();
  if (!auth || !folderId) {
    return {
      status: 'skipped',
      error: 'Google Docs 环境变量未配置（GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY / GOOGLE_DOCS_FOLDER_ID）',
      ref: null,
    };
  }

  try {
    const drive = google.drive({ version: 'v3', auth });
    const docs = google.docs({ version: 'v1', auth });

    const yearMonth = meta.logDate.slice(0, 7);
    const docTitle = `CompoundOS_冷存档_${yearMonth}`;

    // 1) 在指定目录查找当月冷存档文档
    const listRes = await drive.files.list({
      q: `name = '${escapeDriveQueryString(docTitle)}' and '${escapeDriveQueryString(folderId)}' in parents and mimeType = 'application/vnd.google-apps.document' and trashed = false`,
      fields: 'files(id, name, webViewLink)',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    let docId = listRes.data.files?.[0]?.id ?? null;
    let docUrl = listRes.data.files?.[0]?.webViewLink ?? null;

    // 2) 若当月文档尚不存在，则在目标目录下自动创建
    if (!docId) {
      const createRes = await drive.files.create({
        requestBody: {
          name: docTitle,
          mimeType: 'application/vnd.google-apps.document',
          parents: [folderId],
        },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      docId = createRes.data.id ?? null;
      docUrl = createRes.data.webViewLink ?? null;
    }

    if (!docId) {
      throw new Error('无法创建或获取当月 Google Doc 文档 ID');
    }

    // 3) 获取文档当前末尾索引，追加 Heading 2 标题 + 正文
    const docRes = await docs.documents.get({ documentId: docId });
    const bodyContent = docRes.data.body?.content ?? [];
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

    await docs.documents.batchUpdate({
      documentId: docId,
      requestBody: {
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
      },
    });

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
