#!/usr/bin/env node
/**
 * CompoundOS V2.0 — 本地 / 预发端到端冒烟测试脚本
 *
 * 用法：
 *   node scripts/smoke-test.mjs
 *   BASE_URL=http://localhost:3000 APP_ACCESS_PIN=123456 node scripts/smoke-test.mjs
 *   node scripts/smoke-test.mjs --strict   # 严格模式：要求 Supabase 与 V2 表已就绪且写接口返回 200
 */

import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// 1. 参数与本地 .env.local 读取（自动识别 APP_ACCESS_PIN）
// ---------------------------------------------------------------------------

function loadDotEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const result = {};
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

const args = process.argv.slice(2);
const strictMode = args.includes('--strict');
const pinArg = args.find((a) => a.startsWith('--pin='))?.slice('--pin='.length);
const baseUrlArg = args.find((a) => a.startsWith('--url='))?.slice('--url='.length);

const localEnv = loadDotEnvLocal();
const BASE_URL = (baseUrlArg || process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const ACCESS_PIN = pinArg || process.env.APP_ACCESS_PIN || localEnv.APP_ACCESS_PIN || '';

// ---------------------------------------------------------------------------
// 2. 内置标准 Gemini 结账 JSON 测试样本（模拟真实脏输出：前后寒暄 + 代码围栏 + 尾随逗号）
// ---------------------------------------------------------------------------

const DIRTY_GEMINI_CHECKOUT_SAMPLE = `太棒了！本轮 1 小时硬核编程纠偏复盘已收束，以下是符合 CompoundOS 契约的结账 JSON，直接复制粘贴即可：

\`\`\`json
{
  "title": "Promise.allSettled 并发写隔离与幂等护盾设计",
  "pillar": "coding",
  "takeaways": [
    "主通道 Supabase 必须先落库再并发同步外部通道，避免外部超时拖垮核心状态",
    "Promise.allSettled 能确保 Notion / Sheets / Docs 任一失败时不中断其余通道",
    "非关键旁路 Webhook 应放在 after() 中并设置 5 秒 AbortSignal.timeout"
  ],
  "action_scenario": "下次设计多系统数据同步接口时，先明确唯一真相源，再用 allSettled 隔离外部副作用并返回逐通道 sync_status。",
  "review_question": "为什么在多端写入场景下不能直接用 Promise.all？如果其中一个外部渠道超时 10 秒会对用户造成什么后果？",
  "loot_summary": "掌握主库优先 + Promise.allSettled 四路隔离 + 5s 非阻塞 Webhook 的高可用写入范式",
  "tags": ["并发控制", "高可用", "Next.js", "API设计",],
  "source_type": "coding",
  "full_notes": "## 根因剖析\\n- 使用 Promise.all 时，任一外部 API 抛错会触发 fail-fast，导致前端误判整笔结账失败。\\n\\n## 适用边界\\n- 仅适用于主库与外部副本允许最终一致性的场景；强事务场景仍需分布式事务或 Outbox 模式。"
}
\`\`\`

祝你复利增长！明天盲盒见。`;

// ---------------------------------------------------------------------------
// 3. HTTP 请求与断言辅助
// ---------------------------------------------------------------------------

let sessionCookie = '';

async function apiRequest(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(sessionCookie ? { Cookie: sessionCookie } : {}),
    ...(options.method && options.method !== 'GET' ? { Origin: new URL(BASE_URL).origin } : {}),
    ...(options.headers || {}),
  };

  const startedAt = performance.now();
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const latencyMs = Math.round(performance.now() - startedAt);

  const setCookie = res.headers.get('set-cookie');
  if (setCookie && setCookie.includes('compoundos_session=')) {
    const match = setCookie.match(/(?:__Host-)?compoundos_session=[^;]+/);
    if (match) sessionCookie = match[0];
  }

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => null);
  } else {
    data = await res.text().catch(() => null);
  }

  return { status: res.status, ok: res.ok, latencyMs, data, contentType };
}

function isGracefulUnconfigured(res) {
  return (
    !strictMode &&
    res.status === 503 &&
    res.data &&
    res.data.ok === false &&
    res.data.code === 'SUPABASE_NOT_CONFIGURED'
  );
}

function isGracefulMigrationPending(res) {
  return (
    !strictMode &&
    res.status === 503 &&
    res.data &&
    res.data.ok === false &&
    res.data.code === 'MIGRATION_REQUIRED'
  );
}

const results = [];

