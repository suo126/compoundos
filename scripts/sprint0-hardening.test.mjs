import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  isForbiddenBackupSettingKey,
  restoreRequestSchema,
} = await import('../src/lib/backup-schema.ts');

const {
  extractHistoricalCodingCandidates,
  parseHistoricalCodingText,
} = await import('../src/lib/coding-utils.ts');

const {
  stripJsonCommentsOutsideStrings,
  stripTrailingCommasOutsideStrings,
} = await import('../src/lib/json-extract.ts');

const {
  clearCompoundOsCorruptedCache,
  isChunkLoadError,
  sanitizeBookChaptersRecord,
  sanitizeOutboxItems,
  sanitizeWeeklyCommitments,
} = await import('../src/lib/storage-hygiene.ts');

const { normalizeBookTocMap } = await import('../src/lib/learning-loop-sync.ts');
const { computeMoreMenuPosition } = await import('../src/lib/more-menu-position.ts');
const { createModalStackController } = await import('../src/lib/modal-stack.ts');

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// ============================================================================
// P0-01: migration_v6_reliability_and_security.sql Schema & PostgREST Reload Guard
// ============================================================================

test('P0-01: migration_v6 does not reference non-existent vocab_cards.updated_at and reloads PostgREST schema', () => {
  const v2Sql = readRepoFile('supabase/migration_v2.sql');
  const v6Sql = readRepoFile('supabase/migration_v6_reliability_and_security.sql');

  // Confirm vocab_cards in v2 has created_at and no updated_at
  const vocabBlockMatch = v2Sql.match(
    /CREATE TABLE IF NOT EXISTS public\.vocab_cards\s*\(([\s\S]*?)\);/i,
  );
  assert.ok(vocabBlockMatch, 'migration_v2.sql should define public.vocab_cards');
  assert.match(vocabBlockMatch[1], /\bcreated_at\b/i);
  assert.equal(/\bupdated_at\b/i.test(vocabBlockMatch[1]), false);

  // Confirm v6 deduplication uses created_at + ctid, NEVER a.updated_at / b.updated_at
  const dedupBlockMatch = v6Sql.match(
    /DELETE FROM public\.vocab_cards[\s\S]*?;/i,
  );
  assert.ok(dedupBlockMatch, 'migration_v6 should contain vocab_cards dedup query');
  assert.equal(
    /\b[ab]\.updated_at\b/i.test(dedupBlockMatch[0]),
    false,
    'vocab_cards dedup MUST NOT reference non-existent updated_at column',
  );
  assert.match(dedupBlockMatch[0], /\ba\.created_at\s*<\s*b\.created_at\b/i);
  assert.match(dedupBlockMatch[0], /\ba\.ctid\s*<\s*b\.ctid\b/i);

  // Confirm v6 finishes with PostgREST schema reload notification
  assert.match(
    v6Sql.trimEnd(),
    /NOTIFY\s+pgrst\s*,\s*'reload schema'\s*;$/i,
    'migration_v6 must end with NOTIFY pgrst, reload schema;',
  );
});

// ============================================================================
// P0-02 & P1-36: backup-schema.ts Full 12-Table DDL Alignment & Auth Key Blocking
// ============================================================================

