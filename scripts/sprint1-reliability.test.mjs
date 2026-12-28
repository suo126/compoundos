import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken } = await import('../src/lib/auth.ts');
const { createSubmitLock } = await import('../src/lib/submit-lock.ts');
const { resolveToastTone } = await import('../src/lib/toast-tone.ts');
const { buildMilestoneFeedback, MILESTONE_EVENT_NAME } = await import(
  '../src/lib/milestone-feedback.ts'
);
const {
  evaluateDailyPillars,
  getAppTimeZone,
  toLocalDateString,
} = await import('../src/lib/supabase.ts');
const { getPillarMetricDisplay } = await import('../src/lib/ui-meta.ts');
const { computePillarRingPercent } = await import('../src/lib/today-visuals.ts');
const { computeRatioRingPercent, computeReadingRings } = await import(
  '../src/lib/page-registry.ts'
);
const { extractInlineDurationMinutes } = await import(
  '../src/lib/quick-note-duration.ts'
);
const {
  DEFAULT_DISPLAY_TIMEZONE,
  configureDisplayTimeZone,
  formatDateInTimeZone,
  formatTimeInTimeZone,
  getDisplayTimeZone,
  getTodayDateStringInTimeZone,
  isValidIanaTimeZone,
} = await import('../src/lib/display-timezone.ts');
const { extractOutboxLogDate } = await import(
  '../src/lib/sync-outbox-helpers.ts'
);
const { extractChapterNumberFromLabel } = await import(
  '../src/lib/book-toc.ts'
);
const { suggestNextChapterLabel } = await import(
  '../src/lib/reading-domain.ts'
);

const checkoutRoute = await import('../src/app/api/checkout/route.ts');
const pomodoroRoute = await import('../src/app/api/pomodoro/route.ts');
const dashboardRoute = await import('../src/app/api/dashboard/route.ts');

const ROOT = process.cwd();
const TEST_PIN = 'Sprint1Pin#778899';
const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
const MOCK_SUPABASE_URL = 'https://mock-sprint1.supabase.co';
const MOCK_SERVICE_KEY = 'mock-service-role-key-sprint1-abcdef';

