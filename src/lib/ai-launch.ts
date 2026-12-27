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
    accentDot: 'bg-sky-accent',
    buttonClass: 'v13-ai-chip v13-ai-gemini',
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    shortName: 'ChatGPT',
    url: 'https://chatgpt.com',
    accentDot: 'bg-mint-accent',
    buttonClass: 'v13-ai-chip v13-ai-chatgpt',
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    shortName: 'Claude',
    url: 'https://claude.ai/new',
    accentDot: 'bg-amber-accent',
    buttonClass: 'v13-ai-chip v13-ai-claude',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    url: 'https://chat.deepseek.com',
    accentDot: 'bg-violet-accent',
    buttonClass: 'v13-ai-chip v13-ai-deepseek',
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
