import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  BROAD_TAGS,
  CARD_ECHO_DF_THRESHOLD,
  CARD_ECHO_LIMIT,
  CARD_ECHO_MIN_CORPUS_FOR_DF,
  CARD_ECHO_STOPWORDS,
  CARD_LINKS_SETTING_KEY,
  CARD_LINKS_STORAGE_KEY,
  MAX_CARD_LINKS,
  addCardLink,
  buildEchoCorpus,
  findCardEcho,
  getFineTags,
  getLinkedIds,
  isCardLinked,
  isTermOverCap,
  makeCardLink,
  mergeCardLinks,
  normalizeCardLinks,
  removeCardLink,
  toggleCardLink,
  tokenizeText,
} = await import('../src/lib/v2/card-echo.ts');

const {
  PILLAR_FOCUS_LABEL,
  TIMER_BRIDGE_KEY,
  TIMER_BRIDGE_TTL_MS,
  clearTimerBridge,
  formatFocusMinutes,
  readTimerBridge,
  writeTimerBridge,
} = await import('../src/lib/v2/timer-bridge.ts');

const {
  FITNESS_PENDING_STORAGE_KEY,
  createPendingWorkoutLog,
  groupTodayLogsByExercise,
  mergeTodayLogs,
  readPendingWorkoutEntries,
  removePendingWorkoutEntry,
  writePendingWorkoutEntries,
} = await import('../src/lib/v2/fitness-pending.ts');

const { logApiError, redactErrorMessage } = await import('../src/lib/v2/api-log.ts');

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

function mkCard(overrides) {
  return {
    id: overrides.id,
    date: overrides.date ?? '2026-12-20',
    created_at: overrides.created_at ?? '2026-12-20T10:00:00.000Z',
    title: overrides.title ?? '标题',
    core: overrides.core ?? '核心结论',
    original: overrides.original ?? overrides.core ?? '原话',
    correction: overrides.correction ?? '',
    review_question: overrides.review_question ?? '复习题？',
    tags: overrides.tags ?? [],
    source: overrides.source ?? 'other',
    ref: overrides.ref ?? null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    legacy: overrides.legacy ?? false,
    srs: {
      stage: 0,
      next_review_date: '2026-12-21',
      review_count: 0,
      is_due: false,
      enrolled: false,
    },
  };
}

// ============================================================================
// 1. CardLink 边归一化与双向操作单测
// ============================================================================

test('v2.6: normalizeCardLinks 自动交换 a>b、去重保留较早时间、过滤脏数据、封顶 1000 与确定性排序', () => {
  assert.equal(CARD_LINKS_SETTING_KEY, 'card_links_v1');
  assert.equal(CARD_LINKS_STORAGE_KEY, 'compoundos_v2_card_links_v1');
  assert.equal(MAX_CARD_LINKS, 1000);
  assert.equal(CARD_ECHO_LIMIT, 3);
  assert.equal(CARD_ECHO_DF_THRESHOLD, 0.35);
  assert.equal(CARD_ECHO_MIN_CORPUS_FOR_DF, 5);

  const normalized = normalizeCardLinks([
    // a > b 自动交换
    { a: 'card-z', b: 'card-a', createdAt: '2026-12-20T10:00:00.000Z' },
    // 同一无向边，较晚时间应被丢弃（保留较早 createdAt）
    { a: 'card-a', b: 'card-z', createdAt: '2026-12-25T10:00:00.000Z' },
    // 同一无向边，更早时间应替换
    { a: 'card-z', b: 'card-a', createdAt: '2026-12-18T10:00:00.000Z' },
    // 同时间另一条边，验证 a 升序、b 升序确定性
    { a: 'card-c', b: 'card-b', createdAt: '2026-12-22T10:00:00.000Z' },
    { a: 'card-d', b: 'card-a', createdAt: '2026-12-22T10:00:00.000Z' },
    // 非法项应丢弃
    null,
    'bad',
    { a: '', b: 'card-1', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: 'same', b: 'same', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: 'card-1', b: 'card-2', createdAt: 'not-a-date' },
    { a: 'x'.repeat(121), b: 'card-2', createdAt: '2026-12-20T10:00:00.000Z' },
  ]);

  assert.deepEqual(normalized, [
    { a: 'card-a', b: 'card-d', createdAt: '2026-12-22T10:00:00.000Z' },
    { a: 'card-b', b: 'card-c', createdAt: '2026-12-22T10:00:00.000Z' },
    { a: 'card-a', b: 'card-z', createdAt: '2026-12-18T10:00:00.000Z' },
  ]);
  for (const link of normalized) {
    assert.ok(link.a < link.b, '每条归一化边必须满足 a < b');
  }

  // 非数组安全返回 []
  assert.deepEqual(normalizeCardLinks(null), []);
  assert.deepEqual(normalizeCardLinks({}), []);

  // 超过 1000 条保留最新 1000 条
  const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
  const bulk = Array.from({ length: 1050 }, (_, idx) => ({
    a: `node-a-${String(idx).padStart(4, '0')}`,
    b: `node-b-${String(idx).padStart(4, '0')}`,
    createdAt: new Date(baseMs + idx * 60_000).toISOString(),
  }));
  const capped = normalizeCardLinks(bulk);
  assert.equal(capped.length, 1000);
  assert.equal(capped[0].a, 'node-a-1049');
  assert.equal(capped[capped.length - 1].a, 'node-a-0050');
});

