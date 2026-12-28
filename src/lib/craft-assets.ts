// ============================================================================
// CompoundOS V13 — Unique 3D Icon Asset Registry (10 WebP Assets)
// Pure module (zero React/DOM imports) for deterministic unit testing.
// ============================================================================

export const V13_ASSETS = {
  iconEngDice: '/images/v13/icon-eng-dice.webp',
  iconEngCards: '/images/v13/icon-eng-cards.webp',
  iconCodeBug: '/images/v13/icon-code-bug.webp',
  iconCodeArchive: '/images/v13/icon-code-archive.webp',
  iconReadShelf: '/images/v13/icon-read-shelf.webp',
  iconReadPrism: '/images/v13/icon-read-prism.webp',
  iconFitBottle: '/images/v13/icon-fit-bottle.webp',
  iconVaultSearch: '/images/v13/icon-vault-search.webp',
  iconVaultChart: '/images/v13/icon-vault-chart.webp',
  iconVaultQuill: '/images/v13/icon-vault-quill.webp',
} as const;

export type V13AssetKey = keyof typeof V13_ASSETS;
export type V13AssetPath = (typeof V13_ASSETS)[V13AssetKey];

export const V13_ALL_ASSET_PATHS: readonly V13AssetPath[] = [
  V13_ASSETS.iconEngDice,
  V13_ASSETS.iconEngCards,
  V13_ASSETS.iconCodeBug,
  V13_ASSETS.iconCodeArchive,
  V13_ASSETS.iconReadShelf,
  V13_ASSETS.iconReadPrism,
  V13_ASSETS.iconFitBottle,
  V13_ASSETS.iconVaultSearch,
  V13_ASSETS.iconVaultChart,
  V13_ASSETS.iconVaultQuill,
] as const;

export type MetricIconKey =
  | 'flame'
  | 'focus'
  | 'book'
  | 'flask'
  | 'dice'
  | 'cards'
  | 'code'
  | 'bug'
  | 'note'
  | 'archive'
  | 'shelf'
  | 'spark'
  | 'prism'
  | 'dumbbell'
  | 'muscle'
  | 'trophy'
  | 'bottle'
  | 'due'
  | 'chart'
  | 'quill'
  | 'compass';
