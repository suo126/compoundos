import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  CARD_VISIT_MAX,
  backLinkLabel,
  popCardVisit,
  pushCardVisit,
} = await import('../src/lib/v2/card-nav.ts');

const {
  resolveOutputSubmitKey,
  resolveReviewKey,
} = await import('../src/lib/v2/shortcuts.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

// ============================================================================
// 1. card-nav.ts 纯函数单测
// ============================================================================

test('v2.9: pushCardVisit / popCardVisit / backLinkLabel 行为准确且不修改入参', () => {
  assert.equal(CARD_VISIT_MAX, 20);

  const initial = ['card-1'];
  // 正常推入并 trim
  const s1 = pushCardVisit(initial, ' card-2 ', ' card-3 ');
  assert.deepEqual(initial, ['card-1'], '不得原地修改输入数组');
  assert.deepEqual(s1, ['card-1', 'card-2']);

  // 忽略空 fromId / 空 toId / 自跳
  assert.deepEqual(pushCardVisit(s1, '', 'card-4'), s1);
  assert.deepEqual(pushCardVisit(s1, '   ', 'card-4'), s1);
  assert.deepEqual(pushCardVisit(s1, null, 'card-4'), s1);
  assert.deepEqual(pushCardVisit(s1, 'card-3', ''), s1);
  assert.deepEqual(pushCardVisit(s1, 'card-3', '   '), s1);
  assert.deepEqual(pushCardVisit(s1, 'card-3', undefined), s1);
  assert.deepEqual(pushCardVisit(s1, ' card-3 ', 'card-3'), s1);

  // 栈顶不产生连续重复
  const dup = pushCardVisit(['card-1', 'card-2'], 'card-2', 'card-3');
  assert.deepEqual(dup, ['card-1', 'card-2']);

  // 超过 CARD_VISIT_MAX 时丢弃最旧记录
  let stack = [];
  for (let i = 1; i <= CARD_VISIT_MAX + 3; i += 1) {
    stack = pushCardVisit(stack, `c-${i}`, `c-${i + 1}`);
  }
  assert.equal(stack.length, CARD_VISIT_MAX);
  assert.equal(stack[0], 'c-4');
  assert.equal(stack[stack.length - 1], `c-${CARD_VISIT_MAX + 3}`);

  // popCardVisit：非空弹出栈顶且不修改入参；空栈返回 null
  const beforePop = ['a', 'b', 'c'];
  const popped = popCardVisit(beforePop);
  assert.deepEqual(beforePop, ['a', 'b', 'c']);
  assert.deepEqual(popped, { id: 'c', stack: ['a', 'b'] });
  assert.deepEqual(popCardVisit([]), { id: null, stack: [] });

  // backLinkLabel：有标题带书名号，空白/null 降级默认文案
  assert.equal(backLinkLabel('  护城河本质  '), '← 返回《护城河本质》');
  assert.equal(backLinkLabel(''), '← 返回上一张');
  assert.equal(backLinkLabel('   '), '← 返回上一张');
  assert.equal(backLinkLabel(null), '← 返回上一张');
  assert.equal(backLinkLabel(undefined), '← 返回上一张');
});

// ============================================================================
// 2. shortcuts.ts 纯函数单测
// ============================================================================

test('v2.9: resolveReviewKey 覆盖翻面、跳过、1-3 评分、焦点保护与弹窗/修饰键屏蔽', () => {
  const base = {
    key: ' ',
    revealed: false,
    hasAnswer: true,
    editable: false,
    onControl: false,
    dialogOpen: false,
    ctrlOrMeta: false,
    alt: false,
  };

  // 空闲态 Space / Spacebar / Enter 翻面；无输入时走 reveal-skip
  assert.equal(resolveReviewKey({ ...base, key: ' ', hasAnswer: true }), 'reveal');
  assert.equal(resolveReviewKey({ ...base, key: 'Spacebar', hasAnswer: false }), 'reveal-skip');
  assert.equal(resolveReviewKey({ ...base, key: 'Enter', hasAnswer: true }), 'reveal');
  assert.equal(resolveReviewKey({ ...base, key: 'Enter', hasAnswer: false }), 'reveal-skip');

  // 正在输入或焦点在交互控件上时，普通 Space / Enter 不触发
  assert.equal(resolveReviewKey({ ...base, key: ' ', editable: true }), null);
  assert.equal(resolveReviewKey({ ...base, key: 'Enter', editable: true }), null);
  assert.equal(resolveReviewKey({ ...base, key: ' ', onControl: true }), null);
  assert.equal(resolveReviewKey({ ...base, key: 'Enter', onControl: true }), null);

  // Cmd/Ctrl + Enter 即使在 textarea 内也可翻面
  assert.equal(resolveReviewKey({ ...base, key: 'Enter', editable: true, ctrlOrMeta: true, hasAnswer: true }), 'reveal');
  assert.equal(resolveReviewKey({ ...base, key: 'Enter', editable: true, ctrlOrMeta: true, hasAnswer: false }), 'reveal-skip');
  // 其他带 Ctrl/Meta 的按键不触发
  assert.equal(resolveReviewKey({ ...base, key: ' ', ctrlOrMeta: true }), null);

  // 未翻面时 1/2/3 不触发评分
  assert.equal(resolveReviewKey({ ...base, key: '1' }), null);
  assert.equal(resolveReviewKey({ ...base, key: '2' }), null);
  assert.equal(resolveReviewKey({ ...base, key: '3' }), null);

  // 已翻面：1 -> forgot, 2 -> hard, 3 -> remembered, 4 -> null
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: '1' }), 'forgot');
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: '2' }), 'hard');
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: '3' }), 'remembered');
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: '4' }), null);
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: ' ' }), null);
  // 已翻面时带 ctrlOrMeta 仍忽略
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: '1', ctrlOrMeta: true }), null);
  // 已翻面时即使焦点在按钮上，1/2/3 依然生效
  assert.equal(resolveReviewKey({ ...base, revealed: true, key: '2', onControl: true }), 'hard');

  // 弹窗打开或按下 Alt 一律忽略
  assert.equal(resolveReviewKey({ ...base, dialogOpen: true, key: ' ' }), null);
  assert.equal(resolveReviewKey({ ...base, dialogOpen: true, revealed: true, key: '1' }), null);
  assert.equal(resolveReviewKey({ ...base, dialogOpen: true, editable: true, ctrlOrMeta: true, key: 'Enter' }), null);
  assert.equal(resolveReviewKey({ ...base, alt: true, key: ' ' }), null);
  assert.equal(resolveReviewKey({ ...base, alt: true, revealed: true, key: '3' }), null);
});