test('v2.6: makeCardLink / add / remove / toggle / merge / isCardLinked / getLinkedIds 双向性与幂等性', () => {
  assert.equal(makeCardLink('', 'b'), null);
  assert.equal(makeCardLink('same', 'same'), null);
  const made = makeCardLink('id-2', 'id-1', '2026-12-20T08:00:00.000Z');
  assert.deepEqual(made, { a: 'id-1', b: 'id-2', createdAt: '2026-12-20T08:00:00.000Z' });

  let links = [];
  links = addCardLink(links, 'B', 'A', '2026-12-20T09:00:00.000Z');
  assert.equal(links.length, 1);
  assert.equal(links[0].a, 'A');
  assert.equal(links[0].b, 'B');
  assert.equal(isCardLinked(links, 'A', 'B'), true);
  assert.equal(isCardLinked(links, 'B', 'A'), true);

  // 幂等添加（换顺序也不重复）
  const again = addCardLink(links, 'A', 'B', '2026-12-21T09:00:00.000Z');
  assert.deepEqual(again, links);

  // toggle 存在 -> 删除；不存在 -> 添加
  const off = toggleCardLink(links, 'B', 'A');
  assert.equal(off.linked, false);
  assert.equal(off.links.length, 0);

  const on = toggleCardLink(off.links, 'B', 'A', '2026-12-20T10:00:00.000Z');
  assert.equal(on.linked, true);
  assert.equal(on.links.length, 1);
  assert.equal(on.links[0].a, 'A');
  assert.equal(on.links[0].b, 'B');

  // mergeCardLinks 并集去重保留较早时间
  const merged = mergeCardLinks(
    [{ a: 'A', b: 'B', createdAt: '2026-12-22T00:00:00.000Z' }],
    [
      { a: 'B', b: 'A', createdAt: '2026-12-19T00:00:00.000Z' },
      { a: 'C', b: 'A', createdAt: '2026-12-23T00:00:00.000Z' },
    ],
  );
  assert.equal(merged.length, 2);
  const linkedToA = getLinkedIds(merged, 'A');
  assert.deepEqual(Array.from(linkedToA).sort(), ['B', 'C']);
  assert.equal(merged.find((l) => l.b === 'B')?.createdAt, '2026-12-19T00:00:00.000Z');

  // removeCardLink
  const afterRemove = removeCardLink(merged, 'C', 'A');
  assert.equal(afterRemove.length, 1);
  assert.equal(isCardLinked(afterRemove, 'A', 'C'), false);
});

// ============================================================================
// 2. 分词、停用词、DF 封顶与分权打分硬门槛单测
// ============================================================================

