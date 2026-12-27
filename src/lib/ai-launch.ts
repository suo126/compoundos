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
    buttonClass:
      'border-sky-accent/38 bg-sky-accent/12 text-sky-ink hover:border-sky-accent/60 hover:bg-sky-accent/20',
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    shortName: 'ChatGPT',
    url: 'https://chatgpt.com',
    accentDot: 'bg-mint-accent',
    buttonClass:
      'border-mint-accent/38 bg-mint-accent/12 text-mint-ink hover:border-mint-accent/60 hover:bg-mint-accent/20',
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    shortName: 'Claude',
    url: 'https://claude.ai/new',
    accentDot: 'bg-amber-accent',
    buttonClass:
      'border-amber-accent/38 bg-amber-accent/12 text-amber-ink hover:border-amber-accent/60 hover:bg-amber-accent/20',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    url: 'https://chat.deepseek.com',
    accentDot: 'bg-violet-accent',
    buttonClass:
      'border-violet-accent/38 bg-violet-accent/12 text-violet-ink hover:border-violet-accent/60 hover:bg-violet-accent/20',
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