test('P0-02: restoreRequestSchema aligns with all 12 SQL tables with zero field loss', () => {
  const fullPayload = {
    dry_run: false,
    data: {
      app_settings: [
        { key: 'english_site_url', value: 'https://www.economist.com', updated_at: '2026-12-27T00:00:00Z' },
        { key: 'daily_targets_json', value: '{"english":60,"coding":60,"reading":60,"fitness":60}' },
      ],
      user_stats: [
        {
          id: 1,
          total_xp: 1200,
          current_streak: 5,
          best_streak: 10,
          shield_remaining: 1,
          last_perfect_date: null,
        },
      ],
      daily_logs: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          log_date: '2026-12-27',
          pillar: 'reading',
          title: 'DDIA Notes',
          loot_summary: 'Null raw_payload allowed',
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          raw_payload: null,
        },
      ],
      focus_sessions: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          pillar: 'coding',
          duration_minutes: 45,
          xp_earned: 15,
        },
      ],
      vocab_queue: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          word: 'bolster',
          note: '加强',
          practiced: false,
        },
      ],
      vocab_cards: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          deck: 'cet4',
          word: 'mitigate',
          phonetic: '/ˈmɪtɪɡeɪt/',
          meaning: null,
          example: null,
          stage: 0,
          next_review_date: '2026-12-27',
        },
      ],
      coding_milestones: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          sort_order: 2,
          phase: 'Phase 2',
          title: 'RLS & Auth',
          description: 'Service role only',
          status: 'done',
          completed_at: '2026-12-27T10:00:00Z',
          key_takeaway: 'Never trust client Host header',
          notion_url: 'https://www.notion.so/rls-notes',
          source_url: 'https://supabase.com/docs/guides/auth/row-level-security',
        },
      ],
      books: [
        {
          id: '66666666-6666-4666-8666-666666666666',
          title: 'Designing Data-Intensive Applications',
          author: 'Martin Kleppmann',
          category: 'Systems',
          total_pages: 616,
          current_page: 120,
          status: 'reading',
          toc_json: [
            { index: 1, title: 'Ch 1 Reliable Systems', startPage: 3, endPage: 26 },
          ],
        },
      ],
      reading_inbox: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          source_type: 'idea',
          source_title: null,
          content: 'Compound interest applies to structured knowledge.',
          processed: true,
        },
      ],
      workout_logs: [
        {
          id: '88888888-8888-4888-8888-888888888888',
          log_date: '2026-12-27',
          split_type: 'legs',
          exercise_name: 'Squat',
          weight_kg: 100,
          reps: 0,
          sets: 1,
          is_pr: false,
          notes: null,
        },
      ],
      fitness_daily: [
        {
          log_date: '2026-12-27',
          bodyweight_kg: 71.2,
          protein_taken: true,
          creatine_taken: false,
          split_type: 'legs',
          supplement_bonus_awarded: false,
        },
      ],
      weekly_commitments: [
        {
          id: '99999999-9999-4999-8999-999999999999',
          week_key: '2026-W52',
          pillar: 'reading',
          trigger_if: 'Before sleep',
          action_then: 'Read 10 pages',
          completed: false,
          completed_at: null,
        },
      ],
    },
  };

  const parsed = restoreRequestSchema.safeParse(fullPayload);
  assert.equal(parsed.success, true, `Expected full 12-table restore to pass: ${JSON.stringify(parsed.error?.issues)}`);
  assert.equal(parsed.data.data.daily_logs?.[0]?.raw_payload, null);
  assert.equal(parsed.data.data.vocab_cards?.[0]?.meaning, null);
  assert.equal(parsed.data.data.coding_milestones?.[0]?.key_takeaway, 'Never trust client Host header');
  assert.equal(parsed.data.data.coding_milestones?.[0]?.notion_url, 'https://www.notion.so/rls-notes');
  assert.equal(parsed.data.data.books?.[0]?.toc_json?.length, 1);
  assert.equal(parsed.data.data.reading_inbox?.[0]?.content, 'Compound interest applies to structured knowledge.');
  assert.equal(parsed.data.data.reading_inbox?.[0]?.processed, true);
  assert.equal(parsed.data.data.workout_logs?.[0]?.reps, 0);
});

test('P1-36: backup-schema blocks auth_session_version, auth_* prefixes, and javascript: english_site_url', () => {
  assert.equal(isForbiddenBackupSettingKey('auth_session_version'), true);
  assert.equal(isForbiddenBackupSettingKey('auth_pin_rl:abc'), true);
  assert.equal(isForbiddenBackupSettingKey('auth_future_key'), true);
  assert.equal(isForbiddenBackupSettingKey('__proto__'), true);
  assert.equal(isForbiddenBackupSettingKey('english_site_url'), false);

  const authOverwrite = restoreRequestSchema.safeParse({
    dry_run: true,
    data: {
      app_settings: [{ key: 'auth_session_version', value: '1' }],
    },
  });
  assert.equal(authOverwrite.success, false);

  const xssSetting = restoreRequestSchema.safeParse({
    dry_run: true,
    data: {
      app_settings: [{ key: 'english_site_url', value: 'javascript:alert(1)' }],
    },
  });
  assert.equal(xssSetting.success, false);
});