test('v2.6: tokenizeText 支持 Intl.Segmenter 切词、2-gram 降级、停用词过滤与英文/代码术语保留', () => {
  // Intl.Segmenter 中文切词 + 过滤「每个/所有/其它」
  const zhTokens = tokenizeText('注意力机制让每个词去看其它所有词');
  assert.ok(zhTokens.length >= 1);
  assert.ok(zhTokens.includes('注意力') || zhTokens.includes('机制'));
  assert.equal(zhTokens.includes('每个'), false);
  assert.equal(zhTokens.includes('所有'), false);
  assert.equal(zhTokens.includes('其它'), false);

  // 显式停用词被过滤
  const stopTokens = tokenizeText('其实因为可以这个时候学习总结思考方法');
  for (const w of ['其实', '因为', '可以', '这个', '时候', '学习', '总结', '思考', '方法']) {
    assert.equal(CARD_ECHO_STOPWORDS.has(w), true);
    assert.equal(stopTokens.includes(w), false, `停用词 ${w} 不应保留`);
  }

  // disableSegmenter: true 走 2-gram fallback 不抛错且产出合理
  const fallbackTokens = tokenizeText('注意力机制与位置编码', { disableSegmenter: true });
  assert.ok(fallbackTokens.includes('注意'));
  assert.ok(fallbackTokens.includes('机制'));
  assert.ok(fallbackTokens.includes('编码'));

  // 英文/代码术语保留（转小写），纯数字与单字过滤
  const techTokens = tokenizeText('在 2024 年用 FSRS 和 R2 处理 JSON，React 的 useEffect 与 Next.js、RAG、LLM a 我 123');
  for (const expected of ['fsrs', 'r2', 'json', 'useeffect', 'next.js', 'rag', 'llm']) {
    assert.ok(techTokens.includes(expected), `应保留技术词 ${expected}`);
  }
  for (const rejected of ['2024', '123', 'a', '我', 'and', 'the']) {
    assert.equal(techTokens.includes(rejected), false, `应过滤 ${rejected}`);
  }
});

test('v2.6: DF > 35% 动态去噪在 N>=5 时生效，N<5 时不封顶，等于 35% 不超限，IDF 准确', () => {
  // N = 5 语料：词「算法」出现 4 次（4/5 = 0.8 > 0.35）-> overCap；词「稀疏」出现 1 次（0.2 <= 0.35）-> 正常
  const cards5 = [
    mkCard({ id: 'c1', title: '动态规划', core: '算法优化与状态转移方程' }),
    mkCard({ id: 'c2', title: '图论遍历', core: '算法复杂度分析与剪枝' }),
    mkCard({ id: 'c3', title: '排序基础', core: '算法稳定性与空间消耗' }),
    mkCard({ id: 'c4', title: '二分查找', core: '算法边界条件与单调性' }),
    mkCard({ id: 'c5', title: '检索结构', core: '稀疏矩阵压缩存储索引' }),
  ];
  const corpus5 = buildEchoCorpus(cards5);
  assert.equal(corpus5.N, 5);
  assert.equal(isTermOverCap(corpus5, '算法'), true);
  assert.equal(isTermOverCap(corpus5, '稀疏'), false);
  const expectedIdf = Math.log(1 + 5 / 1);
  assert.ok(Math.abs(corpus5.idf('稀疏') - expectedIdf) < 1e-9);

  // N = 4 语料（<5 不启用 DF 封顶）
  const corpus4 = buildEchoCorpus(cards5.slice(0, 4));
  assert.equal(corpus4.N, 4);
  assert.equal(isTermOverCap(corpus4, '算法'), false);

  // 恰好等于 35%（7/20 = 0.35）不算超过
  const cards20 = Array.from({ length: 20 }, (_, idx) =>
    mkCard({
      id: `k${idx}`,
      title: `主题${idx}`,
      core: idx < 7 ? '量子计算纠缠态实验' : `普通条目${idx}独立文本`,
    }),
  );
  const corpus20 = buildEchoCorpus(cards20);
  assert.equal(corpus20.df.get('量子'), 7);
  assert.equal(isTermOverCap(corpus20, '量子'), false);
});

