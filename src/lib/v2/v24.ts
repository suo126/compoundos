// ============================================================================
// CompoundOS v2.4 — Pure Asset Registry & Tactile Motion Helpers
// Zero React/DOM imports for deterministic Node unit testing.
// ============================================================================

export const V24_ASSETS = {
  // v13 cute 3D icons (10)
  outputQuill: '/images/v13/icon-vault-quill.webp',
  reviewCards: '/images/v13/icon-eng-cards.webp',
  reviewDice: '/images/v13/icon-eng-dice.webp',
  vaultSearch: '/images/v13/icon-vault-search.webp',
  readShelf: '/images/v13/icon-read-shelf.webp',
  readPrism: '/images/v13/icon-read-prism.webp',
  codeArchive: '/images/v13/icon-code-archive.webp',
  codeBug: '/images/v13/icon-code-bug.webp',
  vaultChart: '/images/v13/icon-vault-chart.webp',
  fitBottle: '/images/v13/icon-fit-bottle.webp',

  // v12 editorial heroes & 3D icons (11)
  outputVaultHero: '/images/v12/hero-vault.webp',
  vaultSageHero: '/images/v12/alt-hero-vault-sage.webp',
  vaultBox: '/images/v12/icon-vault-box.webp',
  heroReading: '/images/v12/hero-reading.webp',
  readingSpark: '/images/v12/icon-reading-spark.webp',
  heroCoding: '/images/v12/hero-coding.webp',
  pitfallShield: '/images/v12/icon-pitfall-shield.webp',
  heroEnglish: '/images/v12/hero-english.webp',
  labFlask: '/images/v12/icon-lab-flask.webp',
  heroFitness: '/images/v12/hero-fitness.webp',
  trophyPr: '/images/v12/icon-trophy-pr.webp',

  // v11 study & pillar illustrations (5, reserved in registry)
  heroStudy: '/images/v11/hero-study.webp',
  pillarCoding: '/images/v11/pillar-coding.webp',
  pillarEnglish: '/images/v11/pillar-english.webp',
  pillarFitness: '/images/v11/pillar-fitness.webp',
  pillarReading: '/images/v11/pillar-reading.webp',
} as const;

export type V24AssetKey = keyof typeof V24_ASSETS;
export type V24AssetPath = (typeof V24_ASSETS)[V24AssetKey];

export const V24_ALL_ASSET_PATHS: readonly V24AssetPath[] = Object.values(V24_ASSETS);

export type DynamicPillKind = 'ai' | 'timer' | 'rest' | 'sync';

export interface DynamicPillInput {
  aiBusy?: boolean;
  timerStatus?: string | null;
  restStatus?: string | null;
  syncing?: boolean;
  tab?: string | null;
}

/**
 * Pure priority resolver for the floating v2.4 DynamicPill.
 * Priority: ai > timer (running|paused) > rest (running|paused && tab==='fitness') > sync > null.
 */
export function resolveDynamicPill(
  input: DynamicPillInput | null | undefined,
): DynamicPillKind | null {
  if (!input) return null;
  if (input.aiBusy) return 'ai';
  if (input.timerStatus === 'running' || input.timerStatus === 'paused') {
    return 'timer';
  }
  if (
    input.tab === 'fitness' &&
    (input.restStatus === 'running' || input.restStatus === 'paused')
  ) {
    return 'rest';
  }
  if (input.syncing) return 'sync';
  return null;
}

/** Formats milliseconds into a compact mm:ss clock string for the DynamicPill. */
export function formatPillClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
