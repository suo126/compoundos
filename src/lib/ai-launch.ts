import {
  AI_PROVIDER_IDS,
  type AiProviderId,
  type WorkbenchPreferences,
} from '@/types/compound';

// ============================================================================
// Multi-AI Launcher Registry (Pure Helper — Zero Server/Node Imports)
// ============================================================================

export interface AiProviderMeta {
  id: AiProviderId;
  name: string;
  shortName: string;
  url: string;
  accentDot: string;
  buttonClass: string;
}

export const AI_PROVIDER_META: Record<AiProviderId, AiProviderMeta> = {
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    shortName: 'Gemini',
    url: 'https://gemini.google.com/app',
    accentDot: 'bg-[#4da6ff]',
    buttonClass:
      'border-[#4da6ff]/40 bg-[#4da6ff]/12 text-[#a8d6ff] hover:border-[#4da6ff]/65 hover:bg-[#4da6ff]/20',
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    shortName: 'ChatGPT',
    url: 'https://chatgpt.com',
    accentDot: 'bg-[#2dd4a8]',
    buttonClass:
      'border-[#2dd4a8]/40 bg-[#2dd4a8]/12 text-[#8df5d8] hover:border-[#2dd4a8]/65 hover:bg-[#2dd4a8]/20',
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    shortName: 'Claude',
    url: 'https://claude.ai/new',
    accentDot: 'bg-[#ffb627]',
    buttonClass:
      'border-[#ffb627]/40 bg-[#ffb627]/12 text-[#ffd884] hover:border-[#ffb627]/65 hover:bg-[#ffb627]/20',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    url: 'https://chat.deepseek.com',
    accentDot: 'bg-[#a78bfa]',
    buttonClass:
      'border-[#a78bfa]/40 bg-[#a78bfa]/12 text-[#d4c4ff] hover:border-[#a78bfa]/65 hover:bg-[#a78bfa]/20',
  },
};

export function resolveOrderedAiProviders(
  prefs?: Pick<
    WorkbenchPreferences,
    'ai_providers_order' | 'ai_providers_enabled'
  > | null,
): AiProviderMeta[] {
  const rawOrder =
    prefs?.ai_providers_order && prefs.ai_providers_order.length > 0
      ? prefs.ai_providers_order
      : AI_PROVIDER_IDS;
  const rawEnabled =
    prefs?.ai_providers_enabled && prefs.ai_providers_enabled.length > 0
      ? prefs.ai_providers_enabled
      : AI_PROVIDER_IDS;

  const enabledSet = new Set<AiProviderId>(rawEnabled);
  const seen = new Set<AiProviderId>();
  const ordered: AiProviderMeta[] = [];

  for (const id of rawOrder) {
    if (id in AI_PROVIDER_META && enabledSet.has(id) && !seen.has(id)) {
      seen.add(id);
      ordered.push(AI_PROVIDER_META[id]);
    }
  }

  for (const id of AI_PROVIDER_IDS) {
    if (enabledSet.has(id) && !seen.has(id)) {
      seen.add(id);
      ordered.push(AI_PROVIDER_META[id]);
    }
  }

  if (ordered.length === 0) {
    return [AI_PROVIDER_META.gemini];
  }

  return ordered;
}