test('v2.6: findCardEcho 分权打分、细粒度标签、宁缺毋滥硬门槛、排除自身、上限 3 与已连置顶', () => {
  // 细粒度标签过滤掉大栏目名
  assert.deepEqual(getFineTags(['编程', '阅读', '英语', '健身', '思考', '其他', '书', 'Gemini', 'X', '演示', '芒格']), ['芒格']);
  for (const broad of ['编程', '阅读', '英语', '健身', '思考', '其他', '书', 'gemini', 'x', '演示']) {
    assert.equal(BROAD_TAGS.has(broad), true);
  }

  const pool = [
    mkCard({
      id: 'c-tag',
      title: '护城河本质',
      core: '结构性竞争优势',
      tags: ['芒格', '编程'],
      created_at: '2026-12-20T10:00:00.000Z',
    }),
    mkCard({
      id: 'c-broad-only',
      title: '完全不相关',
      core: '跑步配速记录',
      tags: ['编程', '阅读'],
      created_at: '2026-12-21T10:00:00.000Z',
    }),
    mkCard({
      id: 'c-tech',
      title: 'useEffect 清理与 FSRS',
      core: 'useEffect 依赖数组与 FSRS 记忆调度',
      tags: [],
      created_at: '2026-12-22T10:00:00.000Z',
    }),
    mkCard({
      id: 'c-one-word',
      title: '孤立卡片',
      core: '只有卷积这一个孤立中文词重合',
      tags: [],
      created_at: '2026-12-23T10:00:00.000Z',
    }),
    mkCard({
      id: 'c-two-words',
      title: '神经网络基础',
      core: '卷积核提取局部纹理特征并配合反向传播更新权重',
      tags: [],
      created_at: '2026-12-24T10:00:00.000Z',
    }),
    mkCard({
      id: 'c-unrelated',
      title: '早餐菜谱',
      core: '燕麦牛奶蓝莓坚果搭配',
      tags: [],
      created_at: '2026-12-25T10:00:00.000Z',
    }),
  ];

  // 1) 共享 1 个细粒度标签即达标，仅共享 BROAD_TAGS 不达标
  const byFineTag = findCardEcho({ id: 'self', title: '新笔记', core: '毫无重叠', tags: ['芒格', '编程'] }, pool, []);
  assert.deepEqual(byFineTag.map((x) => x.card.id), ['c-tag']);
  assert.deepEqual(byFineTag[0].sharedTags, ['芒格']);
  assert.ok(byFineTag[0].score >= 3);

  const byBroadOnly = findCardEcho({ title: '新笔记', core: '毫无重叠', tags: ['编程', '阅读'] }, pool, []);
  assert.deepEqual(byBroadOnly, []);

  // 2) 标题/技术词命中 +2.5
  const byTech = findCardEcho({ title: 'FSRS 与 useEffect 实践', core: '如何避免旧闭包' }, pool, []);
  assert.equal(byTech[0]?.card.id, 'c-tech');
  assert.ok(byTech[0].score >= 5);

  // 3) 仅 1 个中文正文词重合 -> 淘汰（宁缺毋滥）；>=2 个有效中文词且 score >= 3.5 -> 达标
  const oneWord = findCardEcho({ title: '随笔', core: '今天看了一点卷积相关介绍' }, [pool[3]], []);
  assert.deepEqual(oneWord, []);

  const twoWords = findCardEcho(
    { title: '图像识别', core: '利用卷积特征配合反向传播优化权重' },
    pool,
    [],
  );
  assert.equal(twoWords[0]?.card.id, 'c-two-words');
  assert.ok(twoWords[0].score >= 3.5);

  // 4) 排除自身 + 最多返回 3 条
  const manyPool = Array.from({ length: 6 }, (_, i) =>
    mkCard({
      id: `m-${i}`,
      title: `卡片 ${i}`,
      core: `内容 ${i}`,
      tags: ['分布式'],
      created_at: `2026-12-2${i}T10:00:00.000Z`,
    }),
  );
  const top3 = findCardEcho({ id: 'm-0', tags: ['分布式'] }, manyPool, []);
  assert.equal(top3.length, 3);
  assert.equal(top3.some((x) => x.card.id === 'm-0'), false);

  // 5) 手动已连置顶（即使内容毫无关联也返回 linked:true 且排最前），解除后不再置顶
  const links = addCardLink([], 'target-1', 'c-unrelated', '2026-12-26T00:00:00.000Z');
  const withPinned = findCardEcho(
    { id: 'target-1', title: 'FSRS 与 useEffect 实践', core: '依赖数组', tags: ['芒格'] },
    pool,
    links,
  );
  assert.equal(withPinned[0]?.card.id, 'c-unrelated');
  assert.equal(withPinned[0]?.linked, true);
  assert.equal(withPinned.length, 3);
  assert.equal(withPinned[1]?.linked, false);

  const afterUnlink = findCardEcho(
    { id: 'target-1', title: 'FSRS 与 useEffect 实践', core: '依赖数组', tags: ['芒格'] },
    pool,
    removeCardLink(links, 'target-1', 'c-unrelated'),
  );
  assert.equal(afterUnlink.some((x) => x.card.id === 'c-unrelated'), false);

  // 6) 无达标且无已连 -> []
  assert.deepEqual(findCardEcho({ title: '空白', core: '毫无交集的句子' }, pool, []), []);
});

