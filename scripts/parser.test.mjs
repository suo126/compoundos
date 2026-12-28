import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { parseSmartCheckoutText, parseCheckoutText } = await import(
  '../src/lib/parser.ts'
);

test('parses strict Gemini checkout JSON payload cleanly', () => {
  const input = [
    '```json',
    JSON.stringify({
      title: 'React 19 useSyncExternalStore 渲染优化',
      pillar: 'coding',
      takeaways: [
        '订阅器应下沉到叶子节点，避免触发根组件重渲染',
        '服务端快照必须提供稳定的引用',
      ],
      action_scenario: '番茄钟与全局偏好设置订阅',
      review_question: '为什么在根节点直接放 1Hz 计时状态会导致性能退化？',
      loot_summary: '掌握用叶子 Hook 隔离高频时钟更新的工程模式',
      tags: ['React', '性能优化'],
      source_type: 'coding',
      full_notes: '详细笔记内容',
      duration_minutes: 35,
    }),
    '```',
  ].join('\n');

  const res = parseSmartCheckoutText(input, { defaultPillar: 'coding' });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'json');
  assert.equal(res.data.pillar, 'coding');
  assert.equal(res.data.title, 'React 19 useSyncExternalStore 渲染优化');
  assert.equal(res.extractedDurationMinutes, 35);
  assert.equal(res.data.takeaways.length, 2);
});

test('does NOT let an embedded JSON snippet inside coding prose hijack JSON mode', () => {
  const codingProse = [
    '今天排查了 API 响应数据结构不一致的问题，耗费 40 分钟定位根因。',
    '问题出现在 mock 样例里多了一层包裹：',
    '```json',
    '{ "title": "hello world", "id": 123 }',
    '```',
    '- 核心结论：契约校验必须用 Zod strict schema',
    '- 复盘：在测试阶段就应该做端到端断言',
  ].join('\n');

  const res = parseSmartCheckoutText(codingProse, { defaultPillar: 'coding' });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'smart_text');
  assert.equal(res.data.pillar, 'coding');
  assert.equal(res.extractedDurationMinutes, 40);
  assert.notEqual(res.data.title, 'hello world');
});

test('strips Chinese conversational Gemini openers before extracting title', () => {
  const geminiReply = [
    '好的，以下是今天关于 PostgreSQL 索引优化的复盘总结：',
    '',
    '1. 联合索引必须遵守最左前缀原则，过滤性高的列放前面',
    '2. 覆盖索引可以避免回表查询，显著降低 P95 延迟',
    '3. 写入频繁的表要克制冗余二级索引',
  ].join('\n');

  const res = parseSmartCheckoutText(geminiReply, { defaultPillar: 'coding' });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'smart_text');
  assert.ok(!res.data.title.startsWith('好的'));
  assert.ok(res.data.title.includes('联合索引'));
  assert.equal(res.data.takeaways.length, 3);
});

test('extracts duration formats across Chinese minutes, hours, half-hour, and shorthand', () => {
  const cases = [
    ['今天学习30分钟英语，整理了 15 个高频短语', 'english', 30],
    ['完成了 1.5h 的系统架构精读与笔记梳理', 'reading', 90],
    ['睡前做了半小时核心与拉伸恢复', 'fitness', 30],
    ['排查 Next.js 构建告警用了 25m', 'coding', 25],
  ];

  for (const [text, pillar, expectedMinutes] of cases) {
    const res = parseSmartCheckoutText(text, { defaultPillar: pillar });
    assert.equal(res.ok, true, `Expected parse success for: ${text}`);
    assert.equal(
      res.extractedDurationMinutes,
      expectedMinutes,
      `Duration mismatch for: ${text}`,
    );
  }
});

test('preserves balanced Chinese book guillemets in titles and extracts source name', () => {
  const note = '《影响力》第3章：社会认同原理在从众行为与产品设计中的边界条件';
  const res = parseSmartCheckoutText(note, { defaultPillar: 'reading' });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'smart_text');
  assert.ok(
    res.data.title.includes('《影响力》'),
    `Expected title to preserve 《影响力》, got: ${res.data.title}`,
  );
  assert.equal(res.extractedSourceName, '影响力');
  assert.equal(res.extractedChapter, '第3章');
});

test('rejects pure dividers, whitespace, or tag-only junk inputs', () => {
  for (const junk of ['   ', '----', '===', '#react #nextjs', '...']) {
    const res = parseSmartCheckoutText(junk, { defaultPillar: 'thinking' });
    assert.equal(res.ok, false, `Expected rejection for junk input: ${junk}`);
  }
});