async function runCheck(name, endpoint, fn) {
  try {
    const outcome = await fn();
    results.push({
      name,
      endpoint,
      pass: outcome.pass,
      status: outcome.status ?? '-',
      latencyMs: outcome.latencyMs ?? 0,
      detail: outcome.detail || '',
    });
  } catch (err) {
    results.push({
      name,
      endpoint,
      pass: false,
      status: 'ERR',
      latencyMs: 0,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

// ---------------------------------------------------------------------------
// 4. 执行全链路冒烟用例
// ---------------------------------------------------------------------------

async function main() {
  console.log(`\nCompoundOS V2.0 端到端冒烟测试（含四大 V2 垂直栏目核心接口）`);
  console.log(`Target : ${BASE_URL}`);
  console.log(`Mode   : ${strictMode ? 'STRICT (要求真实 Supabase + V2 迁移表全部就绪)' : 'STANDARD (兼容未配置 Supabase / 未执行迁移优雅降级)'}`);
  console.log('');

  // 0) 鉴权检查与自动解锁
  await runCheck('Auth & Session', 'GET/POST /api/auth', async () => {
    const statusRes = await apiRequest('/api/auth');
    if (statusRes.status !== 200 || !statusRes.data?.ok) {
      return { pass: false, status: statusRes.status, latencyMs: statusRes.latencyMs, detail: 'GET /api/auth 异常' };
    }
    if (statusRes.data.pin_required && !statusRes.data.authenticated) {
      if (!ACCESS_PIN) {
        return {
          pass: false,
          status: 401,
          latencyMs: statusRes.latencyMs,
          detail: '服务端已开启 APP_ACCESS_PIN，请通过 APP_ACCESS_PIN=... 或 --pin=... 传入',
        };
      }
      const loginRes = await apiRequest('/api/auth', {
        method: 'POST',
        body: { pin: ACCESS_PIN },
      });
      if (loginRes.status !== 200 || !loginRes.data?.authenticated) {
        return {
          pass: false,
          status: loginRes.status,
          latencyMs: loginRes.latencyMs,
          detail: loginRes.data?.error || 'PIN 登录失败',
        };
      }
      return {
        pass: true,
        status: loginRes.status,
        latencyMs: loginRes.latencyMs,
        detail: 'PIN 校验通过并已获取会话 Cookie',
      };
    }
    return {
      pass: true,
      status: statusRes.status,
      latencyMs: statusRes.latencyMs,
      detail: statusRes.data.pin_required ? 'Header/Cookie 已认证' : '未启用 PIN（本地放行模式）',
    };
  });

  // 1) PWA Manifest、图标与 HTML Meta 标签可达性
  await runCheck('PWA Manifest & Meta', 'GET / & /manifest.json', async () => {
    const [manifestRes, htmlRes, icon192Res, icon512Res] = await Promise.all([
      apiRequest('/manifest.json'),
      apiRequest('/', { headers: { Accept: 'text/html' } }),
      fetch(`${BASE_URL}/icons/icon-192.png`),
      fetch(`${BASE_URL}/icons/icon-512.png`),
    ]);
    const manifest =
      typeof manifestRes.data === 'string' ? JSON.parse(manifestRes.data) : manifestRes.data;
    const html = typeof htmlRes.data === 'string' ? htmlRes.data : '';
    const hasAppleMeta =
      html.includes('apple-mobile-web-app-capable') &&
      html.includes('apple-mobile-web-app-status-bar-style') &&
      html.includes('/manifest.json');
    const valid =
      manifestRes.status === 200 &&
      manifest?.name === 'CompoundOS' &&
      manifest?.display === 'standalone' &&
      Array.isArray(manifest?.icons) &&
      manifest.icons.length >= 2 &&
      icon192Res.status === 200 &&
      icon512Res.status === 200 &&
      hasAppleMeta;
    return {
      pass: Boolean(valid),
      status: manifestRes.status,
      latencyMs: manifestRes.latencyMs + htmlRes.latencyMs,
      detail: valid
        ? `display=${manifest.display}, icons=192/512 OK, iOS meta OK`
        : 'PWA manifest / 图标 / iOS meta 标签检查未通过',
    };
  });

  // 2) GET /api/dashboard
  await runCheck('Dashboard API', 'GET /api/dashboard', async () => {
    const res = await apiRequest('/api/dashboard');
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      typeof d.date === 'string' &&
      d.pillars?.english &&
      d.pillars?.coding &&
      d.pillars?.reading &&
      d.pillars?.fitness &&
      typeof d.overall_progress_percent === 'number' &&
      d.stats &&
      Array.isArray(d.today_loot) &&
      Array.isArray(d.heatmap_90d) &&
      d.heatmap_90d.length === 90 &&
      Array.isArray(d.weekly_pillar_distribution) &&
      d.weekly_pillar_distribution.length === 7 &&
      typeof d.pending_vocab_count === 'number';

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'DashboardResponse 契约字段不完整',
      };
    }
    if (strictMode && d.configured === false) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '严格模式下 Supabase 未配置（configured=false）',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅降级返回 90d/7d 空结构）'
          : `契约通过 · LV.${d.stats.level} · ${d.stats.total_xp} XP · 今日 ${d.overall_progress_percent}%`,
    };
  });

  // 3) POST /api/pomodoro
  await runCheck('Pomodoro API', 'POST /api/pomodoro', async () => {
    const now = new Date();
    const started = new Date(now.getTime() - 25 * 60 * 1000);
    const res = await apiRequest('/api/pomodoro', {
      method: 'POST',
      body: {
        pillar: 'coding',
        duration_minutes: 25,
        started_at: started.toISOString(),
        completed_at: now.toISOString(),
      },
    });
    if (isGracefulUnconfigured(res)) {
      return {
        pass: true,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '优雅降级（SUPABASE_NOT_CONFIGURED，未 500 崩溃）',
      };
    }
    const d = res.data;
    const valid =
      res.status === 200 &&
      d?.ok === true &&
      d.session?.id &&
      typeof d.xp_earned === 'number' &&
      typeof d.total_xp === 'number' &&
      typeof d.pillar_today_minutes === 'number';
    return {
      pass: Boolean(valid),
      status: res.status,
      latencyMs: res.latencyMs,
      detail: valid
        ? `结算成功 +${d.xp_earned} XP · coding 今日累计 ${d.pillar_today_minutes}m`
        : d?.error || 'PomodoroResponse 校验失败',
    };
  });

  // 4) POST /api/checkout（脏 Gemini JSON：前缀寒暄 + ```json 围栏 + 尾随逗号 + 后缀文字）
  await runCheck('Checkout Dirty JSON', 'POST /api/checkout', async () => {
    const res = await apiRequest('/api/checkout', {
      method: 'POST',
      body: {
        mode: 'gemini_json',
        raw_json: DIRTY_GEMINI_CHECKOUT_SAMPLE,
      },
    });
    if (isGracefulUnconfigured(res)) {
      return {
        pass: true,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '优雅降级（SUPABASE_NOT_CONFIGURED，未 500 崩溃）',
      };
    }
    const d = res.data;
    const valid =
      res.status === 200 &&
      d?.ok === true &&
      d.log?.id &&
      d.payload?.pillar === 'coding' &&
      Array.isArray(d.payload?.takeaways) &&
      d.payload.takeaways.length === 3 &&
      d.sync_status?.notion &&
      d.sync_status?.sheets &&
      d.sync_status?.docs &&
      d.sync_status?.n8n;
    const syncSummary = d?.sync_status
      ? Object.entries(d.sync_status)
          .map(([k, v]) => `${k}:${v.status}`)
          .join(' ')
      : '';
    return {
      pass: Boolean(valid),
      status: res.status,
      latencyMs: res.latencyMs,
      detail: valid
        ? `脏 JSON 提取成功 +${d.xp_earned} XP · [${syncSummary}]`
        : d?.error || 'CheckoutResponse 校验失败',
    };
  });

  // 5) GET & POST /api/vocab/import
  await runCheck('Vocab Import API', 'GET/POST /api/vocab/import', async () => {
    const getRes = await apiRequest('/api/vocab/import?practiced=false&limit=20');
    const getOk =
      getRes.status === 200 &&
      getRes.data?.ok === true &&
      Array.isArray(getRes.data?.items) &&
      typeof getRes.data?.pending_count === 'number';

    if (!getOk) {
      return {
        pass: false,
        status: getRes.status,
        latencyMs: getRes.latencyMs,
        detail: getRes.data?.error || 'GET /api/vocab/import 契约校验失败',
      };
    }

    const postRes = await apiRequest('/api/vocab/import', {
      method: 'POST',
      body: {
        raw_text: 'ubiquitous - 无处不在的\nephemereal, 短暂的\ncompound interest - 复利效应',
      },
    });

    if (isGracefulUnconfigured(postRes)) {
      return {
        pass: true,
        status: `200/${postRes.status}`,
        latencyMs: getRes.latencyMs + postRes.latencyMs,
        detail: 'GET 契约通过；POST 优雅降级（SUPABASE_NOT_CONFIGURED）',
      };
    }

    const postOk =
      postRes.status === 200 &&
      postRes.data?.ok === true &&
      typeof postRes.data?.inserted_count === 'number' &&
      typeof postRes.data?.skipped_count === 'number' &&
      Array.isArray(postRes.data?.items);

    return {
      pass: Boolean(postOk),
      status: `200/${postRes.status}`,
      latencyMs: getRes.latencyMs + postRes.latencyMs,
      detail: postOk
        ? `新增 ${postRes.data.inserted_count} 词，去重跳过 ${postRes.data.skipped_count} 词`
        : postRes.data?.error || 'POST /api/vocab/import 校验失败',
    };
  });

  // 6) GET /api/reviews
  await runCheck('Reviews Blind-Box API', 'GET /api/reviews', async () => {
    const res = await apiRequest('/api/reviews');
    const d = res.data;
    const valid =
      res.status === 200 &&
      d?.ok === true &&
      Array.isArray(d.cards) &&
      typeof d.due_count === 'number' &&
      ['notion', 'local', 'empty'].includes(d.source);

    return {
      pass: Boolean(valid),
      status: res.status,
      latencyMs: res.latencyMs,
      detail: valid
        ? d.configured === false
          ? '契约通过（Notion 未配置，已安全降级返回空盲盒）'
          : `契约通过 · 到期 ${d.due_count} 张卡片（source=${d.source}）`
        : d?.error || 'GetReviewsResponse 校验失败',
    };
  });

  // 7) V2: GET /api/vocab/decks（英语多词库 SRS 概览）
  await runCheck('V2 Vocab Decks API', 'GET /api/vocab/decks', async () => {
    const res = await apiRequest('/api/vocab/decks');
    if (isGracefulMigrationPending(res)) {
      return {
        pass: true,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '优雅提示（MIGRATION_REQUIRED，请先执行 supabase/migration_v2.sql）',
      };
    }
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      Array.isArray(d.decks) &&
      d.decks.length === 4 &&
      d.deck_stats &&
      Array.isArray(d.cards) &&
      typeof d.due_count === 'number' &&
      typeof d.total_count === 'number';

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'GetVocabDecksResponse 契约字段不完整',
      };
    }
    if (strictMode && d.configured === false) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '严格模式下 Supabase 未配置（configured=false）',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅返回 4 个空词库）'
          : `契约通过 · 4 词库共 ${d.total_count} 词 · 今日待刷 ${d.due_count} 词`,
    };
  });

  // 8) V2: GET /api/coding/roadmap（编程路线图 & 踩坑博物馆）
  await runCheck('V2 Coding Roadmap API', 'GET /api/coding/roadmap', async () => {
    const res = await apiRequest('/api/coding/roadmap');
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      Array.isArray(d.milestones) &&
      d.summary &&
      typeof d.summary.total === 'number' &&
      typeof d.summary.done === 'number' &&
      typeof d.summary.completion_percent === 'number' &&
      Array.isArray(d.knowledge_cards) &&
      Array.isArray(d.available_tags);

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'GetCodingRoadmapResponse 契约字段不完整',
      };
    }
    if (strictMode && (d.configured === false || (typeof d.warning === 'string' && d.warning.includes('migration_v2.sql')))) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d.warning || '严格模式下 Supabase / coding_milestones 未就绪',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅降级返回空路线图）'
          : d.warning
            ? `契约通过（提示：${d.warning}）`
            : `契约通过 · 里程碑 ${d.summary.done}/${d.summary.total} (${d.summary.completion_percent}%) · 踩坑卡 ${d.total_cards_count} 张`,
    };
  });

  // 9) V2: GET /api/reading/overview（书架 + 闪记箱 + 思维模型墙）
  await runCheck('V2 Reading Overview API', 'GET /api/reading/overview', async () => {
    const res = await apiRequest('/api/reading/overview');
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      Array.isArray(d.books) &&
      Array.isArray(d.inbox) &&
      typeof d.unprocessed_inbox_count === 'number' &&
      Array.isArray(d.models);

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'ReadingOverviewResponse 契约字段不完整',
      };
    }
    if (strictMode && (d.configured === false || (typeof d.warning === 'string' && d.warning.includes('migration_v2.sql')))) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d.warning || '严格模式下 Supabase / books / reading_inbox 未就绪',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅降级返回空书架/闪记箱）'
          : d.warning
            ? `契约通过（提示：${d.warning}）`
            : `契约通过 · 书籍 ${d.books.length} 本 · 待挖闪记 ${d.unprocessed_inbox_count} 条 · 模型 ${d.models.length} 枚`,
    };
  });

  // 10) V2: GET /api/fitness/overview（训练分化 + PR + 30日体重趋势）
  await runCheck('V2 Fitness Overview API', 'GET /api/fitness/overview', async () => {
    const res = await apiRequest('/api/fitness/overview');
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      typeof d.date === 'string' &&
      Array.isArray(d.today_logs) &&
      Array.isArray(d.recent_logs) &&
      Array.isArray(d.pr_records) &&
      d.exerciseHistoryMap &&
      typeof d.exerciseHistoryMap === 'object' &&
      Array.isArray(d.bodyweight_trend_30d) &&
      Array.isArray(d.recent_splits_7d) &&
      d.recent_splits_7d.length === 7;

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'FitnessOverviewData 契约字段不完整',
      };
    }
    if (strictMode && (d.configured === false || (typeof d.warning === 'string' && d.warning.includes('migration_v2.sql')))) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d.warning || '严格模式下 Supabase / workout_logs / fitness_daily 未就绪',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅降级返回 7 日分化空结构）'
          : d.warning
            ? `契约通过（提示：${d.warning}）`
            : `契约通过 · 今日 ${d.today_logs.length} 组 · 历史 PR ${d.pr_records.length} 项 · 30d 体重 ${d.bodyweight_trend_30d.length} 点`,
    };
  });

  // 11) V7: GET /api/vault（复利档案库）
  await runCheck('V7 Compound Vault API', 'GET /api/vault', async () => {
    const res = await apiRequest('/api/vault?limit=20&range=90d');
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      Array.isArray(d.items) &&
      typeof d.total_count === 'number' &&
      typeof d.has_more === 'boolean' &&
      d.pillar_counts &&
      Array.isArray(d.top_tags);

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'GetVaultResponse 契约字段不完整',
      };
    }
    if (strictMode && d.configured === false) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '严格模式下 Supabase 未配置（configured=false）',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅降级返回空档案库）'
          : `契约通过 · 档案 ${d.total_count} 条 · 标签 ${d.top_tags.length} 枚`,
    };
  });

  // 12) V7: GET /api/insights/weekly（周复盘透视与提示词）
  await runCheck('V7 Weekly Insights API', 'GET /api/insights/weekly', async () => {
    const res = await apiRequest('/api/insights/weekly');
    const d = res.data;
    const contractOk =
      res.status === 200 &&
      d?.ok === true &&
      d.window &&
      d.summary &&
      Array.isArray(d.pillars) &&
      d.pillars.length === 5 &&
      d.diagnosis &&
      d.milestones &&
      typeof d.weekly_review_prompt === 'string' &&
      d.weekly_review_prompt.length > 50;

    if (!contractOk) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: d?.error || 'WeeklyInsightsResponse 契约字段不完整',
      };
    }
    if (strictMode && d.configured === false) {
      return {
        pass: false,
        status: res.status,
        latencyMs: res.latencyMs,
        detail: '严格模式下 Supabase 未配置（configured=false）',
      };
    }
    return {
      pass: true,
      status: res.status,
      latencyMs: res.latencyMs,
      detail:
        d.configured === false
          ? '契约通过（Supabase 未配置，已优雅降级返回空周复盘与提示词）'
          : `契约通过 · 本周 ${d.summary.current_minutes}m · 活跃 ${d.summary.active_days}/7 天`,
    };
  });

  // ---------------------------------------------------------------------------
  // 5. 打印清晰 PASS/FAIL 汇总表
  // ---------------------------------------------------------------------------

  const col1 = 24;
  const col2 = 27;
  const col3 = 8;
  const col4 = 8;
  const col5 = 8;

  const sep = '-'.repeat(col1 + col2 + col3 + col4 + col5 + 48);
  console.log(sep);
  console.log(
    `${'TEST CASE'.padEnd(col1)} | ${'ENDPOINT'.padEnd(col2)} | ${'RESULT'.padEnd(col3)} | ${'HTTP'.padEnd(col4)} | ${'TIME'.padEnd(col5)} | DETAIL`,
  );
  console.log(sep);

  let passed = 0;
  for (const r of results) {
    if (r.pass) passed += 1;
    const badge = r.pass ? 'PASS' : 'FAIL';
    console.log(
      `${r.name.padEnd(col1)} | ${r.endpoint.padEnd(col2)} | ${badge.padEnd(col3)} | ${String(r.status).padEnd(col4)} | ${`${r.latencyMs}ms`.padEnd(col5)} | ${r.detail}`,
    );
  }
  console.log(sep);

  const failed = results.length - passed;
  console.log(`\nSummary: ${passed}/${results.length} PASSED, ${failed} FAILED\n`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('\n[FATAL] Smoke test runner failed:', err);
  console.error('请确认本地服务已启动（例如 npm run dev 或 npm run start），再重新运行本脚本。\n');
  process.exit(1);
});