// ============================================================================
// 3. timer-bridge 单测
// ============================================================================

test('v2.6: timer-bridge 往返、2 小时 TTL、坏数据/异常存储安全、clear 与格式化', () => {
  assert.equal(TIMER_BRIDGE_KEY, 'compoundos_v2_timer_bridge_v1');
  assert.equal(TIMER_BRIDGE_TTL_MS, 2 * 60 * 60 * 1000);
  assert.equal(PILLAR_FOCUS_LABEL.reading, '阅读');
  assert.equal(PILLAR_FOCUS_LABEL.english, '单词');
  assert.equal(PILLAR_FOCUS_LABEL.coding, '编程');
  assert.equal(formatFocusMinutes(35), '35m');

  const mem = createMemoryStorage();
  const endedAt = 1_760_000_000_000;
  writeTimerBridge({ pillar: 'reading', minutes: 35, endedAt }, mem);

  // 2h 内有效（含边界 == 2h）
  assert.deepEqual(readTimerBridge(endedAt + 60_000, mem), {
    pillar: 'reading',
    minutes: 35,
    endedAt,
  });
  assert.deepEqual(readTimerBridge(endedAt + TIMER_BRIDGE_TTL_MS, mem), {
    pillar: 'reading',
    minutes: 35,
    endedAt,
  });

  // 超过 2h 返回 null
  assert.equal(readTimerBridge(endedAt + TIMER_BRIDGE_TTL_MS + 1, mem), null);

  // 明显未来时间（超过 60s skew）返回 null
  assert.equal(readTimerBridge(endedAt - 120_000, mem), null);

  // clearTimerBridge
  clearTimerBridge(mem);
  assert.equal(readTimerBridge(endedAt + 1000, mem), null);

  // 坏 JSON / 坏字段安全返回 null
  mem.setItem(TIMER_BRIDGE_KEY, '{bad-json');
  assert.equal(readTimerBridge(endedAt, mem), null);
  mem.setItem(TIMER_BRIDGE_KEY, JSON.stringify({ pillar: 'invalid', minutes: 20, endedAt }));
  assert.equal(readTimerBridge(endedAt, mem), null);
  mem.setItem(TIMER_BRIDGE_KEY, JSON.stringify({ pillar: 'coding', minutes: 0, endedAt }));
  assert.equal(readTimerBridge(endedAt, mem), null);

  // 存储抛错绝不抛异常
  const broken = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {
      throw new Error('SecurityError');
    },
  };
  assert.doesNotThrow(() => writeTimerBridge({ pillar: 'coding', minutes: 25, endedAt }, broken));
  assert.equal(readTimerBridge(endedAt, broken), null);
  assert.doesNotThrow(() => clearTimerBridge(broken));
});

// ============================================================================
// 4. 健身弱网待同步纯逻辑单测
// ============================================================================