test('v2.9: resolveOutputSubmitKey 仅响应非输入法组合态的 Cmd/Ctrl + Enter', () => {
  assert.equal(resolveOutputSubmitKey({ key: 'Enter', ctrlOrMeta: true }), true);
  assert.equal(resolveOutputSubmitKey({ key: 'Enter', ctrlOrMeta: true, isComposing: false }), true);
  assert.equal(resolveOutputSubmitKey({ key: 'Enter', ctrlOrMeta: false }), false);
  assert.equal(resolveOutputSubmitKey({ key: 'Enter', ctrlOrMeta: true, isComposing: true }), false);
  assert.equal(resolveOutputSubmitKey({ key: 'a', ctrlOrMeta: true }), false);
});

// ============================================================================
// 3. public/sw.js 沙箱行为测试（node:vm）
// ============================================================================

function createSwSandbox(options = {}) {
  const origin = 'https://compoundos.example';
  const swSource = read('public/sw.js');

  class StubRequest {
    constructor(input, init = {}) {
      const baseUrl = typeof input === 'string' ? input : input.url;
      this.url = new URL(baseUrl, origin).href;
      this.method = (init.method ?? (typeof input === 'object' ? input.method : undefined) ?? 'GET').toUpperCase();
      this.mode = init.mode ?? (typeof input === 'object' ? input.mode : undefined) ?? 'cors';
      this.cache = init.cache ?? (typeof input === 'object' ? input.cache : undefined);
      this.credentials = init.credentials ?? (typeof input === 'object' ? input.credentials : undefined);
    }
  }

  class StubResponse {
    constructor(body = '', init = {}) {
      this._body = String(body);
      this.status = init.status ?? 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.type = init.type ?? 'basic';
    }
    clone() {
      return new StubResponse(this._body, { status: this.status, type: this.type });
    }
    async text() {
      return this._body;
    }
    static error() {
      return new StubResponse('', { status: 0, type: 'error' });
    }
  }

  const normalizeKey = (reqOrUrl) => {
    const raw = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
    return new URL(raw, origin).href;
  };

  const cacheStore = new Map();
  let cacheOpenCalls = 0;

  const caches = {
    async open(name) {
      cacheOpenCalls += 1;
      if (!cacheStore.has(name)) cacheStore.set(name, new Map());
      const bucket = cacheStore.get(name);
      return {
        async match(reqOrUrl) {
          return bucket.get(normalizeKey(reqOrUrl)) ?? undefined;
        },
        async put(reqOrUrl, res) {
          bucket.set(normalizeKey(reqOrUrl), res);
        },
        async keys() {
          return Array.from(bucket.keys()).map((u) => new StubRequest(u));
        },
        async delete(reqOrUrl) {
          return bucket.delete(normalizeKey(reqOrUrl));
        },
      };
    },
    async keys() {
      return Array.from(cacheStore.keys());
    },
    async delete(name) {
      return cacheStore.delete(name);
    },
  };

  const listeners = new Map();
  const notifications = [];
  const openedWindows = [];
  let matchedClients = options.matchedClients ?? [];
  let fetchHandler = options.fetch ?? (async () => new StubResponse('default'));

  const self = {
    location: { origin },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async skipWaiting() {},
    clients: {
      async claim() {},
      async matchAll() {
        return matchedClients;
      },
      async openWindow(url) {
        openedWindows.push(url);
        return { url };
      },
    },
    registration: {
      async showNotification(title, opts) {
        notifications.push({ title, opts });
      },
    },
  };

  const fetchCalls = [];
  const fetchStub = async (req, init) => {
    const url = typeof req === 'string' ? new URL(req, origin).href : req.url;
    fetchCalls.push({ url, req, init });
    return fetchHandler(req, init);
  };

  const context = vm.createContext({
    self,
    caches,
    fetch: fetchStub,
    Request: StubRequest,
    Response: StubResponse,
    URL,
    Promise,
    Set,
    Array,
    Date,
    setTimeout: options.setTimeout ?? setTimeout,
    clearTimeout: options.clearTimeout ?? clearTimeout,
  });

  vm.runInContext(swSource, context, { filename: 'public/sw.js' });

  async function dispatchFetch(pathOrUrl, init = {}) {
    const req = new StubRequest(pathOrUrl, init);
    let responded = false;
    let responsePromise = null;
    const waitPromises = [];
    const event = {
      request: req,
      respondWith(p) {
        responded = true;
        responsePromise = Promise.resolve(p);
      },
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      },
    };
    for (const fn of listeners.get('fetch') ?? []) {
      fn(event);
    }
    const response = responsePromise ? await responsePromise : undefined;
    await Promise.all(waitPromises);
    return { responded, response };
  }

  async function dispatchEvent(type, event) {
    const waitPromises = [];
    const fullEvent = {
      ...event,
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      },
    };
    for (const fn of listeners.get(type) ?? []) {
      fn(fullEvent);
    }
    await Promise.all(waitPromises);
  }

  return {
    origin,
    StubRequest,
    StubResponse,
    caches,
    cacheStore,
    getCacheOpenCalls: () => cacheOpenCalls,
    fetchCalls,
    setFetch(fn) {
      fetchHandler = fn;
    },
    setMatchedClients(list) {
      matchedClients = list;
    },
    notifications,
    openedWindows,
    listeners,
    dispatchFetch,
    dispatchEvent,
  };
}

