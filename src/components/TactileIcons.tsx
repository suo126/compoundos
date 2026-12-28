'use client';

import type { Pillar, VocabDeckKey } from '@/types/compound';

// ============================================================================
// Custom Tactile Dopamine Studio Multi-Layer SVG Emblem System
// ============================================================================

export function CompoundBrandGlyph({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-[11px] border border-brand-teal/20 bg-brand-teal shadow-[0_3px_10px_-3px_rgba(29,62,66,0.35)] dark:border-white/14 dark:border-b-[3px] dark:border-b-black/60 dark:bg-gradient-to-b dark:from-[#2c324a] dark:to-[#1d2134] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-[62%] w-[62%]" fill="none">
        <path
          d="M12 2.5L14.7 9.1L21.5 11.8L14.7 14.5L12 21.3L9.3 14.5L2.5 11.8L9.3 9.1L12 2.5Z"
          fill="#E6A94D"
          stroke="#F8D99B"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="11.9" r="2.3" fill="#E07A5F" />
      </svg>
    </span>
  );
}

export function FlameStreakSvg({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" aria-hidden="true">
      <path
        d="M10.4 1.8C11.3 4.8 14.8 6.4 15.2 10.6C15.5 14.1 13.1 17.4 10 17.6C6.9 17.8 4.4 15.3 4.6 11.6C4.7 9.1 6.1 7.4 7.3 6.2C7.4 7.8 8.3 8.5 8.8 8.6C8.1 5.9 9.1 3.6 10.4 1.8Z"
        fill="#ff5c5c"
      />
      <path
        d="M10.2 6.8C11.1 8.8 13.1 10.1 13.1 12.6C13.1 15 11.7 16.9 10 17C8.2 17.1 6.8 15.5 6.9 13.1C7 11.5 7.9 10.2 8.7 9.4C8.9 10.3 9.4 10.8 9.8 10.8C9.4 9.3 9.6 8 10.2 6.8Z"
        fill="#ffb627"
      />
      <ellipse cx="10" cy="14.3" rx="1.6" ry="2" fill="#fff0c2" />
    </svg>
  );
}

export function PillarEmblemSvg({
  pillar,
  className = 'h-9 w-9',
}: {
  pillar: Pillar;
  className?: string;
}) {
  if (pillar === 'english') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#4da6ff]/30 border-b-[3px] border-b-[#153156] bg-gradient-to-b from-[#1e314f] to-[#16233a] shadow-[inset_0_1px_0_rgba(180,220,255,0.2)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <rect x="3.5" y="4.5" width="17" height="15" rx="3.2" fill="#4da6ff" fillOpacity="0.22" stroke="#62b3ff" strokeWidth="1.7" />
          <path d="M8.2 15.2L12 7.8L15.8 15.2M9.5 13H14.5" stroke="#e9f4ff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (pillar === 'coding') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#a78bfa]/30 border-b-[3px] border-b-[#2c1f59] bg-gradient-to-b from-[#2b244b] to-[#1e1a36] shadow-[inset_0_1px_0_rgba(215,200,255,0.2)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <rect x="3" y="4.5" width="18" height="15" rx="3.2" fill="#a78bfa" fillOpacity="0.2" stroke="#b79dff" strokeWidth="1.7" />
          <path d="M9.5 9.2L6.5 12L9.5 14.8M14.5 9.2L17.5 12L14.5 14.8" stroke="#f0ebff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (pillar === 'reading') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#ffb627]/32 border-b-[3px] border-b-[#543705] bg-gradient-to-b from-[#3d2d14] to-[#291e0e] shadow-[inset_0_1px_0_rgba(255,228,165,0.22)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <path d="M3.8 6.2C3.8 5.2 4.6 4.5 5.6 4.5H10.5C11.3 4.5 12 5.2 12 6V18.8C12 17.9 11.1 17.3 10.1 17.3H5.6C4.6 17.3 3.8 16.5 3.8 15.5V6.2Z" fill="#ffb627" fillOpacity="0.28" stroke="#ffc44d" strokeWidth="1.7" />
          <path d="M20.2 6.2C20.2 5.2 19.4 4.5 18.4 4.5H13.5C12.7 4.5 12 5.2 12 6V18.8C12 17.9 12.9 17.3 13.9 17.3H18.4C19.4 17.3 20.2 16.5 20.2 15.5V6.2Z" fill="#ffb627" fillOpacity="0.14" stroke="#ffc44d" strokeWidth="1.7" />
        </svg>
      </span>
    );
  }

  if (pillar === 'fitness') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#2dd4a8]/32 border-b-[3px] border-b-[#0d4a3a] bg-gradient-to-b from-[#173b33] to-[#102924] shadow-[inset_0_1px_0_rgba(170,255,232,0.2)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" fill="none">
          <rect x="3.5" y="7.5" width="3.5" height="9" rx="1.4" fill="#2dd4a8" fillOpacity="0.34" stroke="#3de0b6" strokeWidth="1.6" />
          <rect x="17" y="7.5" width="3.5" height="9" rx="1.4" fill="#2dd4a8" fillOpacity="0.34" stroke="#3de0b6" strokeWidth="1.6" />
          <rect x="7" y="9.2" width="2.2" height="5.6" rx="0.8" fill="#3de0b6" />
          <rect x="14.8" y="9.2" width="2.2" height="5.6" rx="0.8" fill="#3de0b6" />
          <line x1="9.2" y1="12" x2="14.8" y2="12" stroke="#eafff8" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#ff5c5c]/32 border-b-[3px] border-b-[#59151c] bg-gradient-to-b from-[#421c22] to-[#2c1318] shadow-[inset_0_1px_0_rgba(255,190,194,0.2)] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
        <path d="M12 3.5L14.5 9.2L20.5 11.8L14.5 14.3L12 20.5L9.5 14.3L3.5 11.8L9.5 9.2L12 3.5Z" fill="#ff5c5c" fillOpacity="0.28" stroke="#ff8080" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * 4 Bespoke Multi-Layer Illustrated Deck Pack Emblems (Studio Delta):
 * cet4 -> Gold Trophy & Mint Laurel
 * coding -> Beveled Sky Terminal Window
 * tweet -> Origami Coral Bird + Mango Spark
 * daily -> Ceramic Mint Coffee Cup with Steam
 */