test('v2.6: fitness-pending 创建本地组、合并列表、分组、删除与本地镜像容错', () => {
  assert.equal(FITNESS_PENDING_STORAGE_KEY, 'compoundos_v2_fitness_pending_v1');

  const serverLog = {
    id: 'srv-1',
    log_date: '2026-12-30',
    split_type: 'chest',
    exercise_name: '平板卧推',
    weight_kg: 60,
    reps: 8,
    sets: 1,
    is_pr: false,
    notes: null,
    created_at: '2026-12-30T10:00:00.000Z',
  };

  const pendingLog = createPendingWorkoutLog(
    { split_type: 'chest', exercise_name: '平板卧推', weight_kg: 62.5, reps: 6, sets: 1 },
    { id: 'local-1', today: '2026-12-30', nowIso: '2026-12-30T10:05:00.000Z' },
  );
  assert.equal(pendingLog.id, 'local-1');
  assert.equal(pendingLog.is_pr, false);
  assert.equal(pendingLog.weight_kg, 62.5);
  assert.equal(pendingLog.reps, 6);

  const merged = mergeTodayLogs([serverLog], [pendingLog]);
  assert.equal(merged.length, 2);
  const grouped = groupTodayLogsByExercise(merged);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0][0], '平板卧推');
  assert.deepEqual(grouped[0][1].map((l) => l.id), ['srv-1', 'local-1']);

  const entries = [
    {
      log: pendingLog,
      input: { split_type: 'chest', exercise_name: '平板卧推', weight_kg: 62.5, reps: 6, sets: 1 },
      idempotencyKey: 'idem-1',
    },
  ];
  const mem = createMemoryStorage();
  writePendingWorkoutEntries(entries, mem);
  assert.equal(readPendingWorkoutEntries(mem).length, 1);

  const afterRemove = removePendingWorkoutEntry(entries, 'local-1');
  assert.equal(afterRemove.length, 0);
  // 原 serverLog 未受影响
  assert.equal(mergeTodayLogs([serverLog], []).length, 1);
});

// ============================================================================
// 5. 结构化服务端错误日志单测
// ============================================================================

test('v2.6: redactErrorMessage 严格脱敏与截断，logApiError 输出单行 JSON 写 stderr', () => {
  const dirty = new Error(
    'Upstream failed with Bearer secretToken123 sk-proj-abc12345 AIzaSyD1234567890 ghp_abcdef123456 eyJhbGciOiJIUzI1NiJ9.payload.sig cookie: sid=xyz; authorization: Basic 123 pin=1234 password=hunter2\nsecond line',
  );
  const clean = redactErrorMessage(dirty);
  assert.equal(clean.includes('\n'), false);
  assert.equal(clean.includes('secretToken123'), false);
  assert.equal(clean.includes('sk-proj-abc12345'), false);
  assert.equal(clean.includes('AIzaSyD1234567890'), false);
  assert.equal(clean.includes('ghp_abcdef123456'), false);
  assert.equal(clean.includes('eyJhbGciOiJIUzI1NiJ9'), false);
  assert.equal(clean.includes('sid=xyz'), false);
  assert.equal(clean.includes('pin=1234'), false);
  assert.equal(clean.includes('hunter2'), false);
  assert.ok(clean.includes('[redacted]'));

  // 超长文本截断到 ≤200 字
  const longMsg = redactErrorMessage('a'.repeat(350));
  assert.equal(longMsg.length, 200);

  // 恶意 getter 抛错也不让 redactErrorMessage / logApiError 崩溃
  const hostile = {
    get message() {
      throw new Error('boom');
    },
  };
  assert.doesNotThrow(() => redactErrorMessage(hostile));

  // logApiError 捕获 console.error 验证单行 JSON 结构
  const captured = [];
  const origError = console.error;
  console.error = (...args) => captured.push(args.join(' '));
  let returned = '';
  try {
    returned = logApiError({
      route: 'GET /api/output/cards',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: new Error('DB fail Bearer topsecret123 cookie=abc123'),
    });
  } finally {
    console.error = origError;
  }

  assert.equal(captured.length, 1);
  assert.equal(captured[0], returned);
  assert.equal(returned.includes('\n'), false);
  assert.equal(returned.includes('topsecret123'), false);
  assert.equal(returned.includes('abc123'), false);

  const parsed = JSON.parse(returned);
  assert.equal(parsed.level, 'error');
  assert.equal(parsed.route, 'GET /api/output/cards');
  assert.equal(parsed.status, 500);
  assert.equal(parsed.code, 'INTERNAL_ERROR');
  assert.ok(typeof parsed.ts === 'string' && Number.isFinite(Date.parse(parsed.ts)));
  assert.ok(typeof parsed.message === 'string' && parsed.message.includes('[redacted]'));
});

// ============================================================================
// 6. 源码守卫：关联回声、静音计时衔接、健身弱网队列、结构化日志与红线
// ============================================================================