test('P1-36: lock workbench clears cache/sessionStorage and unmounts workspace DOM while requiresPin is true', () => {
  const appShellSrc = readRepoFile('src/components/AppShell.tsx');
  const settingsSrc = readRepoFile('src/components/SettingsModal.tsx');

  // AppShell must gate main workspace render on !requiresPin
  assert.match(appShellSrc, /\{effectiveDashboard\s*&&\s*!requiresPin\s*&&\s*\(/);
  // Lock handler must wipe API cache (sessionStorage snapshots), lab auth, and in-memory dashboard
  assert.match(appShellSrc, /purgeSensitiveClientStateAndLock[\s\S]*?clearApiCache\(\)[\s\S]*?setDashboard\(null\)/);
  // SettingsModal handleLockWorkbench must also call clearApiCache()
  assert.match(settingsSrc, /handleLockWorkbench[\s\S]*?clearApiCache\(\)/);
  // SettingsModal backup import must validate client_english_site_url with sanitizeOptionalHttpUrl
  assert.match(settingsSrc, /sanitizeOptionalHttpUrl\(rawClientEnglishUrl\)/);
});

// ============================================================================
// P0-04: Offline Dynamic Chunk Error Isolation, Idle Warmup & SW Precache
// ============================================================================

test('P0-04: isChunkLoadError detects Webpack/Next dynamic chunk errors and all dynamic modals use ModalErrorBoundary', () => {
  const chunkErr = new Error('Loading chunk 4231 failed.');
  chunkErr.name = 'ChunkLoadError';
  assert.equal(isChunkLoadError(chunkErr), true);
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /_next/static/chunks/1.js')), true);
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new Error('Regular TypeError')), false);

  const appShellSrc = readRepoFile('src/components/AppShell.tsx');
  // Keep dynamic imports (no initial bundle bloat) + idle warmup + ModalErrorBoundary around all 4 modals
  assert.match(appShellSrc, /const PomodoroTimer = dynamic\(loadPomodoroTimer/);
  assert.match(appShellSrc, /warmCriticalModalChunks/);
  assert.match(appShellSrc, /<ModalErrorBoundary[\s\S]*?<PomodoroTimer/);
  assert.match(appShellSrc, /<ModalErrorBoundary[\s\S]*?<CheckoutModal/);
  assert.match(appShellSrc, /<ModalErrorBoundary[\s\S]*?<SettingsModal/);
  assert.match(appShellSrc, /<ModalErrorBoundary[\s\S]*?<PinGate/);

  // Tab dynamic modals also isolated
  for (const tabFile of [
    'src/components/tabs/CodingTab.tsx',
    'src/components/tabs/EnglishTab.tsx',
    'src/components/tabs/ReadingTab.tsx',
  ]) {
    const src = readRepoFile(tabFile);
    assert.match(src, /<ModalErrorBoundary/, `${tabFile} must wrap dynamic modals in ModalErrorBoundary`);
  }

  // Service worker precaches /_next/static/* assets discovered from '/'
  const swSrc = readRepoFile('public/sw.js');
  assert.match(swSrc, /\/_next\/static\//);
  assert.match(swSrc, /Promise\.allSettled/);

  // Regression: the asset discovery regex must use a real whitespace class (\s).
  // A double-escaped [\\s] also excludes the letter "s", truncating every
  // /_next/static/chunks/... path mid-word so nothing is ever precached.
  const reMatch = swSrc.match(/const assetRe = (\/.*\/g);/);
  assert.ok(reMatch, 'assetRe literal must exist in public/sw.js');
  const assetRe = new Function(`return ${reMatch[1]}`)();
  const sampleHtml =
    '<script src="/_next/static/chunks/main-app-a1b2.js"></script><link href="/_next/static/css/app-9.css">';
  const firstMatch = assetRe.exec(sampleHtml)?.[0];
  assert.equal(firstMatch, '/_next/static/chunks/main-app-a1b2.js');
});

// ============================================================================
// P0-05: Malformed localStorage [null] Sanitization & ErrorBoundary Self-Heal
// ============================================================================

test('P0-05: storage-hygiene sanitizers survive [null] / corrupt objects and clearCompoundOsCorruptedCache only clears app keys', () => {
  const commitmentsRes = sanitizeWeeklyCommitments([
    null,
    undefined,
    42,
    {},
    { id: 'c1', trigger_if: 'Evening', action_then: 'Read 10m', completed: true, pillar: 'reading' },
    { id: 'c1', trigger_if: 'Dup', action_then: 'Dup', completed: false, pillar: 'reading' },
  ]);
  assert.equal(commitmentsRes.dirty, true);
  assert.equal(commitmentsRes.items.length, 1);
  assert.equal(commitmentsRes.items[0].id, 'c1');
  assert.equal(commitmentsRes.items[0].completed, true);

  const outboxRes = sanitizeOutboxItems([
    null,
    'corrupt',
    { id: 'no-url', method: 'POST', body: {} },
    {
      id: 'o1',
      idempotencyKey: 'k1',
      url: '/api/checkout',
      method: 'POST',
      body: { title: 'Test' },
      label: 'Test',
      createdAt: 1000,
      attempts: 1,
    },
  ]);
  assert.equal(outboxRes.dirty, true);
  assert.equal(outboxRes.items.length, 1);
  assert.equal(outboxRes.items[0].id, 'o1');

  assert.deepEqual(sanitizeBookChaptersRecord([null]).map, {});
  assert.deepEqual(sanitizeBookChaptersRecord({ b1: null }).map, {});

  const cleanToc = normalizeBookTocMap({
    ddia: [null, 'bad', { index: 1, title: 'Ch 1 Reliable Systems' }],
  });
  assert.equal(cleanToc.ddia?.length, 1);
  assert.equal(cleanToc.ddia?.[0]?.title, 'Ch 1 Reliable Systems');

  const createMapStorage = (entries) => {
    const m = new Map(entries);
    return {
      get length() {
        return m.size;
      },
      key: (i) => Array.from(m.keys())[i] ?? null,
      removeItem: (k) => m.delete(k),
      has: (k) => m.has(k),
    };
  };
  const ls = createMapStorage([
    ['compoundos_weekly_commitments_local_v1', '[null]'],
    ['compoundos-theme', 'dark'],
    ['other_app_key', 'preserve'],
  ]);
  const ss = createMapStorage([
    ['compoundos_cache_v1:/api/dashboard', '{}'],
    ['other_session_key', 'preserve'],
  ]);

  const removedCount = clearCompoundOsCorruptedCache({ localStorage: ls, sessionStorage: ss });
  assert.ok(removedCount >= 3);
  assert.equal(ls.has('compoundos_weekly_commitments_local_v1'), false);
  assert.equal(ls.has('other_app_key'), true);
  assert.equal(ss.has('compoundos_cache_v1:/api/dashboard'), false);
  assert.equal(ss.has('other_session_key'), true);

  // Error boundaries expose self-heal button
  assert.match(readRepoFile('src/app/error.tsx'), /清理损坏本地缓存/);
  assert.match(readRepoFile('src/app/global-error.tsx'), /清理损坏本地缓存/);
  assert.match(readRepoFile('src/components/TabErrorBoundary.tsx'), /清理损坏本地缓存/);
});

// ============================================================================
// P0-06: Sanitized wrangler.example.jsonc & Dashboard-First Sidebar Gating
// ============================================================================

test('P0-06: wrangler.example.jsonc is sanitized valid JSONC and AppShell gates sidebar until dashboard loads', () => {
  const exampleRaw = readRepoFile('wrangler.example.jsonc');

  // Must not leak personal domain or personal Supabase ref
  assert.equal(exampleRaw.includes('suobai.dpdns.org'), false);
  assert.equal(exampleRaw.includes('nhsrtggzrkljrpknkwdk'), false);
  assert.match(exampleRaw, /APP_ACCESS_PIN/);
  assert.match(exampleRaw, /APP_SESSION_SECRET/);
  assert.match(exampleRaw, /ALLOW_PUBLIC_UNAUTHENTICATED/);

  // Strip JSONC comments and trailing commas -> must parse as valid JSON
  const parsed = JSON.parse(
    stripTrailingCommasOutsideStrings(stripJsonCommentsOutsideStrings(exampleRaw)),
  );
  assert.equal(parsed.name, 'compoundos');
  assert.equal(parsed.vars?.SUPABASE_URL, 'https://your-project-ref.supabase.co');

  const appShellSrc = readRepoFile('src/components/AppShell.tsx');
  assert.match(
    appShellSrc,
    /useSidebarContext\(\{\s*enabled:\s*!requiresPin\s*&&\s*dashboard\s*!==\s*null/,
    'useSidebarContext must wait until dashboard succeeds before firing concurrent requests',
  );
  assert.match(
    appShellSrc,
    /useCodingCompanionStore\(\{\s*enabled:\s*!requiresPin\s*&&\s*dashboard\s*!==\s*null/,
    'useCodingCompanionStore must wait until dashboard succeeds before firing /api/learning-loop',
  );
  assert.match(appShellSrc, /APP_ACCESS_PIN/);
  assert.match(appShellSrc, /APP_SESSION_SECRET/);
  assert.match(appShellSrc, /ALLOW_PUBLIC_UNAUTHENTICATED=true/);
  assert.match(appShellSrc, /wrangler\.example\.jsonc/);
});

// ============================================================================
// P0-07: Coding History Batch Parser Immune to Nested Code Fences & Code Commas
// ============================================================================

test('P0-07: extractHistoricalCodingCandidates & parseHistoricalCodingText handle nested ```sql / ```go blocks and Go trailing commas', () => {
  const batchItems = [
    {
      lesson_title: 'PostgreSQL 联合索引与回表优化',
      takeaways: ['覆盖索引可消除回表'],
      action_scenario: '高频分页列表查询',
      review_question: 'Index-Only Scan 的前提是什么？',
      loot_summary: '掌握覆盖索引与 Visibility Map 原理',
      tags: ['PostgreSQL', 'SQL'],
      full_notes: '## SQL 示例\n\n```sql\nCREATE INDEX idx_orders_user ON orders (user_id) INCLUDE (status);\n```\n\n结束。',
    },
    {
      lesson_title: 'Go Slice 扩容与安全并发',
      takeaways: ['共享底层数组时 append 可能覆盖并发切片'],
      action_scenario: '批量并发汇聚结果集',
      review_question: '为什么三索引切片 s[a:b:b] 可以防止写入溢出？',
      loot_summary: '理解 Go Slice cap 边界与安全拷贝',
      tags: ['Go', '并发'],
      full_notes: '```go\nnums := []int{1, 2, 3,}\nfmt.Println(nums)\n```',
    },
  ];

  // Add outer JSON trailing comma while preserving Go's `[]int{1, 2, 3,}` inside full_notes
  const jsonWithOuterTrailingComma = JSON.stringify(batchItems, null, 2).replace(
    /\n\]$/,
    ',\n]',
  );

  const aiReply = [
    '已为你提炼 2 节历史编程课：',
    '```json',
    jsonWithOuterTrailingComma,
    '```',
  ].join('\n');

  const extracted = extractHistoricalCodingCandidates(aiReply);
  assert.equal(extracted.ok, true, `Expected extraction to succeed: ${extracted.ok ? '' : extracted.error}`);
  assert.equal(extracted.candidates.length, 2);

  const parsed = parseHistoricalCodingText(aiReply);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.items.length, 2);
  assert.ok(parsed.items[0].full_notes.includes('```sql'));
  assert.ok(parsed.items[1].full_notes.includes('```go'));
  assert.ok(
    parsed.items[1].full_notes.includes('nums := []int{1, 2, 3,}'),
    'String-aware trailing comma stripper must preserve valid Go trailing commas inside full_notes',
  );
});

// ============================================================================
// P0-16: MoreMenu Portal & Viewport-Clamped Dynamic Positioning
// ============================================================================

test('P0-16: computeMoreMenuPosition prevents viewport overflow on 375px mobile & flips above near bottom', () => {
  // 1) Coding Hero trigger at desktop: opens cleanly below trigger
  const desktopPos = computeMoreMenuPosition({
    triggerRect: { top: 120, bottom: 156, left: 480, right: 560, width: 80, height: 36 },
    menuWidth: 220,
    menuHeight: 180,
    viewportWidth: 1440,
    viewportHeight: 900,
    menuAlign: 'right',
  });
  assert.equal(desktopPos.placement, 'bottom');
  assert.equal(desktopPos.top, 162);
  assert.equal(desktopPos.left, 340);

  // 2) 375px mobile where right-aligned menu would otherwise overflow left (left: -8px)
  const mobileClamp = computeMoreMenuPosition({
    triggerRect: { top: 110, bottom: 150, left: 160, right: 208, width: 48, height: 40 },
    menuWidth: 216,
    menuHeight: 160,
    viewportWidth: 375,
    viewportHeight: 667,
    menuAlign: 'right',
  });
  assert.ok(mobileClamp.left >= 8, `Menu left must stay >= 8px on 375px viewport, got ${mobileClamp.left}`);

  // 3) Trigger near bottom flips upward to placement='top'
  const bottomFlip = computeMoreMenuPosition({
    triggerRect: { top: 610, bottom: 650, left: 200, right: 280, width: 80, height: 40 },
    menuWidth: 216,
    menuHeight: 180,
    viewportWidth: 390,
    viewportHeight: 680,
    menuAlign: 'right',
  });
  assert.equal(bottomFlip.placement, 'top');
  assert.ok(bottomFlip.top < 610);

  // Structural guard: MoreMenu uses createPortal to document.body and checks menuRef on pointerdown
  const moreMenuSrc = readRepoFile('src/components/ui/MoreMenu.tsx');
  assert.match(moreMenuSrc, /createPortal\(menuPanel,\s*document\.body\)/);
  assert.match(moreMenuSrc, /menuRef\.current\?\.contains\(target\)/);
  assert.match(moreMenuSrc, /e\.isComposing/);
  assert.match(moreMenuSrc, /e\.stopPropagation\(\)/);
});

// ============================================================================
// P1-02: ModalShell Stack & Reference-Counted Scroll Lock
// ============================================================================

test('P1-02: modal-stack enforces top-only Escape gating and ref-counted scroll lock across LIFO & out-of-order closes', () => {
  const stack = createModalStackController();
  const doc = {
    body: { style: { overflow: '' } },
    documentElement: { style: { overflow: 'auto' } },
  };

  // Open Modal A -> locks scroll
  stack.push('modal-a', doc);
  assert.equal(stack.isTop('modal-a'), true);
  assert.equal(doc.body.style.overflow, 'hidden');
  assert.equal(doc.documentElement.style.overflow, 'hidden');

  // Open Modal B on top of A -> only B is top (1 Escape press only closes B, not A!)
  stack.push('modal-b', doc);
  assert.equal(stack.isTop('modal-b'), true);
  assert.equal(stack.isTop('modal-a'), false);
  assert.equal(stack.size(), 2);

  // Close B -> A becomes top, scroll remains locked
  stack.remove('modal-b', doc);
  assert.equal(stack.isTop('modal-a'), true);
  assert.equal(doc.body.style.overflow, 'hidden');
  assert.equal(doc.documentElement.style.overflow, 'hidden');

  // Close A -> stack empty, original overflow restored cleanly
  stack.remove('modal-a', doc);
  assert.equal(stack.size(), 0);
  assert.equal(doc.body.style.overflow, '');
  assert.equal(doc.documentElement.style.overflow, 'auto');

  // Out-of-order close: open A, open B, close A FIRST, then close B -> MUST NOT leak 'hidden'!
  stack.push('modal-a', doc);
  stack.push('modal-b', doc);
  stack.remove('modal-a', doc);
  assert.equal(stack.isTop('modal-b'), true);
  assert.equal(doc.body.style.overflow, 'hidden');
  stack.remove('modal-b', doc);
  assert.equal(stack.size(), 0);
  assert.equal(doc.body.style.overflow, '');
  assert.equal(doc.documentElement.style.overflow, 'auto');

  // Structural guard on ModalShell.tsx
  const modalShellSrc = readRepoFile('src/components/ModalShell.tsx');
  assert.match(modalShellSrc, /globalModalStack\.push\(modalId,\s*document\)/);
  assert.match(modalShellSrc, /globalModalStack\.remove\(modalId,\s*document\)/);
  assert.match(modalShellSrc, /if\s*\(!globalModalStack\.isTop\(modalId\)\)\s*return;/);
});