function readSource(relPath) {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

function snapshotEnv(keys) {
  const saved = {};
  for (const k of keys) saved[k] = process.env[k];
  return saved;
}

function restoreEnv(saved) {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function makeAuthHeaders(extra = {}) {
  const { token } = createSessionToken(TEST_PIN);
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// ============================================================================
// 1. P1-01: Synchronous Submit Lock & 6 Forms (+ CheckoutModal) Static Guard
// ============================================================================

test('P1-01: createSubmitLock admits only 1 synchronous concurrent caller and can be reused after release', async () => {
  const lock = createSubmitLock();
  assert.equal(lock.isLocked(), false);

  let entered = 0;
  const run = async () => {
    if (!lock.tryLock()) return false;
    entered += 1;
    await Promise.resolve();
    return true;
  };

  const results = await Promise.all([run(), run(), run(), run(), run()]);
  assert.equal(entered, 1);
  assert.deepEqual(results, [true, false, false, false, false]);
  assert.equal(lock.isLocked(), true);

  // Release makes it reusable immediately
  lock.release();
  assert.equal(lock.isLocked(), false);
  assert.equal(lock.tryLock(), true);
  assert.equal(lock.tryLock(), false);
  lock.release();
  assert.equal(lock.isLocked(), false);
});

test('P1-01: all 6 critical forms and CheckoutModal use synchronous ref/useSubmitLock guards', () => {
  const useSubmitLockSrc = readSource('src/hooks/useSubmitLock.ts');
  assert.ok(
    useSubmitLockSrc.includes('useRef') &&
      useSubmitLockSrc.includes('createSubmitLock') &&
      useSubmitLockSrc.includes('release()'),
    'useSubmitLock must wrap createSubmitLock in useRef and release on unmount',
  );

  const guardedForms = [
    {
      file: 'src/components/TodayActionDock.tsx',
      handler: 'handleQuickSubmit',
    },
    {
      file: 'src/components/fitness/LiftPRLogger.tsx',
      handler: 'handleSubmit',
    },
    {
      file: 'src/components/coding/CodingCompanionCard.tsx',
      handler: 'handleNoteSubmit',
    },
    {
      file: 'src/components/english/VocabImportModal.tsx',
      handler: 'handleSubmit',
    },
    {
      file: 'src/components/tabs/EnglishTab.tsx',
      handler: 'handleQuickLogBbdc',
    },
    {
      file: 'src/components/reading/InsightInbox.tsx',
      handler: 'handlePromoteItems',
    },
    {
      file: 'src/components/CheckoutModal.tsx',
      handler: 'submitCheckout',
    },
  ];

  for (const { file, handler } of guardedForms) {
    const src = readSource(file);
    assert.ok(
      src.includes('useSubmitLock') || src.includes('useRef'),
      `${file} must use useSubmitLock / useRef synchronous lock`,
    );
    assert.ok(
      src.includes('.tryLock()') && src.includes('.release()'),
      `${file} (${handler}) must acquire tryLock() and release() in finally`,
    );
  }

  // EnglishTab handleQuickLogBbdc must reuse single Idempotency-Key per attempt
  const englishTabSrc = readSource('src/components/tabs/EnglishTab.tsx');
  assert.ok(
    englishTabSrc.includes('bbdcIdempRef') &&
      englishTabSrc.includes("'Idempotency-Key': idempotencyKey"),
    'EnglishTab handleQuickLogBbdc must generate Idempotency-Key once per attempt via ref',
  );

  // InsightInbox locks paste / promote / archive and passes Idempotency-Key on checkout
  const inboxSrc = readSource('src/components/reading/InsightInbox.tsx');
  assert.ok(
    inboxSrc.includes('pasteLock.tryLock()') &&
      inboxSrc.includes('promoteLock.tryLock()') &&
      inboxSrc.includes('archiveLock.tryLock()') &&
      inboxSrc.includes("'Idempotency-Key': idempotencyKey"),
    'InsightInbox must guard handleQuickPaste, handlePromoteItems, and handleArchiveSelected with submit locks and Idempotency-Key',
  );
});

// ============================================================================
// 2. P1-03: Semantic Toast Tones (4 Tones & Zero Hardcoded Success)
// ============================================================================

test('P1-03: resolveToastTone resolves explicit > xp > error > success > info accurately', () => {
  // Explicit always wins
  assert.equal(resolveToastTone('网络异常，未能保存', 30, 'warning'), 'warning');
  assert.equal(resolveToastTone('保存成功', 30, 'info'), 'info');
  assert.equal(resolveToastTone('普通提示', undefined, 'error'), 'error');
  assert.equal(resolveToastTone('普通提示', undefined, 'success'), 'success');

  // Positive XP defaults to success
  assert.equal(resolveToastTone('已记录战利品', 30), 'success');
  assert.equal(resolveToastTone('未知文案', 15), 'success');

  // Error semantics
  assert.equal(resolveToastTone('导出 Anki CSV 失败，请稍后重试'), 'error');
  assert.equal(resolveToastTone('网络异常，未能删除词条'), 'error');
  assert.equal(resolveToastTone('参数错误，请核对'), 'error');
  assert.equal(resolveToastTone('未能解析出章节，请检查每行格式'), 'error');
  assert.equal(resolveToastTone('无法连接服务'), 'error');
  assert.equal(resolveToastTone('请先选择书籍或输入书名'), 'error');
  assert.equal(resolveToastTone('请输入有效的背词数量（1 ~ 5000 词）'), 'error');
  assert.equal(resolveToastTone('尚未配置四级刷词网址'), 'error');
  assert.equal(resolveToastTone('复制失败，请检查浏览器剪贴板权限'), 'error');
  assert.equal(resolveToastTone('访问会话已失效，请重新输入 PIN 解锁'), 'error');
  assert.equal(resolveToastTone('冲刺结算未入账，请点击重试'), 'error');
  assert.equal(resolveToastTone('已保存，但部分通道失败'), 'error');

  // Success semantics
  assert.equal(resolveToastTone('已保存复利卡片'), 'success');
  assert.equal(resolveToastTone('操作成功'), 'success');
  assert.equal(resolveToastTone('已复制复利卡片 Markdown'), 'success');
  assert.equal(resolveToastTone('本周 If-Then 行为承诺已履约！'), 'success');

  // Info fallback
  assert.equal(resolveToastTone('剪贴板暂无文本内容'), 'info');
  assert.equal(resolveToastTone('请在输入框内长按或 Ctrl/Cmd+V 粘贴'), 'info');
  assert.equal(resolveToastTone('离线队列已全部清空'), 'info');
  assert.equal(resolveToastTone('所有词条已存在于「四级错词库」中，未重复添加'), 'info');
});

test('P1-03: AppShell handleTabToast never hardcodes success and ToastStack renders all 4 tones with role=alert & data-toast-tone', () => {
  const appShell = readSource('src/components/AppShell.tsx');
  const toastStack = readSource('src/components/ToastStack.tsx');
  const typesSrc = readSource('src/types/compound.ts');

  assert.ok(
    typesSrc.includes("export type ToastTone = 'success' | 'info' | 'warning' | 'error';") &&
      typesSrc.includes('onToast: (msg: string, xp?: number, tone?: ToastTone) => void;'),
    'types/compound.ts must export 4-tone ToastTone and update TabCommonProps.onToast',
  );

  // Extract handleTabToast body and confirm no hardcoded tone: 'success'
  const handleTabMatch = appShell.match(
    /const handleTabToast = useCallback\(([\s\S]*?)\[pushToast\],?\s*\);/,
  );
  assert.ok(handleTabMatch, 'AppShell must define handleTabToast');
  assert.equal(
    handleTabMatch[1].includes("tone: 'success'"),
    false,
    'AppShell handleTabToast must NEVER hardcode tone: success',
  );
  assert.ok(
    handleTabMatch[1].includes('tone?: ToastTone'),
    'AppShell handleTabToast must accept optional tone?: ToastTone',
  );

  // ToastStack 4 tones + role=alert + data-toast-tone + dual-theme warning readability
  assert.ok(
    toastStack.includes("tone === 'error'") &&
      toastStack.includes("tone === 'warning'") &&
      toastStack.includes("tone === 'info'") &&
      toastStack.includes("role={tone === 'error' ? 'alert' : 'status'}") &&
      toastStack.includes('data-toast-tone={tone}') &&
      toastStack.includes('bg-tint-amber') &&
      toastStack.includes('dark:bg-[#2a2214]'),
    'ToastStack must visually distinguish all 4 tones, use role=alert for error, set data-toast-tone, and ensure warning readability in both themes',
  );
});

// ============================================================================
// 3. P1-04: Compact WeeklyCommitmentsBar Mounted on TodayTab Action View
// ============================================================================

test('P1-04: TodayTab mounts compact WeeklyCommitmentsBar in action view & full in stats view; compact collapses by default and returns null when empty', () => {
  const todayTab = readSource('src/components/tabs/TodayTab.tsx');
  const barSrc = readSource('src/components/WeeklyCommitmentsBar.tsx');

  // Verify both mounts exist in TodayTab
  const actionPanelStart = todayTab.indexOf('id="today-view-panel-action"');
  const statsPanelStart = todayTab.indexOf('id="today-view-panel-stats"');
  const compactIdx = todayTab.indexOf('<WeeklyCommitmentsBar mode="compact" onToast={onTabToast} />');
  const fullIdx = todayTab.indexOf('<WeeklyCommitmentsBar mode="full" onToast={onTabToast} />');

  assert.ok(actionPanelStart > 0 && statsPanelStart > actionPanelStart);
  assert.ok(
    compactIdx > actionPanelStart && compactIdx < statsPanelStart,
    'TodayTab must mount WeeklyCommitmentsBar mode="compact" inside the action view after header',
  );
  assert.ok(
    fullIdx > statsPanelStart,
    'TodayTab must retain WeeklyCommitmentsBar mode="full" inside the stats view',
  );

  // Verify compact returns null when empty
  assert.ok(
    /if\s*\(\s*mode === 'compact'\s*&&[\s\S]*?return null;/.test(barSrc),
    'WeeklyCommitmentsBar compact mode must return null when there are no commitments',
  );

  // Verify compact default collapsed (expanded defaults false) & ul only inside expanded block
  assert.ok(
    barSrc.includes('const [expanded, setExpanded] = useState(false);') &&
      barSrc.includes('data-weekly-commitments-compact="true"') &&
      barSrc.includes('aria-expanded={expanded}') &&
      barSrc.includes('break-words'),
    'WeeklyCommitmentsBar compact mode must default collapsed with data attribute, aria-expanded, and break-words',
  );

  const compactBlockMatch = barSrc.match(
    /if \(mode === 'compact'\) \{([\s\S]*?)\n  \}\n\n  return \(/,
  );
  assert.ok(compactBlockMatch, 'WeeklyCommitmentsBar must have dedicated compact render branch');
  const compactBlock = compactBlockMatch[1];
  const expandedGuardIdx = compactBlock.indexOf('{expanded && (');
  const ulIdx = compactBlock.indexOf('<ul');
  assert.ok(
    expandedGuardIdx > 0 && ulIdx > expandedGuardIdx,
    'Compact mode must NOT render <ul> list while collapsed',
  );
});

// ============================================================================
// 4. P1-05: Three Milestone Feedback Signals (Grand Slam / Shield / Level Up)
// ============================================================================

test('P1-05: buildMilestoneFeedback maps grand_slam, shield_consumed, and level_up accurately', () => {
  assert.deepEqual(buildMilestoneFeedback(null), []);
  assert.deepEqual(buildMilestoneFeedback({}), []);
  assert.deepEqual(
    buildMilestoneFeedback({
      grand_slam_triggered: false,
      shield_consumed: false,
      level_up: false,
    }),
    [],
  );

  const grandSlamOnly = buildMilestoneFeedback({ grand_slam_triggered: true });
  assert.equal(grandSlamOnly.length, 1);
  assert.equal(grandSlamOnly[0].kind, 'grand_slam');
  assert.ok(grandSlamOnly[0].title.includes('全满贯') && grandSlamOnly[0].title.includes('+50 XP'));

  const shieldOnly = buildMilestoneFeedback({
    shield_consumed: true,
    shield_remaining: 0,
  });
  assert.equal(shieldOnly.length, 1);
  assert.equal(shieldOnly[0].kind, 'shield_consumed');
  assert.ok(shieldOnly[0].title.includes('护盾已消耗') && shieldOnly[0].title.includes('1→0'));

  const levelUpOnly = buildMilestoneFeedback({
    level_up: true,
    previous_level: 2,
    level: 3,
  });
  assert.equal(levelUpOnly.length, 1);
  assert.equal(levelUpOnly[0].kind, 'level_up');
  assert.ok(levelUpOnly[0].title.includes('Lv.2→Lv.3'));

  const allThree = buildMilestoneFeedback({
    grand_slam_triggered: true,
    shield_consumed: true,
    shield_remaining: 0,
    level_up: true,
    previous_level: 1,
    level: 2,
  });
  assert.deepEqual(
    allThree.map((i) => i.kind),
    ['grand_slam', 'shield_consumed', 'level_up'],
  );
});

test('P1-05: POST /api/checkout and POST /api/pomodoro return milestone flags on first write and force false on idempotent replay', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'NOTION_TOKEN',
    'NOTION_DATABASE_ID',
    'GOOGLE_CLIENT_EMAIL',
    'GOOGLE_PRIVATE_KEY',
    'GOOGLE_SHEET_ID',
    'GOOGLE_DOCS_FOLDER_ID',
    'N8N_WEBHOOK_URL',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;
  delete process.env.NOTION_TOKEN;
  delete process.env.NOTION_DATABASE_ID;
  delete process.env.GOOGLE_CLIENT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.GOOGLE_SHEET_ID;
  delete process.env.GOOGLE_DOCS_FOLDER_ID;
  delete process.env.N8N_WEBHOOK_URL;

  const origFetch = globalThis.fetch;
  let pomoRpcCount = 0;

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.includes('/rest/v1/user_stats')) {
      return jsonRes({ id: 1, shield_remaining: 1, total_xp: 180 });
    }
    if (url.includes('/rest/v1/app_settings')) return jsonRes([]);
    if (url.includes('/rest/v1/focus_sessions')) return jsonRes([]);
    if (url.includes('/rest/v1/daily_logs')) return jsonRes([]);

    if (url.includes('/rest/v1/rpc/checkout_log_and_xp_atomic')) {
      // Old total = 240 - 80 = 160 (Lv.1), new total = 240 (Lv.2), shield 1 -> 0, grand_slam = true
      return jsonRes([
        {
          is_duplicate: false,
          log_id: '11111111-1111-4111-8111-111111111111',
          log_date: '2026-12-28',
          pillar: 'coding',
          title: 'Milestone Checkout',
          loot_summary: 'Triggers grand slam + shield + level up',
          xp_earned: 80,
          notion_url: null,
          doc_ref: null,
          raw_payload: {},
          created_at: '2026-12-28T09:00:00.000Z',
          total_xp: 240,
          current_streak: 4,
          best_streak: 5,
          shield_remaining: 0,
          last_perfect_date: '2026-12-28',
          stats_updated_at: '2026-12-28T09:00:00.000Z',
          grand_slam_triggered: true,
          total_xp_awarded: 80,
        },
      ]);
    }

    if (url.includes('/rest/v1/rpc/pomodoro_session_and_xp_atomic')) {
      pomoRpcCount += 1;
      return jsonRes([
        {
          is_duplicate: pomoRpcCount > 1,
          session_id: '22222222-2222-4222-8222-222222222222',
          pillar: 'reading',
          duration_minutes: 25,
          xp_earned: 65,
          created_at: '2026-12-28T09:30:00.000Z',
          total_xp: 250,
          current_streak: 4,
          best_streak: 5,
          shield_remaining: 0,
          last_perfect_date: '2026-12-28',
          stats_updated_at: '2026-12-28T09:30:00.000Z',
          grand_slam_triggered: pomoRpcCount === 1,
          total_xp_awarded: pomoRpcCount === 1 ? 65 : 0,
        },
      ]);
    }

    return jsonRes([]);
  };

  try {
    const idempKey = `sprint1-milestone-${Date.now()}`;
    const checkoutPayload = {
      mode: 'quick_loot',
      pillar: 'coding',
      title: 'Milestone Checkout',
      loot_summary: 'Triggers grand slam + shield + level up',
      log_date: '2026-12-28',
    };

    const cRes1 = await checkoutRoute.POST(
      new NextRequest('https://app.example.com/api/checkout', {
        method: 'POST',
        headers: makeAuthHeaders({ 'Idempotency-Key': idempKey }),
        body: JSON.stringify(checkoutPayload),
      }),
    );
    assert.equal(cRes1.status, 200);
    const cBody1 = await cRes1.json();
    assert.equal(cBody1.grand_slam_triggered, true);
    assert.equal(cBody1.shield_consumed, true);
    assert.equal(cBody1.shield_remaining, 0);
    assert.equal(cBody1.level_up, true);
    assert.equal(cBody1.previous_level, 1);
    assert.equal(cBody1.level, 2);

    // Cached replay MUST zero out milestone triggers
    const cRes2 = await checkoutRoute.POST(
      new NextRequest('https://app.example.com/api/checkout', {
        method: 'POST',
        headers: makeAuthHeaders({ 'Idempotency-Key': idempKey }),
        body: JSON.stringify(checkoutPayload),
      }),
    );
    assert.equal(cRes2.status, 200);
    const cBody2 = await cRes2.json();
    assert.equal(cBody2.grand_slam_triggered, false);
    assert.equal(cBody2.shield_consumed, false);
    assert.equal(cBody2.level_up, false);

    // Pomodoro first call -> triggers all 3; second call (is_duplicate: true) -> all false
    const pomoBody = {
      pillar: 'reading',
      duration_minutes: 25,
      started_at: '2026-12-28T09:05:00.000Z',
      completed_at: '2026-12-28T09:30:00.000Z',
    };
    const pRes1 = await pomodoroRoute.POST(
      new NextRequest('https://app.example.com/api/pomodoro', {
        method: 'POST',
        headers: makeAuthHeaders({ 'Idempotency-Key': `pomo-m-${Date.now()}` }),
        body: JSON.stringify(pomoBody),
      }),
    );
    assert.equal(pRes1.status, 200);
    const pJson1 = await pRes1.json();
    assert.equal(pJson1.grand_slam_triggered, true);
    assert.equal(pJson1.shield_consumed, true);
    assert.equal(pJson1.shield_remaining, 0);
    assert.equal(pJson1.level_up, true);
    assert.equal(pJson1.previous_level, 1);
    assert.equal(pJson1.level, 2);

    const pRes2 = await pomodoroRoute.POST(
      new NextRequest('https://app.example.com/api/pomodoro', {
        method: 'POST',
        headers: makeAuthHeaders({ 'Idempotency-Key': `pomo-m-dup-${Date.now()}` }),
        body: JSON.stringify(pomoBody),
      }),
    );
    assert.equal(pRes2.status, 200);
    const pJson2 = await pRes2.json();
    assert.equal(pJson2.grand_slam_triggered, false);
    assert.equal(pJson2.shield_consumed, false);
    assert.equal(pJson2.level_up, false);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('P1-05: AppShell centralizes milestone feedback via event & direct hooks and respects prefers-reduced-motion', () => {
  const appShell = readSource('src/components/AppShell.tsx');
  const banner = readSource('src/components/MilestoneFeedbackBanner.tsx');

  assert.equal(MILESTONE_EVENT_NAME, 'compoundos:milestone');
  assert.ok(
    appShell.includes('MILESTONE_EVENT_NAME') &&
      appShell.includes('presentMilestoneFeedback') &&
      appShell.includes('<MilestoneFeedbackBanner') &&
      appShell.includes('(prefers-reduced-motion: reduce)'),
    'AppShell must centralize milestone display via compoundos:milestone listener + direct hooks and check prefers-reduced-motion',
  );
  assert.ok(
    banner.includes('role="status"') &&
      banner.includes('aria-live="polite"') &&
      banner.includes('motion-reduce:animate-none') &&
      banner.includes('motion-reduce:transform-none'),
    'MilestoneFeedbackBanner must expose role=status/aria-live and disable animations under prefers-reduced-motion',
  );
});

// ============================================================================
// 5. P1-06: Decouple Icebreaker Completion from Real Focus Progress + Thinking Merge
// ============================================================================

test('P1-06: evaluateDailyPillars decouples completed from completion_percent and preserves streak/Grand Slam semantics', () => {
  const targets = { english: 60, coding: 60, reading: 60, fitness: 60 };

  // 0m + 1 reading log -> completed true, icebreaker true, time_goal false, completion_percent 0
  const eval1 = evaluateDailyPillars(targets, {
    minutesByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
    logsCountByPillar: { english: 0, coding: 0, reading: 1, fitness: 0 },
    sessionsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
  });
  assert.equal(eval1.pillars.reading.completed, true);
  assert.equal(eval1.pillars.reading.icebreaker_completed, true);
  assert.equal(eval1.pillars.reading.time_goal_completed, false);
  assert.equal(eval1.pillars.reading.completion_percent, 0);
  assert.equal(eval1.allCompleted, false);
  assert.equal(eval1.overallProgressPercent, 0);

  // 30m + 1 log -> 50%
  const eval2 = evaluateDailyPillars(targets, {
    minutesByPillar: { english: 0, coding: 0, reading: 30, fitness: 0 },
    logsCountByPillar: { english: 0, coding: 0, reading: 1, fitness: 0 },
    sessionsCountByPillar: { english: 0, coding: 0, reading: 1, fitness: 0 },
  });
  assert.equal(eval2.pillars.reading.completed, true);
  assert.equal(eval2.pillars.reading.icebreaker_completed, true);
  assert.equal(eval2.pillars.reading.time_goal_completed, false);
  assert.equal(eval2.pillars.reading.completion_percent, 50);

  // 60m + 1 session -> 100%, time_goal true
  const eval3 = evaluateDailyPillars(targets, {
    minutesByPillar: { english: 60, coding: 0, reading: 60, fitness: 0 },
    logsCountByPillar: { english: 1, coding: 1, reading: 0, fitness: 1 },
    sessionsCountByPillar: { english: 1, coding: 0, reading: 1, fitness: 0 },
  });
  assert.equal(eval3.pillars.reading.completed, true);
  assert.equal(eval3.pillars.reading.icebreaker_completed, false);
  assert.equal(eval3.pillars.reading.time_goal_completed, true);
  assert.equal(eval3.pillars.reading.completion_percent, 100);
  assert.equal(eval3.allCompleted, true);
  // Real mean: (100 + 0 + 100 + 0) / 4 = 50
  assert.equal(eval3.overallProgressPercent, 50);
});

test('P1-06: getPillarMetricDisplay & computeRatioRingPercent never inflate 0m icebreaker to 100%', () => {
  const readingDisplay = getPillarMetricDisplay(
    'reading',
    {
      pillar: 'reading',
      focused_minutes: 0,
      target_minutes: 60,
      completion_percent: 0,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: false,
      logs_count: 1,
    },
    [],
  );
  assert.notEqual(readingDisplay.barPercent, 100);
  assert.equal(readingDisplay.barPercent, 0);
  assert.equal(readingDisplay.primaryValue, '0');
  assert.equal(readingDisplay.primaryUnit, '/60m');
  assert.ok(readingDisplay.secondaryText.includes('已破冰 · 1 项'));

  const fitnessDisplay = getPillarMetricDisplay(
    'fitness',
    {
      pillar: 'fitness',
      focused_minutes: 0,
      target_minutes: 60,
      completion_percent: 0,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: false,
      logs_count: 1,
    },
    [],
  );
  assert.equal(fitnessDisplay.barPercent, 0);
  assert.ok(fitnessDisplay.secondaryText.includes('已破冰'));

  const goalDisplay = getPillarMetricDisplay(
    'reading',
    {
      pillar: 'reading',
      focused_minutes: 60,
      target_minutes: 60,
      completion_percent: 100,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: true,
      logs_count: 1,
    },
    [],
  );
  assert.equal(goalDisplay.barPercent, 100);
  assert.ok(goalDisplay.secondaryText.includes('已达标'));

  assert.equal(computeRatioRingPercent(0, 60, true), 0);
  assert.equal(computeRatioRingPercent(30, 60, true), 50);
  assert.equal(computeRatioRingPercent(60, 60, true), 100);

  const readingRings = computeReadingRings({
    focusedMinutes: 0,
    targetMinutes: 60,
    focusCompleted: true,
    activeBookPercent: 40,
    readingBooksCount: 1,
    inboxCount: 2,
    modelsCount: 3,
  });
  assert.equal(readingRings[0].percent, 0);
});

test('P1-06: computePillarRingPercent and TodayVisuals top 4 rings decouple 0m icebreaker from 100% checkmark', () => {
  assert.equal(
    computePillarRingPercent({
      pillar: 'reading',
      focused_minutes: 0,
      target_minutes: 60,
      completion_percent: 0,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: false,
      logs_count: 1,
    }),
    0,
  );
  assert.equal(
    computePillarRingPercent({
      pillar: 'reading',
      focused_minutes: 30,
      target_minutes: 60,
      completion_percent: 50,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: false,
      logs_count: 1,
    }),
    50,
  );
  assert.equal(
    computePillarRingPercent({
      pillar: 'reading',
      focused_minutes: 60,
      target_minutes: 60,
      completion_percent: 100,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: true,
      logs_count: 1,
    }),
    100,
  );
  // Stale cached payload guard: 0m icebreaker with legacy completion_percent: 100 still yields 0
  assert.equal(
    computePillarRingPercent({
      pillar: 'reading',
      focused_minutes: 0,
      target_minutes: 60,
      completion_percent: 100,
      completed: true,
      logs_count: 1,
    }),
    0,
  );

  const visualsSrc = readSource('src/components/TodayVisuals.tsx');
  assert.ok(
    !visualsSrc.includes('metric.completed'),
    'TodayVisuals must not use metric.completed to render ✓ or full status',
  );
  assert.ok(
    visualsSrc.includes('metric.timeGoalCompleted') &&
      /isTimeGoalCompleted\s*\?\s*\(\s*<Check/.test(visualsSrc),
    'TodayVisuals top 4 rings must render <Check /> only when metric.timeGoalCompleted is true',
  );
  assert.ok(
    visualsSrc.includes('已破冰') &&
      visualsSrc.includes('已达标') &&
      visualsSrc.includes('v13-jelly') &&
      visualsSrc.includes('data-v13-ring-icon'),
    'TodayVisuals must distinguish 已破冰 vs 已达标 while preserving V13 markers',
  );
});

test('P1-06 & P1-08: GET /api/dashboard merges thinking logs into reading icebreaker while preserving thinking breakdown and returns timezone', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'APP_TIMEZONE',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;
  process.env.APP_TIMEZONE = 'America/Los_Angeles';

  const origFetch = globalThis.fetch;
  const todayLa = toLocalDateString(new Date());

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.includes('/rest/v1/app_settings')) return jsonRes([]);
    if (url.includes('/rest/v1/user_stats')) {
      return jsonRes({
        id: 1,
        total_xp: 100,
        current_streak: 1,
        best_streak: 2,
        shield_remaining: 1,
        last_perfect_date: null,
        updated_at: new Date().toISOString(),
      });
    }
    if (url.includes('/rest/v1/focus_sessions')) return jsonRes([]);
    if (url.includes('/rest/v1/daily_logs')) {
      return jsonRes([
        {
          id: '33333333-3333-4333-8333-333333333333',
          log_date: todayLa,
          pillar: 'thinking',
          title: '第一性原理拆解',
          loot_summary: '思维模型卡片',
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          created_at: new Date().toISOString(),
        },
      ]);
    }
    return jsonRes([]);
  };

  try {
    const res = await dashboardRoute.GET(
      new NextRequest('https://app.example.com/api/dashboard', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.timezone, 'America/Los_Angeles');
    assert.equal(body.pillars.reading.completed, true);
    assert.equal(body.pillars.reading.icebreaker_completed, true);
    assert.equal(body.pillars.reading.time_goal_completed, false);
    assert.equal(body.pillars.reading.completion_percent, 0);
    assert.equal(body.pillars.reading.logs_count, 1);

    const todayWeekly = body.weekly_pillar_distribution.find(
      (d) => d.date === body.date,
    );
    assert.ok(todayWeekly);
    assert.equal(todayWeekly.logs_by_pillar.thinking, 1);
    assert.equal(todayWeekly.logs_by_pillar.reading, 1);

    // Also verify supabase.ts applyXpAndCheckGrandSlam merges thinking into reading
    const supabaseSrc = readSource('src/lib/supabase.ts');
    assert.ok(
      supabaseSrc.includes("else if (l.pillar === 'thinking')") &&
        supabaseSrc.includes('logsCountByPillar.reading += 1'),
      'supabase.ts applyXpAndCheckGrandSlam must merge thinking logs into reading',
    );
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// 6. P1-07: Quick-Note Inline Duration Parser & Dismiss Control
// ============================================================================

test('P1-07: extractInlineDurationMinutes accepts genuine durations and rejects distance/capacity/unit false positives', () => {
  // Positive cases
  assert.equal(extractInlineDurationMinutes('专注45m'), 45);
  assert.equal(extractInlineDurationMinutes('45分钟'), 45);
  assert.equal(extractInlineDurationMinutes('1小时30分钟'), 90);
  assert.equal(extractInlineDurationMinutes('1h30m'), 90);
  assert.equal(extractInlineDurationMinutes('1.5h'), 90);
  assert.equal(extractInlineDurationMinutes('一个半小时'), 90);
  assert.equal(extractInlineDurationMinutes('2小时'), 120);
  assert.equal(extractInlineDurationMinutes('30 mins'), 30);
  assert.equal(extractInlineDurationMinutes('45 m'), 45);
  assert.equal(extractInlineDurationMinutes('30 MINUTES'), 30);
  assert.equal(extractInlineDurationMinutes('跑步30分钟'), 30);
  assert.equal(extractInlineDurationMinutes('专注240m'), 240);

  // Negative cases — MUST all be undefined
  const negatives = [
    '跑了500m',
    '跑了200m',
    '游泳100m',
    '徒步150m',
    '内存512M',
    '内存128m',
    '显存16m',
    '容量64m',
    '500MB',
    '500ms',
    '500 mg',
    '500ml',
    '500Mbps',
    '500mAh',
    '500m',
    '500M',
    '241m',
  ];
  for (const sample of negatives) {
    assert.equal(
      extractInlineDurationMinutes(sample),
      undefined,
      `Expected "${sample}" to NOT be parsed as duration minutes`,
    );
  }
});

test('P1-07: TodayActionDock imports quick-note-duration and provides one-click duration dismiss control', () => {
  const dockSrc = readSource('src/components/TodayActionDock.tsx');
  assert.ok(
    dockSrc.includes("from '@/lib/quick-note-duration'") &&
      dockSrc.includes('aria-label="取消自动计入时长"') &&
      dockSrc.includes('data-duration-dismiss'),
    'TodayActionDock must use quick-note-duration and render dismiss button with aria-label and data-duration-dismiss',
  );
  assert.equal(
    dockSrc.includes('function extractInlineDurationMinutes'),
    false,
    'TodayActionDock must not duplicate extractInlineDurationMinutes locally',
  );
});

// ============================================================================
// 7. P1-08: Cross-Midnight / Multi-Timezone Handling & Zero Hardcoded SGT
// ============================================================================

test('P1-08: display-timezone handles LA, London, Tokyo, Singapore across midnight & DST boundaries', () => {
  assert.equal(isValidIanaTimeZone('America/Los_Angeles'), true);
  assert.equal(isValidIanaTimeZone('Invalid/Zone_Name'), false);

  // 2026-12-28T07:30:00Z -> LA still 2026-12-27 23:30 (PST -8), London 2026-12-28 07:30, SGT 15:30, Tokyo 16:30
  const winterCrossMidnight = new Date('2026-12-28T07:30:00Z');
  assert.equal(formatDateInTimeZone(winterCrossMidnight, 'America/Los_Angeles'), '2026-12-27');
  assert.equal(formatTimeInTimeZone(winterCrossMidnight, 'America/Los_Angeles'), '23:30');
  assert.equal(formatDateInTimeZone(winterCrossMidnight, 'Europe/London'), '2026-12-28');
  assert.equal(formatTimeInTimeZone(winterCrossMidnight, 'Europe/London'), '07:30');
  assert.equal(formatDateInTimeZone(winterCrossMidnight, 'Asia/Singapore'), '2026-12-28');
  assert.equal(formatTimeInTimeZone(winterCrossMidnight, 'Asia/Singapore'), '15:30');
  assert.equal(formatDateInTimeZone(winterCrossMidnight, 'Asia/Tokyo'), '2026-12-28');
  assert.equal(formatTimeInTimeZone(winterCrossMidnight, 'Asia/Tokyo'), '16:30');

  // 2026-03-29T00:30:00Z -> UK DST transition day (00:30 GMT before 01:00 spring-forward; 01:30Z -> 02:30 BST)
  const ukDstStart = new Date('2026-03-29T00:30:00Z');
  assert.equal(formatDateInTimeZone(ukDstStart, 'Europe/London'), '2026-03-29');
  assert.equal(formatTimeInTimeZone(ukDstStart, 'Europe/London'), '00:30');
  assert.equal(formatTimeInTimeZone('2026-03-29T01:30:00Z', 'Europe/London'), '02:30');
  assert.equal(formatDateInTimeZone(ukDstStart, 'America/Los_Angeles'), '2026-03-28');
  assert.equal(formatTimeInTimeZone(ukDstStart, 'America/Los_Angeles'), '17:30');
  assert.equal(formatDateInTimeZone(ukDstStart, 'Asia/Tokyo'), '2026-03-29');
  assert.equal(formatTimeInTimeZone(ukDstStart, 'Asia/Tokyo'), '09:30');

  // 2026-03-08T10:30:00Z -> US Pacific DST spring-forward (02:00 PST -> 03:00 PDT at 10:00Z)
  const usDstStart = new Date('2026-03-08T10:30:00Z');
  assert.equal(formatDateInTimeZone(usDstStart, 'America/Los_Angeles'), '2026-03-08');
  assert.equal(formatTimeInTimeZone(usDstStart, 'America/Los_Angeles'), '03:30');
  assert.equal(formatTimeInTimeZone('2026-03-08T09:30:00Z', 'America/Los_Angeles'), '01:30');
  assert.equal(formatDateInTimeZone(usDstStart, 'Europe/London'), '2026-03-08');
  assert.equal(formatTimeInTimeZone(usDstStart, 'Europe/London'), '10:30');
  assert.equal(formatDateInTimeZone(usDstStart, 'Asia/Singapore'), '2026-03-08');
  assert.equal(formatTimeInTimeZone(usDstStart, 'Asia/Singapore'), '18:30');

  // configureDisplayTimeZone + SSR safety (window is undefined in Node)
  configureDisplayTimeZone(null);
  assert.equal(getDisplayTimeZone(), DEFAULT_DISPLAY_TIMEZONE);
  configureDisplayTimeZone('America/Los_Angeles');
  assert.equal(getDisplayTimeZone(), 'America/Los_Angeles');
  assert.equal(getTodayDateStringInTimeZone(winterCrossMidnight), '2026-12-27');
  // Invalid timezone is safely ignored
  configureDisplayTimeZone('Not/A_Zone');
  assert.equal(getDisplayTimeZone(), 'America/Los_Angeles');
  // Reset back to default
  configureDisplayTimeZone(null);
});

test('P1-08: APP_TIMEZONE updates toLocalDateString & extractOutboxLogDate, and frontend files eliminate hardcoded Asia/Singapore', () => {
  const saved = snapshotEnv(['APP_TIMEZONE']);
  try {
    process.env.APP_TIMEZONE = 'America/Los_Angeles';
    assert.equal(getAppTimeZone(), 'America/Los_Angeles');
    assert.equal(toLocalDateString('2026-12-28T07:30:00Z'), '2026-12-27');
    assert.equal(
      extractOutboxLogDate({}, '2026-12-28T07:30:00Z'),
      '2026-12-27',
    );
    // Explicit payload.logDate ALWAYS wins over fallbackIso
    assert.equal(
      extractOutboxLogDate({ logDate: '2026-12-25' }, '2026-12-28T07:30:00Z'),
      '2026-12-25',
    );

    process.env.APP_TIMEZONE = 'Asia/Tokyo';
    assert.equal(toLocalDateString('2026-12-28T15:30:00Z'), '2026-12-29');
    assert.equal(
      extractOutboxLogDate({}, '2026-12-28T15:30:00Z'),
      '2026-12-29',
    );
  } finally {
    restoreEnv(saved);
  }

  // Assert the 3 frontend files (+ push-client.ts) no longer hardcode timeZone: 'Asia/Singapore'
  for (const rel of [
    'src/lib/ui-meta.ts',
    'src/lib/coding-utils.ts',
    'src/lib/reading-domain.ts',
    'src/lib/push-client.ts',
  ]) {
    const src = readSource(rel);
    assert.equal(
      /timeZone:\s*['"]Asia\/Singapore['"]/.test(src),
      false,
      `${rel} must NOT hardcode timeZone: 'Asia/Singapore'`,
    );
  }

  // AppShell configures display timezone from dashboard and computes quick checkin log_date dynamically
  const appShell = readSource('src/components/AppShell.tsx');
  assert.ok(
    appShell.includes('configureDisplayTimeZone(') &&
      appShell.includes('getTodayDateStringInTimeZone('),
    'AppShell must configureDisplayTimeZone from dashboard.timezone and use getTodayDateStringInTimeZone in handleQuickCheckin',
  );
});

// ============================================================================
// 8. Fix #8: Prevent Fake "《影响力》第 261 章" from Page Labels
// ============================================================================

test('P0-18 follow-up: extractChapterNumberFromLabel & suggestNextChapterLabel never turn page labels into fake chapters', () => {
  // Page labels & pure numbers MUST return null / ''
  assert.equal(extractChapterNumberFromLabel('第 261 页'), null);
  assert.equal(extractChapterNumberFromLabel('第 260 页'), null);
  assert.equal(extractChapterNumberFromLabel('261页'), null);
  assert.equal(extractChapterNumberFromLabel('p.261'), null);
  assert.equal(extractChapterNumberFromLabel('P261'), null);
  assert.equal(extractChapterNumberFromLabel('261'), null);

  assert.equal(suggestNextChapterLabel('第 260 页'), '');
  assert.equal(suggestNextChapterLabel('第 261 页'), '');
  assert.equal(suggestNextChapterLabel('p.261'), '');
  assert.equal(suggestNextChapterLabel('260'), '');

  // Real chapter labels still increment cleanly (no regression on P0-18)
  assert.equal(extractChapterNumberFromLabel('第四章'), 4);
  assert.equal(extractChapterNumberFromLabel('Ch 2'), 2);
  assert.equal(extractChapterNumberFromLabel('Chapter 10'), 10);
  assert.equal(suggestNextChapterLabel('第四章'), '第 5 章');
  assert.equal(suggestNextChapterLabel('第 3 章 承诺与一致'), '第 4 章');
  assert.equal(suggestNextChapterLabel('Ch 2'), 'Ch 3');
  assert.equal(suggestNextChapterLabel(''), '第 1 章');

  // BookshelfSection disables +1章速推 and hints +10 页 when label is page-based
  const shelfSrc = readSource('src/components/reading/BookshelfSection.tsx');
  assert.ok(
    shelfSrc.includes('canPushNextChapter') &&
      shelfSrc.includes('data-chapter-push-disabled') &&
      shelfSrc.includes('+10 页'),
    'BookshelfSection must disable +1章速推 when current snapshot is page-based and hint +10 页',
  );
});