test('v2.9 SW 行为: /api/* 与 /_next/data/* 不被拦截且永不接触缓存', async () => {
  const sw = createSwSandbox();

  const apiRes = await sw.dispatchFetch('/api/output/cards', { method: 'GET' });
  assert.equal(apiRes.responded, false);

  const dataRes = await sw.dispatchFetch('/_next/data/x.json', { method: 'GET' });
  assert.equal(dataRes.responded, false);

  assert.equal(sw.getCacheOpenCalls(), 0, '/api 与 /_next/data 不得打开任何缓存');
  assert.equal(sw.cacheStore.size, 0);
  assert.equal(sw.fetchCalls.length, 0);
});

test('v2.9 SW 行为: 导航 NetworkFirst、/legacy 与 / 缓存隔离、离线兜底与超时兜底', async () => {
  const sw = createSwSandbox();

  // 1) 在线访问 '/' -> 走网络并写入 '/' 壳缓存
  sw.setFetch(async (req) => {
    if (req.url.endsWith('/legacy')) return new sw.StubResponse('<html>LEGACY</html>');
    return new sw.StubResponse('<html>V2-HOME</html>');
  });

  const homeOnline = await sw.dispatchFetch('/', { mode: 'navigate' });
  assert.equal(homeOnline.responded, true);
  assert.equal(await homeOnline.response.text(), '<html>V2-HOME</html>');
  assert.equal(sw.fetchCalls.length, 1);

  const shellBucket = sw.cacheStore.get('compoundos-shell-v15');
  assert.ok(shellBucket, '应写入 compoundos-shell-v15');
  assert.equal(await shellBucket.get(`${sw.origin}/`).text(), '<html>V2-HOME</html>');

  // 2) 在线访问 '/legacy' -> 写入 '/legacy'，绝不覆盖 '/'
  const legacyOnline = await sw.dispatchFetch('/legacy', { mode: 'navigate' });
  assert.equal(legacyOnline.responded, true);
  assert.equal(await legacyOnline.response.text(), '<html>LEGACY</html>');
  assert.equal(await shellBucket.get(`${sw.origin}/legacy`).text(), '<html>LEGACY</html>');
  assert.equal(
    await shellBucket.get(`${sw.origin}/`).text(),
    '<html>V2-HOME</html>',
    '访问 /legacy 绝不能覆盖首页 / 的 App Shell 缓存',
  );

  // 3) 离线访问 '/'（fetch 抛错）-> 命中缓存中的 '/' 壳
  sw.setFetch(async () => {
    throw new Error('offline');
  });
  const homeOffline = await sw.dispatchFetch('/', { mode: 'navigate' });
  assert.equal(homeOffline.responded, true);
  assert.equal(await homeOffline.response.text(), '<html>V2-HOME</html>');

  // 4) 弱网挂起超时 -> 限时触发离线回退（不永久卡死）
  const slowSw = createSwSandbox({
    setTimeout(fn) {
      return setTimeout(fn, 10);
    },
    clearTimeout,
  });
  const slowShell = await slowSw.caches.open('compoundos-shell-v15');
  await slowShell.put('/', new slowSw.StubResponse('<html>CACHED-SHELL</html>'));
  slowSw.setFetch(() => new Promise(() => {}));
  const timedOut = await slowSw.dispatchFetch('/', { mode: 'navigate' });
  assert.equal(timedOut.responded, true);
  assert.equal(await timedOut.response.text(), '<html>CACHED-SHELL</html>');
});

