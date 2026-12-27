import type {
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingStudyMode,
} from '@/types/compound';
import { CHECKOUT_PROTOCOL_BLOCK } from '@/lib/prompts';

// ============================================================================
// CompoundOS V8 — Active Coding Companion Prompt & Stream Helpers
// Pure module: zero server/Node/Supabase imports.
// ============================================================================

export const CODING_STUDY_MODES: ReadonlyArray<{
  id: CodingStudyMode;
  label: string;
  placeholder: string;
  hint: string;
}> = [
  {
    id: 'book',
    label: '看书学',
    placeholder: '书名 + 章节或概念（如《DDIA》第 7 章 事务隔离）…',
    hint: '边读边验证心智模型，让 AI 考你边界与反例',
  },
  {
    id: 'video',
    label: '看视频学',
    placeholder: '视频/课程标题（如 React 并发渲染原理精讲）…',
    hint: '拒绝被动倍速刷完，每 15 分钟复述一次机制',
  },
  {
    id: 'project',
    label: '敲项目',
    placeholder: '当前模块/功能（如 实现带幂等键的离线队列）…',
    hint: '自己先敲骨架，卡壳时按 L1→L3 渐进提示破冰',
  },
  {
    id: 'debug',
    label: '调试踩坑',
    placeholder: '报错信息或异常现象（如 hydration mismatch / 401 循环）…',
    hint: '先贴现象与猜测，AI 用反问带你定位根因',
  },
] as const;

export const CODING_MICRO_NOTE_TAGS: ReadonlyArray<{
  id: CodingMicroNoteTag;
  label: string;
  badgeClass: string;
  activeClass: string;
}> = [
  {
    id: 'blocker',
    label: '卡点',
    badgeClass: 'border-amber-accent/35 bg-amber-accent/14 text-amber-ink',
    activeClass: 'border-amber-accent/55 bg-tint-amber text-amber-ink',
  },
  {
    id: 'error',
    label: '报错',
    badgeClass: 'border-coral-accent/35 bg-coral-accent/14 text-coral-ink',
    activeClass: 'border-coral-accent/55 bg-tint-coral text-coral-ink',
  },
  {
    id: 'api',
    label: '新 API',
    badgeClass: 'border-sky-accent/35 bg-sky-accent/14 text-sky-ink',
    activeClass: 'border-sky-accent/55 bg-tint-sky text-sky-ink',
  },
  {
    id: 'insight',
    label: '关键领悟',
    badgeClass: 'border-mint-accent/35 bg-mint-accent/14 text-mint-ink',
    activeClass: 'border-mint-accent/55 bg-tint-mint text-mint-ink',
  },
] as const;

export function getCodingModeLabel(mode: CodingStudyMode): string {
  return CODING_STUDY_MODES.find((m) => m.id === mode)?.label ?? '敲项目';
}

export function getCodingNoteTagLabel(tag: CodingMicroNoteTag): string {
  return CODING_MICRO_NOTE_TAGS.find((t) => t.id === tag)?.label ?? '卡点';
}

export interface CodingStartPromptInput {
  mode: CodingStudyMode;
  topic: string;
  sourceUrl?: string | null;
  milestonePhase?: string | null;
}

/**
 * 根据来源模式生成精准编程伴学启动提示词（禁喂完整代码 + L1→L3 渐进提示 + 苏格拉底反问）
 */
