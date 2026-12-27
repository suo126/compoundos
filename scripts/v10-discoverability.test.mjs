import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  DEFAULT_SUBTABS,
  SUBTAB_STORAGE_KEY,
  isValidSubTab,
  normalizeSavedSubTabs,
  readSavedSubTabs,
  readUrlViewForTab,
  resolveInitialSubTab,
  saveSubTabPreference,
} = await import('../src/lib/subtab-memory.ts');

const {
  computeCodingCompanionBadge,
  computeEnglishLabBadge,
  computeReadingShelfBadge,
  computeReadingTodayBadge,
  computeTodayPillarPreviews,
  computeTodayStatsBadge,
  computeVaultWeeklyBadge,
} = await import('../src/lib/v10-discoverability.ts');

const {
  buildEnglishLabLaunchUrl,
  parseLabVocabJsonOrMarkdown,
} = await import('../src/lib/english-lab.ts');

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => {
      map.set(key, String(val));
    },
  };
}

test('subtab-memory validates allowed sub-tabs per pillar and drops corrupt entries', () => {
  assert.equal(isValidSubTab('today', 'stats'), true);
  assert.equal(isValidSubTab('today', 'mining'), false);
  assert.equal(isValidSubTab('english', 'mining'), true);
  assert.equal(isValidSubTab('coding', 'roadmap'), true);
  assert.equal(isValidSubTab('reading', 'shelf'), true);
  assert.equal(isValidSubTab('fitness', 'report'), true);
  assert.equal(isValidSubTab('vault', 'weekly'), true);
  assert.equal(isValidSubTab('vault', 'invalid'), false);

  const normalized = normalizeSavedSubTabs({
    today: 'stats',
    english: 'mining',
    coding: 'bad_value',
    reading: 123,
    fitness: ' library ',
    vault: 'archive',
  });
  assert.deepEqual(normalized, {
    today: 'stats',
    english: 'mining',
    fitness: 'library',
    vault: 'archive',
  });
  assert.deepEqual(normalizeSavedSubTabs(null), {});
  assert.deepEqual(normalizeSavedSubTabs(['today']), {});
});

test('subtab-memory persists per-pillar choices and prioritizes URL ?view= over localStorage', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(readSavedSubTabs(storage), {});

  saveSubTabPreference('english', 'mining', storage);
  saveSubTabPreference('coding', 'roadmap', storage);
  saveSubTabPreference('vault', 'archive', storage);

  const saved = readSavedSubTabs(storage);
  assert.equal(saved.english, 'mining');
  assert.equal(saved.coding, 'roadmap');
  assert.equal(saved.vault, 'archive');
  assert.ok(storage.getItem(SUBTAB_STORAGE_KEY)?.includes('"english":"mining"'));

  // URL ?view= strictly wins over localStorage
  assert.equal(
    resolveInitialSubTab({ tab: 'english', urlView: 'lab', savedMap: saved }),
    'lab',
  );
  // Invalid URL ?view= falls back to saved preference
  assert.equal(
    resolveInitialSubTab({ tab: 'english', urlView: 'unknown', savedMap: saved }),
    'mining',
  );
  // Missing URL & missing saved falls back to tab default
  assert.equal(
    resolveInitialSubTab({ tab: 'reading', urlView: null, savedMap: saved }),
    DEFAULT_SUBTABS.reading,
  );
});

test('readUrlViewForTab scopes ?view= strictly to matching ?tab= and handles ?date= vault links', () => {
  assert.equal(readUrlViewForTab('?tab=english&view=mining', 'english'), 'mining');
  assert.equal(readUrlViewForTab('?tab=english&view=mining', 'coding'), null);
  assert.equal(readUrlViewForTab('?view=stats', 'today'), 'stats');
  assert.equal(readUrlViewForTab('?view=stats', 'vault'), null);
  assert.equal(readUrlViewForTab('?date=2026-12-27&view=archive', 'vault'), 'archive');
  assert.equal(readUrlViewForTab('?tab=vault&view=weekly', 'vault'), 'weekly');
});