test('v2.9 SW 行为: /_next/static/* 走 CacheFirst（二次请求不重复发网）', async () => {
  const sw = createSwSandbox();
  sw.setFetch(async () => new sw.StubResponse('console.log("chunk")'));

  const first = await sw.dispatchFetch('/_next/static/chunks/x.js', { method: 'GET' });
  assert.equal(first.responded, true);
  assert.equal(await first.response.text(), 'console.log("chunk")');
  assert.equal(sw.fetchCalls.length, 1);

  const second = await sw.dispatchFetch('/_next/static/chunks/x.js', { method: 'GET' });
  assert.equal(second.responded, true);
  assert.equal(await second.response.text(), 'console.log("chunk")');
  assert.equal(sw.fetchCalls.length, 1, '二次命中缓存不应再触发网络请求');
});

test('v2.9 SW 行为: push 与 notificationclick 监听保持完整（含聚焦已有窗口与打开新窗口）', async () => {
  const sw = createSwSandbox();
  assert.equal((sw.listeners.get('push') ?? []).length, 1);
  assert.equal((sw.listeners.get('notificationclick') ?? []).length, 1);

  // push 事件触发 showNotification
  await sw.dispatchEvent('push', {
    data: {
      json: () => ({
        title: '今日复习提醒',
        body: '有 3 张到期卡片',
        tag: 'review-due',
        url: '/?tab=review',
      }),
      text: () => '',
    },
  });
  assert.equal(sw.notifications.length, 1);
  assert.equal(sw.notifications[0].title, '今日复习提醒');
  assert.equal(sw.notifications[0].opts.body, '有 3 张到期卡片');
  assert.equal(sw.notifications[0].opts.data?.url, '/?tab=review');

  // notificationclick：已有同源窗口 -> navigate + focus，不新开窗口
  let focused = false;
  let navigatedTo = null;
  let closed = false;
  sw.setMatchedClients([
    {
      url: `${sw.origin}/`,
      async navigate(u) {
        navigatedTo = u;
      },
      async focus() {
        focused = true;
      },
    },
  ]);
  await sw.dispatchEvent('notificationclick', {
    notification: {
      close() {
        closed = true;
      },
      data: { url: '/?tab=review' },
    },
  });
  assert.equal(closed, true);
  assert.equal(navigatedTo, `${sw.origin}/?tab=review`);
  assert.equal(focused, true);
  assert.equal(sw.openedWindows.length, 0);

  // notificationclick：无已有窗口 -> openWindow 同源 URL（且外部恶意 URL 被降级回 '/'）
  sw.setMatchedClients([]);
  await sw.dispatchEvent('notificationclick', {
    notification: {
      close() {},
      data: { url: 'https://evil.example/phish' },
    },
  });
  assert.deepEqual(sw.openedWindows, [`${sw.origin}/`]);
});