export function buildCodingCompanionStartPrompt(
  input: CodingStartPromptInput,
): string {
  const topic = input.topic.trim() || '当前编程攻坚课题';
  const modeLabel = getCodingModeLabel(input.mode);
  const sourceUrl = input.sourceUrl?.trim() || '';
  const phase = input.milestonePhase?.trim() || '';

  const modeDirective: Record<CodingStudyMode, string> = {
    book: '我正在通过阅读技术书籍学习。请不要替我总结全章，先让我用自己的话复述当前机制，再构造 1 个书外真实工程反例考我。',
    video: '我正在看技术视频/课程。为了防止“看懂了其实不会”，请让我先预测实现思路与边界缺陷，每轮只给 1 个动手小验证任务。',
    project: '我正在亲手敲项目代码。请作为严厉 Staff Engineer 陪我结对设计，先问清我的数据契约、状态边界和失败恢复策略，再让我自己动手写。',
    debug: '我正在排查一个真实 Bug/报错。请不要直接给我修复补丁，而是引导我复现假设、二分排查变量并验证真正根因。',
  };

  const contextLines = [
    `- 学习模式：${modeLabel}`,
    `- 当前课题/现象：${topic}`,
    phase ? `- 所属路线图阶段：${phase}` : null,
    sourceUrl ? `- 学习来源链接：${sourceUrl}` : null,
  ].filter(Boolean);

  const body = `你现在是我的严厉 Staff Engineer 编程伴学教练（CompoundOS V8 伴学驾驶舱）。

【本次伴学上下文】
${contextLines.join('\n')}

【模式指令】
${modeDirective[input.mode]}

【硬性铁律（必须遵守）】
1. **严禁直接喂完整可运行代码或一步到位的最终答案**。
2. **L1 → L3 渐进提示梯队**：
   - L1：只抛出一个定向反问（指向错误假设或反例输入），不给实现方向；
   - L2：我仍卡壳时，指出涉及的模块/机制与关键词，不写代码；
   - L3：依然无法推进时，最多给 3~5 行伪代码或签名骨架，核心逻辑必须由我亲手补全。
3. **每次回复只聚焦 1 个小问题或 1 个最小验证动作**，简洁犀利。
4. 结账约定：本轮我回复「结账」时，\`pillar\` 填 \`"coding"\`，\`source_type\` 填 \`"coding"\`，\`source_name\` 填 \`"${topic}"\`。

现在请确认收到课题，直接向我抛出第一个必须动脑回答的破冰反问。`;

  return `${body.trim()}\n\n${CHECKOUT_PROTOCOL_BLOCK}`;
}

export interface CodingDebriefPromptInput {
  mode: CodingStudyMode;
  topic: string;
  sourceUrl?: string | null;
  notes: readonly CodingMicroNote[];
  focusMinutes?: number;
}

/**
 * 刻意练习收尾闭环：将课题、来源、全部伴学微笔记（按标签分组）与专注时长打包为 AI 复盘拷问提示词
 */
export function buildCodingDebriefPrompt(
  input: CodingDebriefPromptInput,
): string {
  const topic = input.topic.trim() || '本次编程实操';
  const modeLabel = getCodingModeLabel(input.mode);
  const sourceUrl = input.sourceUrl?.trim() || '';
  const focusMins =
    typeof input.focusMinutes === 'number' && Number.isFinite(input.focusMinutes)
      ? Math.max(0, Math.round(input.focusMinutes))
      : 0;

  const groupedNotes: string[] = [];
  for (const tagDef of CODING_MICRO_NOTE_TAGS) {
    const matched = input.notes.filter((n) => n.tag === tagDef.id);
    if (matched.length === 0) continue;
    groupedNotes.push(
      `### ${tagDef.label}（${matched.length} 条）\n${matched
        .map((n, i) => `${i + 1}. ${n.content}`)
        .join('\n')}`,
    );
  }

  const notesBlock =
    groupedNotes.length > 0
      ? groupedNotes.join('\n\n')
      : '（本次暂未记录随手微笔记：请直接让我脱稿口述今天遇到的 1 个卡点与解决根因。）';

  const body = `你现在是我的刻意练习复盘审讯官（CompoundOS V8 编程错题闭环）。请根据我刚才这次真实编程伴学过程和随手记录的微笔记，逼我脱稿讲清根因，最后在我回复「结账」时产出标准 JSON 归档进踩坑博物馆与本地 SRS 盲盒。

【本次学习会话摘要】
- 课题：${topic}
- 模式：${modeLabel}
- 专注时长：${focusMins > 0 ? `${focusMins} 分钟` : '未单独计时'}
${sourceUrl ? `- 来源链接：${sourceUrl}` : ''}

【专注过程中捕获的微笔记流（共 ${input.notes.length} 条）】
${notesBlock}

【收尾复盘三步拷问】
1. **根因脱稿复述**：挑出上方最痛的 1 个卡点或报错，逼我不用代码片段、用纯白话讲清底层为什么发生。只要出现含糊词立刻打回。
2. **迁移与防呆**：追问我下次碰到同类 API / 并发 / 边界问题时，如何在 30 秒内提前嗅出隐患或写测试兜底。
3. **结账归档**：当我完成回答并发送「结账」时，仅输出纯 JSON 代码块（\`pillar\` 填 \`"coding"\`，\`source_type\` 填 \`"coding"\`，\`source_name\` 填 \`"${topic}"\`，\`duration_minutes\` 填 \`${focusMins > 0 ? focusMins : 25}\`），\`review_question\` 必须直击今天最容易再踩一次的坑。

现在请直接针对我的微笔记向我抛出第 1 个根因追问。`;

  return `${body.trim()}\n\n${CHECKOUT_PROTOCOL_BLOCK}`;
}
