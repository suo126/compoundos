import type { Pillar, WeeklyInsightsResponse } from '@/types/compound';

// ============================================================================
// CompoundOS v2.1 — 纯辅助函数与常量（浏览器、Node 单测共用）
// ============================================================================

export const CET4_SITE_URL = 'https://cet4.suobai.dpdns.org';
export const CET4_LAB_FALLBACK_URL = 'https://cet4.suobai.dpdns.org/lab';

export const PILLAR_LABELS_CN: Record<Pillar, string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  fitness: '健身',
  thinking: '思考',
};

export type V2AiUsageErrorCode =
  | 'timeout'
  | 'http_401'
  | 'http_403'
  | 'http_404'
  | 'http_429'
  | 'http_5xx'
  | 'bad_json'
  | 'network_error';

export function formatAiUsageError(code: V2AiUsageErrorCode | null | undefined): string {
  switch (code) {
    case 'timeout':
      return '查用量超时';
    case 'http_401':
      return '上游鉴权失败（401）';
    case 'http_403':
      return '上游暂拒（403）';
    case 'http_404':
      return '用量地址不对（404）';
    case 'http_429':
      return '查询太频繁（429）';
    case 'http_5xx':
      return '上游错误（5xx）';
    case 'bad_json':
      return '返回格式异常';
    case 'network_error':
      return '网络不通';
    default:
      return '暂无用量数据';
  }
}

/**
 * 将 WeeklyInsightsResponse 生成结构清晰、可直接粘贴到笔记或 AI 的周复盘 Markdown。
 * 对空或缺失字段宽容处理，绝不抛错。
 */
export function buildWeeklyMarkdown(data: WeeklyInsightsResponse | null | undefined): string {
  if (!data || typeof data !== 'object') {
    return '# 本周复盘\n\n暂无周复盘数据。';
  }

  const lines: string[] = [];
  const start = data.window?.current_start ?? '';
  const end = data.window?.current_end ?? '';
  const windowLabel = start && end ? `${start} 至 ${end}` : (data.generated_date ?? '本周');

  lines.push(`# CompoundOS 周复盘（${windowLabel}）`);
  lines.push('');

  const headline = data.diagnosis?.headline?.trim();
  const suggestion = data.diagnosis?.suggestion?.trim();
  if (headline) {
    lines.push(`> ${headline}`);
    lines.push('');
  }
  if (suggestion) {
    lines.push(`**下周建议**：${suggestion}`);
    lines.push('');
  }

  const summary = data.summary;
  if (summary) {
    lines.push('## 本周概览');
    lines.push(`- 专注时长：${summary.current_minutes ?? 0} 分钟（上周 ${summary.prev_minutes ?? 0} 分钟）`);
    lines.push(`- 输出条数：${summary.current_logs ?? 0} 条（上周 ${summary.prev_logs ?? 0} 条）`);
    lines.push(`- 活跃天数：${summary.active_days ?? 0} 天 · 当前连续：${summary.current_streak ?? 0} 天`);
    lines.push('');
  }

  const pillars = Array.isArray(data.pillars) ? data.pillars : [];
  if (pillars.length > 0) {
    lines.push('## 四支柱对比');
    lines.push('| 支柱 | 本周时长 | 上周时长 | 变化 | 目标完成度 |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const p of pillars) {
      const label = PILLAR_LABELS_CN[p.pillar] ?? p.pillar;
      const delta = p.delta_minutes ?? 0;
      const deltaStr = delta > 0 ? `+${delta} 分` : `${delta} 分`;
      lines.push(
        `| ${label} | ${p.current_minutes ?? 0} 分 | ${p.prev_minutes ?? 0} 分 | ${deltaStr} | ${p.target_completion_pct ?? 0}% |`,
      );
    }
    lines.push('');
  }

  const m = data.milestones;
  if (m) {
    lines.push('## 里程碑');
    lines.push(`- 词汇：共 ${m.vocab_total ?? 0} 词，到期 ${m.vocab_due ?? 0} 词，已掌握 ${m.vocab_mastered ?? 0} 词`);
    lines.push(`- 编程：已完成 ${m.coding_done ?? 0} / ${m.coding_total ?? 0} 个节点`);
    lines.push(`- 阅读：在读 ${m.books_reading ?? 0} 本，已读完 ${m.books_finished ?? 0} 本`);
    const prText = m.fitness_top_pr ? `，最佳 ${m.fitness_top_pr}` : '';
    lines.push(`- 健身：近 7 天 ${m.fitness_sets_7d ?? 0} 组，PR ${m.fitness_prs_7d ?? 0} 次${prText}`);
    lines.push('');
  }

  const tags = Array.isArray(data.top_tags) ? data.top_tags : [];
  if (tags.length > 0) {
    lines.push(`**高频标签**：${tags.map((t) => `#${t.tag} (${t.count})`).join(' · ')}`);
    lines.push('');
  }

  const highlights = Array.isArray(data.highlights) ? data.highlights : [];
  if (highlights.length > 0) {
    lines.push('## 本周高亮');
    for (const h of highlights) {
      const label = PILLAR_LABELS_CN[h.pillar] ?? h.pillar;
      lines.push(`- **${h.title}**（${label} · ${h.log_date}）：${h.loot_summary}`);
    }
    lines.push('');
  }

  const prompt = data.weekly_review_prompt?.trim();
  if (prompt) {
    lines.push('## 复盘提示词');
    lines.push('```text');
    lines.push(prompt);
    lines.push('```');
  }

  return lines.join('\n').trim();
}