test('strict parseCheckoutText rejects non-JSON prose cleanly', () => {
  const res = parseCheckoutText('今天读完了一章《原则》，收获很大');
  assert.equal(res.ok, false);
});

test('P0-07: parses checkout JSON whose full_notes embeds ```sql / ```go fences and trailing commas in code strings', () => {
  const fullNotes = [
    '## PostgreSQL 行锁死锁修复',
    '',
    '```sql',
    'SELECT * FROM orders WHERE id IN (1, 2) ORDER BY id FOR UPDATE;',
    '```',
    '',
    '```go',
    'ids := []int{1, 2,}',
    'cfg := map[string]int{"a": 1,}',
    '```',
  ].join('\n');

  const payload = {
    title: 'PostgreSQL 并发死锁排查与行锁排序',
    pillar: 'coding',
    takeaways: ['按主键升序加锁可消除环形等待'],
    action_scenario: '批量更新订单状态接口',
    review_question: '为什么交叉更新相同主键集合会触发死锁？',
    loot_summary: '掌握 Postgres 死锁定位与排序加锁规避方案',
    tags: ['PostgreSQL', '并发'],
    source_type: 'coding',
    full_notes: fullNotes,
  };

  // 1) Standard ```json fence wrapping JSON containing ```sql and ```go fences + trailing outer comma
  const jsonWithTrailingOuterComma = JSON.stringify(payload, null, 2).replace(
    /\n\}$/,
    ',\n}',
  );
  const fencedInput = [
    '好的，以下是本次编程复盘结账 JSON：',
    '```json',
    jsonWithTrailingOuterComma,
    '```',
    '祝学习顺利！',
  ].join('\n');

  const smartRes = parseSmartCheckoutText(fencedInput, { defaultPillar: 'english' });
  assert.equal(smartRes.ok, true);
  assert.equal(smartRes.mode, 'json');
  assert.equal(smartRes.data.pillar, 'coding');
  assert.equal(smartRes.data.title, payload.title);
  assert.ok(smartRes.data.full_notes.includes('```sql'), 'Embedded ```sql fence must survive intact');
  assert.ok(smartRes.data.full_notes.includes('```go'), 'Embedded ```go fence must survive intact');
  assert.ok(
    smartRes.data.full_notes.includes('ids := []int{1, 2,}'),
    'Valid Go trailing comma inside string must NOT be corrupted',
  );

  // 2) Strict parseCheckoutText also succeeds on the same nested-fence input
  const strictRes = parseCheckoutText(fencedInput, { defaultPillar: 'coding' });
  assert.equal(strictRes.ok, true);
  assert.equal(strictRes.data.full_notes, fullNotes);

  // 3) Unfenced raw JSON containing ```sql must NOT strip backticks inside full_notes
  const rawInput = JSON.stringify(payload);
  const rawRes = parseSmartCheckoutText(rawInput, { defaultPillar: 'english' });
  assert.equal(rawRes.ok, true);
  assert.equal(rawRes.mode, 'json');
  assert.equal(rawRes.data.full_notes, fullNotes);

  // 4) Unescaped literal newlines + standalone inner ``` inside full_notes within ```json fence
  const literalMultilineInput = [
    '```json',
    '{',
    '  "title": "裸换行内嵌代码块恢复测试",',
    '  "pillar": "coding",',
    '  "takeaways": ["字符串感知括号配平可跨越内嵌围栏"],',
    '  "action_scenario": "LLM 输出未转义换行代码复盘",',
    '  "review_question": "为什么非贪婪正则会被内嵌 ``` 提前截断？",',
    '  "loot_summary": "验证裸换行内嵌围栏免疫截断",',
    '  "tags": ["Parser"],',
    '  "source_type": "coding",',
    '  "full_notes": "示例 SQL:',
    '```sql',
    'SELECT 1;',
    '```',
    '结束"',
    '}',
    '```',
  ].join('\n');
  const multilineRes = parseSmartCheckoutText(literalMultilineInput, { defaultPillar: 'english' });
  assert.equal(multilineRes.ok, true);
  assert.equal(multilineRes.mode, 'json');
  assert.equal(multilineRes.data.pillar, 'coding');
  assert.ok(multilineRes.data.full_notes.includes('```sql'));
});
