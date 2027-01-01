export const CLAY_ASSETS = {
  sunPencil: '/icons/clay/clay-sun-pencil.webp',
  book: '/icons/clay/clay-book.webp',
  laptop: '/icons/clay/clay-laptop.webp',
  headphones: '/icons/clay/clay-headphones.webp',
  dumbbell: '/icons/clay/clay-dumbbell.webp',
  stack: '/icons/clay/clay-stack.webp',
} as const;

export type ClayAssetKey = keyof typeof CLAY_ASSETS;
export type ClayPillar = 'english' | 'coding' | 'reading' | 'fitness';

export const CLAY_ALL_ASSET_PATHS = Object.values(CLAY_ASSETS);

export function clayForPillar(pillar: ClayPillar): ClayAssetKey {
  switch (pillar) {
    case 'english':
      return 'headphones';
    case 'coding':
      return 'laptop';
    case 'reading':
      return 'book';
    case 'fitness':
      return 'dumbbell';
  }
}