export function VocabDeckEmblemSvg({
  deckKey,
  className = 'h-12 w-12',
}: {
  deckKey: VocabDeckKey;
  className?: string;
}) {
  if (deckKey === 'cet4') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#ffb627]/32 border-b-[3px] border-b-[#573806] bg-gradient-to-b from-[#3b2c15] to-[#261d0f] shadow-[inset_0_1px_0_rgba(255,232,175,0.2)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="h-[68%] w-[68%]" fill="none">
          <path d="M7.5 11.5C5.5 13 5.2 16.5 7 19.5" stroke="#2dd4a8" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M24.5 11.5C26.5 13 26.8 16.5 25 19.5" stroke="#2dd4a8" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M11 8H21V14.5C21 17.5 18.8 19.8 16 19.8C13.2 19.8 11 17.5 11 14.5V8Z" fill="#ffb627" stroke="#ffe299" strokeWidth="1.3" />
          <path d="M16 19.8V23.2M12.5 24H19.5" stroke="#ffc95c" strokeWidth="2" strokeLinecap="round" />
          <path d="M16 10.6L16.9 12.6L19 12.8L17.4 14.2L17.9 16.2L16 15.1L14.1 16.2L14.6 14.2L13 12.8L15.1 12.6L16 10.6Z" fill="#fff3cf" />
        </svg>
      </span>
    );
  }

  if (deckKey === 'coding') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#4da6ff]/32 border-b-[3px] border-b-[#143157] bg-gradient-to-b from-[#1c304d] to-[#142238] shadow-[inset_0_1px_0_rgba(182,222,255,0.2)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="h-[68%] w-[68%]" fill="none">
          <rect x="4.5" y="6.5" width="23" height="19" rx="4" fill="#4da6ff" fillOpacity="0.22" stroke="#62b3ff" strokeWidth="1.7" />
          <line x1="4.5" y1="11.8" x2="27.5" y2="11.8" stroke="#62b3ff" strokeOpacity="0.55" strokeWidth="1.3" />
          <circle cx="8.2" cy="9.2" r="1" fill="#ff7e7e" />
          <circle cx="11.2" cy="9.2" r="1" fill="#ffb627" />
          <circle cx="14.2" cy="9.2" r="1" fill="#2dd4a8" />
          <path d="M12.5 16L9.5 18.6L12.5 21.2M19.5 16L22.5 18.6L19.5 21.2M17 15.2L15 22" stroke="#eaf5ff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (deckKey === 'tweet') {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#ff5c5c]/32 border-b-[3px] border-b-[#59151d] bg-gradient-to-b from-[#3f1c23] to-[#291319] shadow-[inset_0_1px_0_rgba(255,192,196,0.2)] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="h-[68%] w-[68%]" fill="none">
          <path d="M6.5 20.5C11 22.8 18.5 22 22.2 16.5C23.5 14.5 23.7 12.2 25.5 11.2C24 11.1 22.9 11.4 22 11.8C22.4 9.5 20.2 8 18.2 9C16.8 9.7 16.3 11.2 16.6 12.6C12.8 12.4 9.7 10.6 7.8 8.3C7.1 10.6 7.9 13.1 9.8 14.4C8.6 14.4 7.7 14 7 13.6C7.2 15.9 8.7 17.5 10.8 18C9.4 18.6 7.9 18.7 6.5 20.5Z" fill="#ff5c5c" stroke="#ffa3a3" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M24 6L24.8 7.8L26.6 8.5L24.8 9.2L24 11L23.2 9.2L21.4 8.5L23.2 7.8L24 6Z" fill="#ffb627" />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#2dd4a8]/32 border-b-[3px] border-b-[#0e493a] bg-gradient-to-b from-[#173b34] to-[#102924] shadow-[inset_0_1px_0_rgba(170,255,232,0.2)] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" className="h-[68%] w-[68%]" fill="none">
        <path d="M12.5 7.5C12.5 9 13.5 9.2 13.5 10.6M16.5 6.8C16.5 8.5 17.5 8.7 17.5 10.4M20.5 7.8C20.5 9.2 21.4 9.4 21.4 10.6" stroke="#ffb627" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M8.5 13H22.5V19.2C22.5 22.1 20.1 24.5 17.2 24.5H13.8C10.9 24.5 8.5 22.1 8.5 19.2V13Z" fill="#2dd4a8" fillOpacity="0.28" stroke="#3de0b6" strokeWidth="1.7" />
        <path d="M22.5 14.8H24.6C25.8 14.8 26.8 15.8 26.8 17C26.8 18.2 25.8 19.2 24.6 19.2H22.5" stroke="#3de0b6" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/**
 * Collectible Bug / Shield / Bolt / Node Badges for Pitfall Museum
 * Light mode: soft sage/pastel ceramic tile + deep pine/semantic icon (zero dark ghost blocks)
 * Dark mode: preserved sculpted dark jewel badge
 */