test('v10-discoverability badge calculators return high-signal non-ambiguous badges', () => {
  assert.deepEqual(
    computeTodayStatsBadge({ dueReviewsCount: 4, todayLootCount: 2, todayVotesCount: 5 }),
    { text: '4待复', tone: 'alert' },
  );
  assert.deepEqual(
    computeTodayStatsBadge({ dueReviewsCount: 0, todayLootCount: 3, todayVotesCount: 5 }),
    { text: '3战果', tone: 'mint' },
  );
  assert.deepEqual(
    computeTodayStatsBadge({ dueReviewsCount: 0, todayLootCount: 0, todayVotesCount: 0 }),
    { text: '热力', tone: 'muted' },
  );

  // Reading shelf replaces ambiguous "5/6" with clear units
  assert.deepEqual(
    computeReadingShelfBadge({ booksCount: 5, inboxCount: 6, modelsCount: 6 }),
    { text: '6闪记', tone: 'amber' },
  );
  assert.deepEqual(
    computeReadingShelfBadge({ booksCount: 5, inboxCount: 0, modelsCount: 6 }),
    { text: '5书', tone: 'default' },
  );
  assert.deepEqual(
    computeReadingTodayBadge({ activeBookPercent: 53, hasActiveBook: true, focusCompleted: false }),
    { text: '53%', tone: 'amber' },
  );
  assert.deepEqual(
    computeReadingTodayBadge({ activeBookPercent: 53, hasActiveBook: true, focusCompleted: true }),
    { text: '达标', tone: 'mint' },
  );

  assert.deepEqual(
    computeEnglishLabBadge({ hasLabUrl: true, hasLocalAuth: true }),
    { text: '就绪', tone: 'mint' },
  );
  assert.deepEqual(
    computeEnglishLabBadge({ hasLabUrl: false, hasLocalAuth: false }),
    { text: '待配', tone: 'muted' },
  );

  assert.deepEqual(
    computeCodingCompanionBadge({ modeLabel: '敲项目', hasActiveTopic: true }),
    { text: '敲项目', tone: 'amber' },
  );

  assert.deepEqual(
    computeVaultWeeklyBadge({ weeklyMinutes: 1285 }),
    { text: '21.4h', tone: 'default' },
  );
  assert.deepEqual(
    computeVaultWeeklyBadge({ weeklyMinutes: 45, deltaPct: 18 }),
    { text: '+18%', tone: 'mint' },
  );
  assert.deepEqual(
    computeVaultWeeklyBadge({ weeklyMinutes: 0 }),
    { text: '7日', tone: 'muted' },
  );
});

test('computeTodayPillarPreviews surfaces next-action & hidden item counts across all 4 pillars', () => {
  const previews = computeTodayPillarPreviews(
    {
      pillars: {
        english: { pillar: 'english', focused_minutes: 60, target_minutes: 60, completion_percent: 100, completed: true, logs_count: 2 },
        coding: { pillar: 'coding', focused_minutes: 35, target_minutes: 60, completion_percent: 58, completed: false, logs_count: 1 },
        reading: { pillar: 'reading', focused_minutes: 20, target_minutes: 60, completion_percent: 33, completed: false, logs_count: 1 },
        fitness: { pillar: 'fitness', focused_minutes: 60, target_minutes: 60, completion_percent: 100, completed: true, logs_count: 3 },
      },
      pending_vocab_count: 14,
    },
    {
      pendingVocabCount: 14,
      codingDoneCount: 2,
      codingTotalCount: 6,
      codingMicroNotesCount: 4,
      nextMilestoneTitle: 'Supabase RLS 与幂等写入设计',
      activeBookTitle: '原子习惯',
      activeBookChapter: '第 6 章',
      pendingInboxCount: 6,
      todaySplit: 'chest',
      recommendedSplit: 'back',
      todayFitnessSets: 12,
      supplementsCompletedCount: 1,
    },
  );

  assert.match(previews.english.nextAction, /14 张到期词卡/);
  assert.equal(previews.english.hiddenCountText, '14 词待刷');
  assert.equal(previews.english.hiddenCountTone, 'alert');

  assert.match(previews.coding.nextAction, /Supabase RLS/);
  assert.equal(previews.coding.hiddenCountText, '4 笔记');

  assert.match(previews.reading.nextAction, /原子习惯/);
  assert.equal(previews.reading.hiddenCountText, '6 闪记');

  assert.match(previews.fitness.nextAction, /胸日已练 12 组/);
  assert.equal(previews.fitness.hiddenCountText, '补剂 1/2');
});

