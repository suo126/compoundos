// ============================================================================
// CompoundOS v2.8 (A4) — 跨页预填防覆盖合并 & 英语单词造句预填纯函数模块
// 零 React / DOM 依赖，Node 与浏览器共用。
// ============================================================================

export const PRESERVED_DRAFT_MARKER = '— 原草稿 —';
export const OUTPUT_TEXT_MAX = 4000;

export function mergePresetWithDraft(
  presetText: string,
  existingText: string,
): { text: string; preserved: boolean } {
  const incoming = presetText.trim();
  if (!incoming) {
    return { text: existingText, preserved: false };
  }
  const existing = existingText.trim();
  if (!existing || existing === incoming) {
    return { text: presetText, preserved: false };
  }
  // 同一预填再次带入（或已在此预填基础上继续写了内容）：保持用户现有文本原样，不重复也不丢字
  if (existing.startsWith(incoming)) {
    return { text: existingText, preserved: false };
  }
  // 预填内容已包含原草稿作为开头（如多轮拷问基于当前草稿扩展后落回）：直接使用新预填，不重复追加原草稿
  if (incoming.startsWith(`${existing}\n`)) {
    return { text: presetText, preserved: false };
  }
  const merged = `${presetText.trimEnd()}\n\n${PRESERVED_DRAFT_MARKER}\n${existing}`.slice(
    0,
    OUTPUT_TEXT_MAX,
  );
  return { text: merged, preserved: true };
}

export function buildWordSentencePreset(
  word: string,
  meaning?: string | null,
): { text: string; source: 'english'; ref: string } {
  const w = word.trim();
  const m = (meaning ?? '').trim().slice(0, 60);
  const text = m ? `用「${w}」（${m}）造一个句子：` : `用「${w}」造一个句子：`;
  return { text, source: 'english', ref: w };
}