export function PitfallBadgeSvg({
  tag,
  className = 'h-9 w-9',
}: {
  tag?: string;
  className?: string;
}) {
  const normalized = (tag ?? '').toLowerCase();

  if (normalized.includes('sql') || normalized.includes('rls') || normalized.includes('db')) {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#4B8B73]/30 bg-[#EDF4F0] text-brand-teal dark:border-[#2dd4a8]/30 dark:border-b-[2px] dark:border-b-[#0e4a3b] dark:bg-[#163630] dark:text-[#3de0b6] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <path d="M12 3.5L19 6.5V12C19 16.3 15.9 19.5 12 20.8C8.1 19.5 5 16.3 5 12V6.5L12 3.5Z" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="12" cy="11.5" r="2" fill="currentColor" />
        </svg>
      </span>
    );
  }

  if (normalized.includes('python') || normalized.includes('async')) {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#C98E2E]/32 bg-[#FAF4E8] text-[#734B0B] dark:border-[#ffb627]/32 dark:border-b-[2px] dark:border-b-[#573806] dark:bg-[#362913] dark:text-amber-accent ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <path d="M13.2 3.2L6.5 13H12L10.8 20.8L17.5 11H12L13.2 3.2Z" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (normalized.includes('n8n') || normalized.includes('webhook') || normalized.includes('json')) {
    return (
      <span
        className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#C96045]/30 bg-[#F9EFEA] text-[#983921] dark:border-[#E07A5F]/32 dark:border-b-[2px] dark:border-b-[#59151d] dark:bg-[#3b1b22] dark:text-[#F2A08A] ${className}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
          <circle cx="7" cy="12" r="2.4" fill="currentColor" />
          <circle cx="17" cy="7" r="2.4" fill="#C98E2E" />
          <circle cx="17" cy="17" r="2.4" fill="currentColor" fillOpacity="0.72" />
          <path d="M9.2 11L14.8 8M9.2 13L14.8 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-xl border border-[#4B8B73]/28 bg-[#EDF4F0] text-brand-teal dark:border-[#4da6ff]/30 dark:border-b-[2px] dark:border-b-[#143157] dark:bg-[#1a2e4a] dark:text-[#62b3ff] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="none">
        <ellipse cx="12" cy="13.2" rx="4.5" ry="5.5" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.6" />
        <path d="M9.5 7.5C9.5 6 10.6 5 12 5C13.4 5 14.5 6 14.5 7.5" stroke="currentColor" strokeWidth="1.6" />
        <path d="M5.5 11H7.6M16.4 11H18.5M5 14.5H7.5M16.5 14.5H19M7 18L8.8 16.6M17 18L15.2 16.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </span>
  );
}