// ============================================================================
// 4. 源码与红线守卫
// ============================================================================

test('v2.9 守卫: 返回栈、滚动重置、复习快捷键、Cmd+Enter 提交、44px 侧栏、错误重试与红线', () => {
  // 1) public/sw.js 版本升级与关键守卫保留
  const swSrc = read('public/sw.js');
  assert.ok(swSrc.includes("compoundos-static-v15"));
  assert.ok(swSrc.includes("compoundos-shell-v15"));
  assert.ok(swSrc.includes("url.pathname.startsWith('/_next/data/')"));
  assert.ok(swSrc.includes("const assetRe = /\\/_next\\/static\\/[^\"'\\s<>)]+/g;"));
  assert.match(swSrc, /Promise\.allSettled/);

  // 2) CardsSection.tsx: card-nav + min-h-11 + loadError 重试 + 不含「关联回声」
  const cardsSrc = read('src/components/v2/library/CardsSection.tsx');
  assert.match(cardsSrc, /\bpushCardVisit\b/);
  assert.match(cardsSrc, /\bpopCardVisit\b/);
  assert.match(cardsSrc, /\bbackLinkLabel\b/);
  assert.match(cardsSrc, /\bmin-h-11\b/);
  assert.match(cardsSrc, /resetScrollKey=\{card\.id\}/);
  assert.match(cardsSrc, /\bloadError\b/);
  assert.ok(cardsSrc.includes('重试'));
  assert.equal(cardsSrc.includes('关联回声'), false, 'CardsSection 不得包含「关联回声」');

  // 3) ui.tsx: Sheet 含 resetScrollKey、scrollTo({ top: 0 }) 与无 footer 安全区
  const uiSrc = read('src/components/v2/ui.tsx');
  assert.match(uiSrc, /\bresetScrollKey\b/);
  assert.ok(uiSrc.includes('scrollTo({ top: 0 })'));
  assert.ok(uiSrc.includes('pb-[max(20px,env(safe-area-inset-bottom))]'));

  // 4) ReviewView.tsx: hidden md:inline 提示、Space 翻面 · 1–3 评分、单一 submitRating 锁、loadError 重试
  const reviewSrc = read('src/components/v2/ReviewView.tsx');
  assert.ok(reviewSrc.includes('hidden md:inline'));
  assert.ok(reviewSrc.includes('Space 翻面 · 1–3 评分'));
  assert.match(reviewSrc, /\bsubmitRating\b/);
  assert.match(reviewSrc, /rateLock\.tryLock\(\)/);
  assert.equal(
    (reviewSrc.match(/rateLock\.tryLock\(\)/g) ?? []).length,
    1,
    'ReviewView 评分提交应走单一 submitRating 防重锁路径',
  );
  assert.match(reviewSrc, /\bloadError\b/);
  assert.ok(reviewSrc.includes('重试'));

  // 5) OutputView.tsx: resolveOutputSubmitKey 且 < 1200 行
  const outputSrc = read('src/components/v2/OutputView.tsx');
  assert.match(outputSrc, /\bresolveOutputSubmitKey\b/);
  const outputLines = outputSrc.split('\n').length;
  assert.ok(outputLines < 1200, `OutputView.tsx 行数 ${outputLines} 必须 < 1200`);

  // 6) OutputParts.tsx: 侧栏「全部」按钮具 h-11
  const partsSrc = read('src/components/v2/OutputParts.tsx');
  assert.match(partsSrc, /onClick=\{onOpenCards\}[\s\S]{0,200}h-11[\s\S]{0,200}全部/);

  // 7) FitnessView.tsx: 记录分区错误态用 SoftCapsule + actionLabel="重试" + void load()
  const fitnessSrc = read('src/components/v2/FitnessView.tsx');
  assert.match(
    fitnessSrc,
    /loadError[\s\S]{0,120}SoftCapsule[\s\S]{0,120}actionLabel="重试"[\s\S]{0,120}void load\(\)/,
  );

  // 8) 全站 src/components/v2/** 不含 font-sans 且每文件 ≤ 1200 行
  for (const absPath of walkFiles(path.resolve(process.cwd(), 'src/components/v2'))) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(src, /\bfont-sans\b/, `${rel} 不得使用 font-sans`);
    const lines = src.split('\n').length;
    assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
  }

  // 9) 新增与修改文件无硬编码 hex/rgb 且无 confetti / level_up
  for (const rel of [
    'src/lib/v2/card-nav.ts',
    'src/lib/v2/shortcuts.ts',
    'src/components/v2/ui.tsx',
    'src/components/v2/library/CardsSection.tsx',
    'src/components/v2/ReviewView.tsx',
    'src/components/v2/OutputView.tsx',
    'src/components/v2/OutputParts.tsx',
    'src/components/v2/FitnessView.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
  }

  // 10) package.json 红线：8 个运行时依赖；脚本顺序 v2-7 -> v2-8 -> v2-9 -> v2-4
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8);
  const testCmd = pkg.scripts.test.trim();
  assert.ok(
    testCmd.endsWith(
      'scripts/v2-7-visual-calm.test.mjs scripts/v2-8-a4-sheets-linked.test.mjs scripts/v2-9-a5-workflow-polish.test.mjs scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs',
    ),
    'package.json scripts.test 须按 v2-7 -> v2-8 -> v2-9 -> v2-4 顺序结尾',
  );
});