test('v2.6 守卫: 模块结构、API 路由、UI 接线、无硬编码色值、单文件 ≤1200 行与红线', () => {
  // 1) card-echo.ts 守卫
  const cardEchoSrc = read('src/lib/v2/card-echo.ts');
  assert.match(cardEchoSrc, /Intl\.Segmenter/);
  assert.match(cardEchoSrc, /CARD_ECHO_DF_THRESHOLD\s*=\s*0\.35/);
  assert.match(cardEchoSrc, /CARD_ECHO_STOPWORDS/);
  assert.match(cardEchoSrc, /export function findCardEcho\b/);
  assert.match(cardEchoSrc, /s1 < s2/);
  assert.doesNotMatch(cardEchoSrc, /nodejieba|jieba|segmentit/i);

  // 2) /api/output/links 守卫
  const linksRouteSrc = read('src/app/api/output/links/route.ts');
  assert.match(linksRouteSrc, /\brequireAuth\b/);
  assert.match(linksRouteSrc, /CARD_LINKS_SETTING_KEY|card_links_v1/);
  assert.match(linksRouteSrc, /app_settings/);
  assert.match(linksRouteSrc, /\bnormalizeCardLinks\b/);
  assert.match(linksRouteSrc, /daily_logs/);
  assert.match(linksRouteSrc, /\blogApiError\b/);

  // 3) CardEchoSection + OutputView + CardsSection 守卫（单套关联回声，无旧 RelatedCardsList）
  const echoUiSrc = read('src/components/v2/CardEchoSection.tsx');
  assert.ok(echoUiSrc.includes('关联回声'));
  assert.ok(echoUiSrc.includes('连起来'));
  assert.ok(echoUiSrc.includes('已连'));
  assert.match(echoUiSrc, /\bfindCardEcho\b/);
  assert.match(echoUiSrc, /min-h-11/);

  const outputViewSrc = read('src/components/v2/OutputView.tsx');
  const cardsSectionSrc = read('src/components/v2/library/CardsSection.tsx');
  assert.match(outputViewSrc, /\bCardEchoSection\b/);
  assert.match(cardsSectionSrc, /\bCardEchoSection\b/);
  assert.doesNotMatch(outputViewSrc, /\bRelatedCardsList\b/);
  assert.doesNotMatch(outputViewSrc, /\bfindRelatedCards\b/);
  assert.doesNotMatch(cardsSectionSrc, /\bfindRelatedCards\b/);

  // 全站 v2 组件中「关联回声」UI 只在 CardEchoSection.tsx 实现
  const v2Components = walkFiles(path.resolve(process.cwd(), 'src/components/v2'));
  const echoTitleFiles = v2Components
    .filter((f) => fs.readFileSync(f, 'utf8').includes('关联回声'))
    .map((f) => path.relative(process.cwd(), f));
  assert.deepEqual(echoTitleFiles, ['src/components/v2/CardEchoSection.tsx']);

  // 4) timer-bridge + V2App + TimerBridgeCapsule + OutputView 守卫
  const timerBridgeSrc = read('src/lib/v2/timer-bridge.ts');
  assert.match(timerBridgeSrc, /TIMER_BRIDGE_TTL_MS\s*=\s*2 \* 60 \* 60 \* 1000/);
  assert.ok(timerBridgeSrc.includes('compoundos_v2_timer_bridge_v1'));

  const v2AppSrc = read('src/components/v2/V2App.tsx');
  assert.match(v2AppSrc, /\bwriteTimerBridge\b/);
  const onCompletedMatch = v2AppSrc.match(/onCompleted:\s*\([^)]*\)\s*=>\s*\{[\s\S]*?\},/);
  assert.ok(onCompletedMatch, 'V2App 应保留 pomodoro.onCompleted 回调');
  assert.doesNotMatch(onCompletedMatch[0], /setTimerOpen\s*\(\s*true\s*\)/);
  assert.doesNotMatch(onCompletedMatch[0], /window\.confirm|confirm\(|alert\(/);

  const capsuleSrc = read('src/components/v2/TimerBridgeCapsule.tsx');
  assert.ok(capsuleSrc.includes('带入'));
  assert.ok(capsuleSrc.includes('关闭计时提示'));
  assert.match(capsuleSrc, /min-h-11/);
  assert.match(outputViewSrc, /\bTimerBridgeCapsule\b/);

  // 5) FitnessView + demo.ts 弱网队列守卫
  const fitnessSrc = read('src/components/v2/FitnessView.tsx');
  assert.match(fitnessSrc, /res\.code === 'NETWORK' \|\| res\.status === 0/);
  assert.match(fitnessSrc, /\benqueueOfflineWrite\b/);
  assert.ok(fitnessSrc.includes('已存本机，联网后自动同步'));
  assert.ok(fitnessSrc.includes('重试'));
  assert.match(fitnessSrc, /addEventListener\('online'/);
  assert.match(fitnessSrc, /\bv2-skeleton\b/);

  const demoSrc = read('src/lib/v2/demo.ts');
  const demoLogSetIdx = demoSrc.indexOf('export async function demoLogSet');
  assert.ok(demoLogSetIdx >= 0);
  const demoLogSetSnippet = demoSrc.slice(demoLogSetIdx, demoLogSetIdx + 260);
  assert.match(demoLogSetSnippet, /isDemoOffline\(\)/);

  // 6) api-log.ts 与关键 API 路由接入守卫
  const apiLogSrc = read('src/lib/v2/api-log.ts');
  assert.match(apiLogSrc, /export function logApiError\b/);
  assert.match(apiLogSrc, /export function redactErrorMessage\b/);
  for (const routeFile of [
    'src/app/api/output/links/route.ts',
    'src/app/api/output/cards/route.ts',
    'src/app/api/output/analyze/route.ts',
    'src/app/api/output/recall/route.ts',
    'src/app/api/fitness/log/route.ts',
    'src/app/api/fitness/overview/route.ts',
    'src/app/api/settings/route.ts',
    'src/app/api/learning-loop/route.ts',
    'src/app/api/dashboard/route.ts',
    'src/app/api/checkout/route.ts',
    'src/app/api/reading/inbox/route.ts',
    'src/app/api/reading/books/route.ts',
  ]) {
    assert.match(read(routeFile), /\blogApiError\b/, `${routeFile} 应接入 logApiError`);
  }

  // 7) 新增文件零硬编码色值 & 无 confetti/level_up
  for (const rel of [
    'src/lib/v2/card-echo.ts',
    'src/lib/v2/timer-bridge.ts',
    'src/lib/v2/fitness-pending.ts',
    'src/lib/v2/api-log.ts',
    'src/components/v2/useCardLinks.ts',
    'src/components/v2/CardEchoSection.tsx',
    'src/components/v2/TimerBridgeCapsule.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
  }

  // 8) 所有 src/components/v2/** ≤1200 行，OutputView 保留全部 v2.5/v2.4/v2.3 关键字
  for (const absPath of v2Components) {
    const rel = path.relative(process.cwd(), absPath);
    const lines = fs.readFileSync(absPath, 'utf8').split('\n').length;
    assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
  }

  for (const token of [
    'useDraftPersist',
    'DraftRestoreChip',
    'SoftCapsule',
    'enqueueOfflineWrite',
    'useSubmitLock',
    '5_000',
    'AI 暂时忙，内容已先存好 · 稍后可补一句追问',
    '已存本机，联网后自动同步',
    '贴 JSON 结账',
    '多轮拷问',
    '让 AI 递一句',
    '直接存下来',
    '语音口述',
    '深度追问',
    '加入复习排程',
    'Lv.',
    'MotivationSheet',
    'MilestoneBanner',
    'DayReplaySheet',
  ]) {
    assert.ok(outputViewSrc.includes(token), `OutputView.tsx 缺少守卫关键字: ${token}`);
  }
  assert.ok(
    outputViewSrc.indexOf('<MilestoneBanner') > outputViewSrc.indexOf('直接存下来'),
    'MilestoneBanner 必须位于「直接存下来」之后',
  );

  // 9) package.json 红线：8 依赖不变，test 脚本 endsWith v2-4-tactile.test.mjs
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8);
  assert.ok(pkg.scripts.test.includes('scripts/v2-6-card-echo.test.mjs'));
  assert.ok(pkg.scripts.test.trim().endsWith('scripts/v2-4-tactile.test.mjs'));
});