test('buildEnglishLabLaunchUrl safely attaches #invite hash without double-# and encodes special/Chinese chars', () => {
  // No invite code -> unchanged clean URL
  assert.equal(
    buildEnglishLabLaunchUrl('https://cet4.example.com/lab', ''),
    'https://cet4.example.com/lab',
  );
  assert.equal(
    buildEnglishLabLaunchUrl('https://cet4.example.com/lab', '   '),
    'https://cet4.example.com/lab',
  );
  assert.equal(
    buildEnglishLabLaunchUrl('https://cet4.example.com/lab', null),
    'https://cet4.example.com/lab',
  );

  // Plain ASCII code
  assert.equal(
    buildEnglishLabLaunchUrl('https://cet4.example.com/lab', 'lab-demo-01'),
    'https://cet4.example.com/lab#invite=lab-demo-01',
  );

  // Existing hash & trailing # replaced cleanly (never produces ##)
  const replacedExisting = buildEnglishLabLaunchUrl(
    'https://cet4.example.com/lab?mode=strict#old-section',
    'demo-code',
  );
  assert.equal(
    replacedExisting,
    'https://cet4.example.com/lab?mode=strict#invite=demo-code',
  );
  assert.equal(replacedExisting.includes('##'), false);

  const replacedTrailingHash = buildEnglishLabLaunchUrl(
    'https://cet4.example.com/lab#',
    'abc',
  );
  assert.equal(replacedTrailingHash, 'https://cet4.example.com/lab#invite=abc');
  assert.equal(replacedTrailingHash.includes('##'), false);

  // Chinese + special URI chars encoded via encodeURIComponent
  const specialCode = '四级 冲刺+a&b=c#d/e';
  const encodedUrl = buildEnglishLabLaunchUrl(
    'https://cet4.example.com/lab',
    specialCode,
  );
  assert.equal(
    encodedUrl,
    `https://cet4.example.com/lab#invite=${encodeURIComponent(specialCode)}`,
  );
  assert.equal(
    decodeURIComponent(encodedUrl.split('#invite=')[1]),
    specialCode,
  );

  // Invalid / unsafe protocols rejected
  assert.equal(buildEnglishLabLaunchUrl('javascript:alert(1)', 'abc'), '');
  assert.equal(buildEnglishLabLaunchUrl('', 'abc'), '');
});

test('ELW compoundos.vocab.import.v1 export contract parses word/meaning/example/phonetic/collocation', () => {
  const elwExport = {
    schema: 'compoundos.vocab.import.v1',
    source: 'cet4-english-lab',
    exportedAt: '2026-12-27T04:00:00.000Z',
    deck: 'cet4',
    cards: [
      {
        deck: 'cet4',
        word: 'ubiquitous',
        phonetic: '/juːˈbɪkwɪtəs/',
        meaning: '无处不在的；普遍存在的',
        collocation: 'become ubiquitous in daily life',
        example: 'Smartphones have become ubiquitous in modern classrooms.',
        sourceUnit: 'Unit 3 · Listening',
      },
      {
        deck: 'cet4',
        word: 'mitigate',
        meaning: '缓解，减轻',
        example: 'Early testing helps mitigate deployment risks.',
      },
      {
        deck: 'cet4',
        word: 'leverage',
        phonetic: '/ˈlevərɪdʒ/',
        meaning: '充分利用；杠杆作用',
        collocation: 'leverage existing systems',
        example: 'We can leverage spaced repetition to retain vocabulary.',
      },
    ],
  };

  const parsed = parseLabVocabJsonOrMarkdown(JSON.stringify(elwExport));
  assert.ok(Array.isArray(parsed));
  assert.equal(parsed.length, 3);

  assert.deepEqual(parsed[0], {
    word: 'ubiquitous',
    phonetic: '/juːˈbɪkwɪtəs/',
    meaning: '无处不在的；普遍存在的（搭配：become ubiquitous in daily life）',
    example: 'Smartphones have become ubiquitous in modern classrooms.',
  });
  assert.deepEqual(parsed[1], {
    word: 'mitigate',
    phonetic: null,
    meaning: '缓解，减轻',
    example: 'Early testing helps mitigate deployment risks.',
  });
  assert.equal(parsed[2].word, 'leverage');
  assert.equal(parsed[2].phonetic, '/ˈlevərɪdʒ/');
  assert.match(parsed[2].meaning ?? '', /搭配：leverage existing systems/);
  assert.equal(
    parsed[2].example,
    'We can leverage spaced repetition to retain vocabulary.',
  );

  // Also verify fenced JSON variant from copy/paste
  const fenced = parseLabVocabJsonOrMarkdown(
    `\`\`\`json\n${JSON.stringify(elwExport, null, 2)}\n\`\`\``,
  );
  assert.equal(fenced?.length, 3);
  assert.equal(fenced?.[1]?.word, 'mitigate');
});
