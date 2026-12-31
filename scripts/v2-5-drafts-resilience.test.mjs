import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  DRAFT_KEY_AI_SESSION,
  DRAFT_KEY_INTERROGATOR,
  DRAFT_KEY_OUTPUT,
  DRAFT_KEY_PASTE_JSON,
  DRAFT_KEY_READING_INBOX,
  DRAFT_KEY_SHARE_PENDING,
  DRAFT_STORE_VERSION,
  captureShareIntent,
  clearDraft,
  formatDraftAge,
  hasCompleteAiSessionAnalysis,
  isAiSessionDraft,
  normalizeInterrogatorDraftMap,
  normalizeOutputDraft,
  normalizePasteJsonDraft,
  normalizeReadingInboxDraft,
  parseDraft,
  readDraft,
  serializeDraft,
  writeDraft,
} = await import('../src/lib/v2/draft-store.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

// ============================================================================
// 1. draft-store 核心读写、版本化与降级单测
// ============================================================================

test('v2.5: serializeDraft -> parseDraft 往返、版本校验、损坏与空值安全', () => {
  assert.equal(DRAFT_STORE_VERSION, 2);
  const now = 1_760_000_000_000;
  const raw = serializeDraft({ text: '测试输出', source: 'gemini', ref: '' }, now);
  const parsed = parseDraft(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.legacy, false);
  assert.equal(parsed.updatedAt, now);
  assert.deepEqual(parsed.data, { text: '测试输出', source: 'gemini', ref: '' });

  // 空/null
  assert.deepEqual(parseDraft(null), { ok: false, reason: 'empty' });
  assert.deepEqual(parseDraft(''), { ok: false, reason: 'empty' });
  assert.deepEqual(parseDraft('   '), { ok: false, reason: 'empty' });

  // 坏 JSON / 非对象
  assert.deepEqual(parseDraft('{bad-json'), { ok: false, reason: 'invalid' });
  assert.deepEqual(parseDraft('[]'), { ok: false, reason: 'invalid' });
  assert.deepEqual(parseDraft('"plain"'), { ok: false, reason: 'invalid' });
  assert.deepEqual(parseDraft('123'), { ok: false, reason: 'invalid' });

  // 版本不符
  assert.deepEqual(parseDraft(JSON.stringify({ v: 1, updatedAt: now, data: {} })), {
    ok: false,
    reason: 'version',
  });
  assert.deepEqual(parseDraft(JSON.stringify({ v: '2', updatedAt: now, data: {} })), {
    ok: false,
    reason: 'version',
  });
  assert.deepEqual(parseDraft(JSON.stringify({ v: 99, updatedAt: now, data: {} })), {
    ok: false,
    reason: 'version',
  });

  // validate 拒坏形状
  const badShape = parseDraft(serializeDraft({ text: '' }, now), {
    validate: (d) => normalizeOutputDraft(d) !== null,
  });
  assert.deepEqual(badShape, { ok: false, reason: 'shape' });
});

test('v2.5: 兼容旧格式（无 v 字段）输出草稿与多轮拷问记录', () => {
  // 旧格式 compoundos_v2_draft
  const legacyOutputRaw = JSON.stringify({ text: '旧草稿内容', source: 'book', ref: '影响力' });
  const legacyOutput = parseDraft(legacyOutputRaw);
  assert.equal(legacyOutput.ok, true);
  assert.equal(legacyOutput.legacy, true);
  assert.equal(legacyOutput.updatedAt, null);
  assert.deepEqual(normalizeOutputDraft(legacyOutput.data), {
    text: '旧草稿内容',
    source: 'book',
    ref: '影响力',
  });

  // 旧格式 compoundos_v2_interrogator_v1
  const legacyInterrogatorRaw = JSON.stringify({
    reading: {
      messages: [
        { role: 'user', content: '护城河是什么？' },
        { role: 'assistant', content: '先说说你理解的结构性壁垒。' },
      ],
      draft: '网络效应和转换成本',
    },
  });
  const legacyInterrogator = parseDraft(legacyInterrogatorRaw);
  assert.equal(legacyInterrogator.ok, true);
  assert.equal(legacyInterrogator.legacy, true);
  assert.equal(legacyInterrogator.updatedAt, null);
  const map = normalizeInterrogatorDraftMap(legacyInterrogator.data);
  assert.ok(map?.reading);
  assert.equal(map.reading.messages.length, 2);
  assert.equal(map.reading.draft, '网络效应和转换成本');
});

test('v2.5: writeDraft / readDraft / clearDraft 在配额耗尽、SecurityError 与缺失 storage 下绝不抛错', () => {
  const mem = createMemoryStorage();
  assert.equal(writeDraft(mem, DRAFT_KEY_OUTPUT, { text: 'hello', source: 'x', ref: '' }, 1000), true);
  const got = readDraft(mem, DRAFT_KEY_OUTPUT);
  assert.equal(got.ok, true);
  assert.equal(got.updatedAt, 1000);
  clearDraft(mem, DRAFT_KEY_OUTPUT);
  assert.deepEqual(readDraft(mem, DRAFT_KEY_OUTPUT), { ok: false, reason: 'empty' });

  // QuotaExceededError
  const quotaStorage = {
    getItem: () => null,
    setItem: () => {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(writeDraft(quotaStorage, DRAFT_KEY_OUTPUT, { text: 'x' }), false);
  assert.doesNotThrow(() => clearDraft(quotaStorage, DRAFT_KEY_OUTPUT));

  // SecurityError (Safari private mode / restricted iframe)
  const securityStorage = {
    getItem: () => {
      const err = new Error('SecurityError');
      err.name = 'SecurityError';
      throw err;
    },
    setItem: () => {
      const err = new Error('SecurityError');
      err.name = 'SecurityError';
      throw err;
    },
    removeItem: () => {
      const err = new Error('SecurityError');
      err.name = 'SecurityError';
      throw err;
    },
  };
  assert.deepEqual(readDraft(securityStorage, DRAFT_KEY_OUTPUT), { ok: false, reason: 'invalid' });
  assert.equal(writeDraft(securityStorage, DRAFT_KEY_OUTPUT, { text: 'x' }), false);
  assert.doesNotThrow(() => clearDraft(securityStorage, DRAFT_KEY_OUTPUT));

  // null / undefined storage
  assert.deepEqual(readDraft(null, DRAFT_KEY_OUTPUT), { ok: false, reason: 'empty' });
  assert.equal(writeDraft(undefined, DRAFT_KEY_OUTPUT, { text: 'x' }), false);
  assert.doesNotThrow(() => clearDraft(null, DRAFT_KEY_OUTPUT));
});

// ============================================================================
// 2. formatDraftAge 边界单测
// ============================================================================

test('v2.5: formatDraftAge 覆盖刚刚 / 分钟前 / 小时前 / 天前与异常边界', () => {
  const now = 1_760_000_000_000;
  assert.equal(formatDraftAge(null, now), '刚刚');
  assert.equal(formatDraftAge(undefined, now), '刚刚');
  assert.equal(formatDraftAge(Number.NaN, now), '刚刚');
  assert.equal(formatDraftAge(0, now), '刚刚');
  assert.equal(formatDraftAge(-5000, now), '刚刚');
  assert.equal(formatDraftAge(now + 10_000, now), '刚刚');
  assert.equal(formatDraftAge(now - 59_999, now), '刚刚');

  assert.equal(formatDraftAge(now - 60_000, now), '1 分钟前');
  assert.equal(formatDraftAge(now - 59 * 60_000, now), '59 分钟前');

  assert.equal(formatDraftAge(now - 60 * 60_000, now), '1 小时前');
  assert.equal(formatDraftAge(now - 23 * 60 * 60_000, now), '23 小时前');

  assert.equal(formatDraftAge(now - 24 * 60 * 60_000, now), '1 天前');
  assert.equal(formatDraftAge(now - 3 * 24 * 60 * 60_000, now), '3 天前');
});

// ============================================================================
// 3. captureShareIntent 单测
// ============================================================================

test('v2.5: captureShareIntent 正确拼接、trim、解码并猜测来源', () => {
  const now = 1_760_000_000_000;
  assert.equal(captureShareIntent('', now), null);
  assert.equal(captureShareIntent('?tab=output', now), null);
  assert.equal(captureShareIntent('?share_title=%20%20&share_text=&share_url=%20', now), null);

  const full = captureShareIntent(
    '?share_title=%20%E6%B3%A8%E6%84%8F%E5%8A%9B%E6%9C%BA%E5%88%B6%20&share_text=%E6%A0%B8%E5%BF%83%E6%91%98%E5%BD%95&share_url=https%3A%2F%2Fx.com%2Fuser%2Fstatus%2F1',
    now,
  );
  assert.deepEqual(full, {
    raw: '注意力机制\n核心摘录\nhttps://x.com/user/status/1',
    source: 'x',
    updatedAt: now,
  });

  assert.equal(
    captureShareIntent('?share_url=https%3A%2F%2Ftwitter.com%2Fa%2F1', now)?.source,
    'x',
  );
  assert.equal(
    captureShareIntent('?share_url=https%3A%2F%2Fgemini.google.com%2Fapp%2Fabc', now)?.source,
    'gemini',
  );
  assert.equal(
    captureShareIntent('?share_url=https%3A%2F%2Fgithub.com%2Fvercel%2Fnext.js', now)?.source,
    'coding',
  );
  assert.equal(
    captureShareIntent('?share_url=https%3A%2F%2Fstackoverflow.com%2Fq%2F1', now)?.source,
    'coding',
  );
  assert.equal(
    captureShareIntent('?share_text=just+a+note', now)?.source,
    null,
  );
});

// ============================================================================
// 4. 各类草稿校验 / 规范化器正反用例
// ============================================================================

test('v2.5: normalizeOutputDraft / isAiSessionDraft / normalizePasteJsonDraft / normalizeReadingInboxDraft 正反用例', () => {
  // OutputDraft
  assert.deepEqual(normalizeOutputDraft({ text: '写了点什么', source: 'invalid', ref: '' }), {
    text: '写了点什么',
    source: 'gemini',
    ref: '',
  });
  assert.deepEqual(normalizeOutputDraft({ text: '', source: 'book', ref: '穷查理宝典' }), {
    text: '',
    source: 'book',
    ref: '穷查理宝典',
  });
  assert.equal(normalizeOutputDraft({ text: '   ', source: 'x', ref: '  ' }), null);
  assert.equal(normalizeOutputDraft(null), null);

  // AiSessionDraft
  const validSession = {
    rawInput: '自注意力用 QK 点积算相关度',
    aiQuestion: '词序怎么体现？',
    userReply: '',
    linkedTimerContext: { pillar: 'coding', minutes: 25 },
    updatedAt: 1_760_000_000_000,
    source: 'gemini',
    ref: '',
    minutes: 25,
    deepMode: false,
    analysis: {
      verdict: { right: ['抓住了点积'], gaps: ['漏了位置编码'] },
      followup: '词序怎么体现？',
      card: {
        title: '自注意力机制',
        core: 'Q 与 K 打分后加权 V',
        correction: '需加位置编码',
        review_question: '如何区分词序？',
        tags: ['AI'],
      },
    },
    card: {
      title: '自注意力机制',
      core: 'Q 与 K 打分后加权 V',
      correction: '需加位置编码',
      review_question: '如何区分词序？',
      tags: ['AI'],
    },
    followDone: null,
    followAnswer: '靠位置编码加到输入里',
  };
  assert.equal(isAiSessionDraft(validSession), true);
  assert.equal(hasCompleteAiSessionAnalysis(validSession), true);

  // analysis 为 null 时仍通过基础形状校验，但不视为完整可恢复 feedback
  const partialSession = { ...validSession, analysis: null, card: null, linkedTimerContext: null };
  assert.equal(isAiSessionDraft(partialSession), true);
  assert.equal(hasCompleteAiSessionAnalysis(partialSession), false);

  // 非法 AiSessionDraft
  assert.equal(isAiSessionDraft({ ...validSession, rawInput: '   ' }), false);
  assert.equal(isAiSessionDraft({ ...validSession, updatedAt: Number.NaN }), false);
  assert.equal(isAiSessionDraft({ ...validSession, linkedTimerContext: { pillar: 'bad', minutes: 10 } }), false);
  assert.equal(isAiSessionDraft({ ...validSession, source: 'unknown' }), false);
  assert.equal(isAiSessionDraft(null), false);

  // PasteJsonDraft
  assert.deepEqual(
    normalizePasteJsonDraft({ rawText: '{"title":"a"}', durationInput: '30', durationEdited: true }),
    { rawText: '{"title":"a"}', durationInput: '30', durationEdited: true },
  );
  assert.equal(normalizePasteJsonDraft({ rawText: '   ', durationInput: '30', durationEdited: true }), null);
  assert.equal(normalizePasteJsonDraft('not-obj'), null);

  // ReadingInboxDraft
  assert.deepEqual(
    normalizeReadingInboxDraft({ sourceType: 'tweet', sourceTitle: 'X', content: '一条金句' }),
    { sourceType: 'tweet', sourceTitle: 'X', content: '一条金句' },
  );
  assert.deepEqual(
    normalizeReadingInboxDraft({ sourceType: 'unknown', sourceTitle: '', content: '灵感' }),
    { sourceType: 'book', sourceTitle: '', content: '灵感' },
  );
  assert.equal(normalizeReadingInboxDraft({ sourceType: 'book', sourceTitle: '书名', content: '  ' }), null);
  assert.equal(normalizeReadingInboxDraft(null), null);

  // 常量键名守卫
  assert.equal(DRAFT_KEY_OUTPUT, 'compoundos_v2_draft');
  assert.equal(DRAFT_KEY_AI_SESSION, 'compoundos_v2_ai_session_v1');
  assert.equal(DRAFT_KEY_SHARE_PENDING, 'compoundos_v2_share_pending_v1');
  assert.equal(DRAFT_KEY_INTERROGATOR, 'compoundos_v2_interrogator_v1');
  assert.equal(DRAFT_KEY_PASTE_JSON, 'compoundos_v2_paste_json_v1');
  assert.equal(DRAFT_KEY_READING_INBOX, 'compoundos_v2_reading_inbox_v1');
});

// ============================================================================
// 5. 源码级守卫：动态 HTML 头、草稿接入、断网/超时兜底、防连点锁、红线
// ============================================================================

test('v2.5 守卫: 路由动态化、红线配置、四大草稿场景、温和胶囊、超时与防连点锁', () => {
  // 路由动态化（不再静态预渲染 s-maxage=31536000）
  const homePage = read('src/app/page.tsx');
  const legacyPage = read('src/app/legacy/page.tsx');
  assert.match(homePage, /export const dynamic = 'force-dynamic';/);
  assert.match(homePage, /<V2App \/>/);
  assert.match(legacyPage, /export const dynamic = 'force-dynamic';/);
  assert.match(legacyPage, /<AppShell \/>/);

  // next.config.ts 保持原 CSP 且不加 Cache-Control 覆盖；wrangler.jsonc 保持不变
  const nextConfig = read('next.config.ts');
  assert.match(nextConfig, /Content-Security-Policy/);
  assert.doesNotMatch(nextConfig, /Cache-Control/i);
  const wrangler = read('wrangler.jsonc');
  assert.match(wrangler, /"compatibility_flags"/);

  // 统一草稿 hook 与共享组件
  const hookSrc = read('src/components/v2/useDraftPersist.ts');
  assert.match(hookSrc, /visibilitychange/);
  assert.match(hookSrc, /pagehide/);
  assert.match(hookSrc, /from '@\/lib\/v2\/draft-store'/);

  const chipSrc = read('src/components/v2/DraftRestoreChip.tsx');
  assert.ok(chipSrc.includes('已恢复'));
  assert.ok(chipSrc.includes('清空'));
  assert.match(chipSrc, /min-h-11/);

  const capsuleSrc = read('src/components/v2/SoftCapsule.tsx');
  assert.match(capsuleSrc, /role="status"/);
  assert.doesNotMatch(capsuleSrc, /v2-warn|v2-danger/, 'SoftCapsule 禁止使用告警/红橙色');

  // 核心组件接入守卫
  const v2App = read('src/components/v2/V2App.tsx');
  const outputView = read('src/components/v2/OutputView.tsx');
  const interrogator = read('src/components/v2/AiInterrogatorSheet.tsx');
  const pasteJson = read('src/components/v2/PasteJsonCheckoutSheet.tsx');
  const readingInbox = read('src/components/v2/library/ReadingInboxSection.tsx');

  // V2App share 抢存在 checkAuth 调用之前
  assert.match(v2App, /\bcaptureShareIntent\b/);
  assert.match(v2App, /\bwriteDraft\b/);
  assert.match(v2App, /\bflushOfflineOutbox\b/);
  assert.ok(
    v2App.indexOf('captureShareIntent(') < v2App.indexOf('checkAuth()'),
    'V2App 必须在 checkAuth() 之前同步抢存 PWA share_target 参数',
  );

  // OutputView 守卫
  assert.match(outputView, /\buseDraftPersist\b/);
  assert.match(outputView, /\bDraftRestoreChip\b/);
  assert.match(outputView, /\bSoftCapsule\b/);
  assert.match(outputView, /\benqueueOfflineWrite\b/);
  assert.match(outputView, /\buseSubmitLock\b/);
  assert.match(outputView, /5_000|5000/);
  assert.ok(outputView.includes('AI 暂时忙，内容已先存好 · 稍后可补一句追问'));
  assert.ok(outputView.includes('已存本机，联网后自动同步'));
  assert.doesNotMatch(outputView, /window\.confirm|(?<![a-zA-Z0-9_])confirm\(/);

  // AiInterrogatorSheet / PasteJsonCheckoutSheet / ReadingInboxSection 守卫
  assert.match(interrogator, /from '@\/lib\/v2\/draft-store'/);
  assert.match(interrogator, /visibilitychange/);
  assert.match(interrogator, /pagehide/);
  assert.match(interrogator, /\bDraftRestoreChip\b/);
  assert.match(interrogator, /\buseSubmitLock\b/);

  assert.match(pasteJson, /\buseDraftPersist\b/);
  assert.match(pasteJson, /\bDraftRestoreChip\b/);
  assert.match(pasteJson, /\bSoftCapsule\b/);
  assert.match(pasteJson, /\benqueueOfflineWrite\b/);
  assert.match(pasteJson, /\buseSubmitLock\b/);
  assert.ok(pasteJson.includes('已存本机，联网后自动同步'));

  assert.match(readingInbox, /\buseDraftPersist\b/);
  assert.match(readingInbox, /\bDraftRestoreChip\b/);
  assert.match(readingInbox, /\bSoftCapsule\b/);
  assert.match(readingInbox, /\benqueueOfflineWrite\b/);
  assert.match(readingInbox, /\buseSubmitLock\b/);
  assert.ok(readingInbox.includes('已存本机，联网后自动同步'));

  // client.ts analyzeOutput 支持 signal，demo.ts 支持 slow / offline 演示开关
  const clientSrc = read('src/lib/v2/client.ts');
  assert.match(clientSrc, /export async function analyzeOutput\([\s\S]{0,120}signal\?: AbortSignal/);
  const demoSrc = read('src/lib/v2/demo.ts');
  assert.match(demoSrc, /param\('demo_ai'\)\s*===\s*'slow'/);
  assert.match(demoSrc, /param\('demo_net'\)\s*===\s*'offline'/);

  // 新增文件零硬编码色值 + v2 组件全量 ≤1200 行
  for (const rel of [
    'src/lib/v2/draft-store.ts',
    'src/components/v2/useDraftPersist.ts',
    'src/components/v2/DraftRestoreChip.tsx',
    'src/components/v2/SoftCapsule.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
  }

  for (const absPath of walkFiles(path.resolve(process.cwd(), 'src/components/v2'))) {
    const rel = path.relative(process.cwd(), absPath);
    const lines = fs.readFileSync(absPath, 'utf8').split('\n').length;
    assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
  }
});
