'use client';

import { memo, type CSSProperties } from 'react';
import type { MetricIconKey } from '@/lib/craft-assets';
import type { AiProviderId } from '@/types/compound';

interface MetricIconProps {
  name: MetricIconKey;
  className?: string;
  style?: CSSProperties;
}

/**
 * CompoundOS V13 — Handcrafted 24x24 Inline SVG Metric Icons
 * Consistent 2.05 rounded strokes + rich tinted fills (zero emoji, zero raster images).
 */
export const MetricIcon = memo(function MetricIcon({
  name,
  className = 'h-4 w-4',
  style,
}: MetricIconProps) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.05,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className,
    style,
  };

  switch (name) {
    case 'flame':
      return (
        <svg {...common}>
          <path
            d="M12.2 3.2c.4 3-1.4 4.7-2.8 6.2-1.4 1.5-2.4 3.1-2.4 5.1a5 5 0 1 0 10 0c0-2.6-1.4-4.7-2.6-6.2-.5 1.1-1.3 1.8-2.2 2 .7-2 .9-4.5 0-7.1Z"
            fill="currentColor"
            fillOpacity="0.22"
          />
          <path d="M12 19.5a2.3 2.3 0 0 0 2.3-2.3c0-1.3-1.1-2.4-2.3-3.4-1.2 1-2.3 2.1-2.3 3.4a2.3 2.3 0 0 0 2.3 2.3Z" />
        </svg>
      );

    case 'focus':
      return (
        <svg {...common}>
          <circle cx="12" cy="13.5" r="7" fill="currentColor" fillOpacity="0.18" />
          <path d="M9.5 3.5h5" />
          <path d="M12 3.5v3" />
          <path d="M12 13.5V10" />
          <path d="M12 13.5l2.6 1.5" />
        </svg>
      );

    case 'book':
      return (
        <svg {...common}>
          <path
            d="M4.2 6.2A2.2 2.2 0 0 1 6.4 4h4.4a2.2 2.2 0 0 1 2.2 2.2v13.3a1.8 1.8 0 0 0-1.8-1.5H6.4a2.2 2.2 0 0 1-2.2-2.2V6.2Z"
            fill="currentColor"
            fillOpacity="0.20"
          />
          <path d="M19.8 6.2A2.2 2.2 0 0 0 17.6 4h-4.6v15.5a1.8 1.8 0 0 1 1.8-1.5h2.8a2.2 2.2 0 0 0 2.2-2.2V6.2Z" />
        </svg>
      );

    case 'flask':
      return (
        <svg {...common}>
          <path d="M9.5 3.5h5" />
          <path d="M10.5 3.5v5.1L5.8 17a2.2 2.2 0 0 0 1.9 3.3h8.6a2.2 2.2 0 0 0 1.9-3.3l-4.7-8.4V3.5" />
          <path
            d="M7.6 14.2h8.8l1.6 2.9a1.8 1.8 0 0 1-1.6 2.7H7.6A1.8 1.8 0 0 1 6 17.1l1.6-2.9Z"
            fill="currentColor"
            fillOpacity="0.18"
            stroke="none"
          />
          <path d="M8 14.2h8" />
        </svg>
      );

    case 'dice':
      return (
        <svg {...common}>
          <rect
            x="4"
            y="4"
            width="16"
            height="16"
            rx="3.8"
            fill="currentColor"
            fillOpacity="0.20"
          />
          <circle cx="8.8" cy="8.8" r="1.05" fill="currentColor" stroke="none" />
          <circle cx="15.2" cy="8.8" r="1.05" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.05" fill="currentColor" stroke="none" />
          <circle cx="8.8" cy="15.2" r="1.05" fill="currentColor" stroke="none" />
          <circle cx="15.2" cy="15.2" r="1.05" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'cards':
      return (
        <svg {...common}>
          <path d="M7.5 6.8h10a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2V8.8a2 2 0 0 1 2-2Z" fill="currentColor" fillOpacity="0.20" />
          <path d="M5.5 14.5H5a1.8 1.8 0 0 1-1.8-1.8V6.2A2 2 0 0 1 5.2 4.2h8.3a1.8 1.8 0 0 1 1.8 1.8v.8" />
          <path d="M9.2 11.4h6.4" />
          <path d="M9.2 15h4.2" />
        </svg>
      );

    case 'code':
      return (
        <svg {...common}>
          <rect x="3.5" y="4.5" width="17" height="15" rx="3.2" fill="currentColor" fillOpacity="0.18" />
          <path d="m9.4 9.2-2.6 2.8 2.6 2.8" />
          <path d="m14.6 9.2 2.6 2.8-2.6 2.8" />
          <path d="m12.8 8.6-1.6 6.8" />
        </svg>
      );

    case 'bug':
      return (
        <svg {...common}>
          <rect x="7.5" y="8" width="9" height="10.5" rx="4.5" fill="currentColor" fillOpacity="0.22" />
          <path d="M9.5 8V6.8a2.5 2.5 0 0 1 5 0V8" />
          <path d="M4.5 11.5h3" />
          <path d="M16.5 11.5h3" />
          <path d="M4.8 15.8l2.8-1" />
          <path d="M19.2 15.8l-2.8-1" />
          <path d="M9.5 4.2 8.2 3" />
          <path d="M14.5 4.2 15.8 3" />
        </svg>
      );

    case 'note':
      return (
        <svg {...common}>
          <path
            d="M5.5 4.5h13a1.5 1.5 0 0 1 1.5 1.5v8.8L15.2 19.5H5.5A1.5 1.5 0 0 1 4 18V6a1.5 1.5 0 0 1 1.5-1.5Z"
            fill="currentColor"
            fillOpacity="0.20"
          />
          <path d="M15 19.5v-4.5h4.5" />
          <path d="M8 9.2h7.5" />
          <path d="M8 13h4.5" />
        </svg>
      );

    case 'archive':
      return (
        <svg {...common}>
          <rect x="3.5" y="4.5" width="17" height="4.2" rx="1.4" fill="currentColor" fillOpacity="0.22" />
          <path d="M5 8.7v9.2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.7" />
          <path d="M10 13.2h4" />
        </svg>
      );

    case 'shelf':
      return (
        <svg {...common}>
          <rect x="4.5" y="5" width="4" height="14" rx="1.1" fill="currentColor" fillOpacity="0.22" />
          <rect x="10" y="6.8" width="4" height="12.2" rx="1.1" />
          <path d="m15.8 6.4 3.6 12.2" />
          <path d="M3.5 19.5h17" />
        </svg>
      );

    case 'spark':
      return (
        <svg {...common}>
          <path
            d="M12 3.2 14.3 9.7 20.8 12l-6.5 2.3L12 20.8l-2.3-6.5L3.2 12l6.5-2.3L12 3.2Z"
            fill="currentColor"
            fillOpacity="0.22"
          />
        </svg>
      );

    case 'prism':
      return (
        <svg {...common}>
          <path
            d="M12 3.8 20 18.8H4L12 3.8Z"
            fill="currentColor"
            fillOpacity="0.20"
          />
          <path d="M12 3.8v15" />
          <path d="M8.5 13.5 12 11.4l3.5 2.1" />
        </svg>
      );

    case 'dumbbell':
      return (
        <svg {...common}>
          <path d="M8.5 12h7" />
          <rect x="5.2" y="7.5" width="3.3" height="9" rx="1.2" fill="currentColor" fillOpacity="0.22" />
          <rect x="15.5" y="7.5" width="3.3" height="9" rx="1.2" fill="currentColor" fillOpacity="0.22" />
          <path d="M3.2 9.4v5.2" />
          <path d="M20.8 9.4v5.2" />
        </svg>
      );

    case 'muscle':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.18" />
          <path d="M6.8 12.6h2.6l1.6-3.6 2.2 5.8 1.6-2.2h2.4" />
        </svg>
      );

    case 'trophy':
      return (
        <svg {...common}>
          <path
            d="M7.5 4.8h9v4.6a4.5 4.5 0 0 1-9 0V4.8Z"
            fill="currentColor"
            fillOpacity="0.22"
          />
          <path d="M7.5 6.4H5a1.8 1.8 0 0 0 0 3.6h2.5" />
          <path d="M16.5 6.4H19a1.8 1.8 0 0 1 0 3.6h-2.5" />
          <path d="M12 13.9v4.4" />
          <path d="M8.4 19.5h7.2" />
        </svg>
      );

    case 'bottle':
      return (
        <svg {...common}>
          <path d="M9.5 3.6h5v2.6h-5z" />
          <path
            d="M8 6.2h8l1 3v9.2a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9.2l1-3Z"
            fill="currentColor"
            fillOpacity="0.15"
          />
          <path d="M7.6 11.4h8.8" />
          <path d="M10.4 15.2h3.2" />
        </svg>
      );

    case 'due':
      return (
        <svg {...common}>
          <path
            d="M12 4.2a5.4 5.4 0 0 0-5.4 5.4v3.2L5 15.5h14l-1.6-2.7V9.6A5.4 5.4 0 0 0 12 4.2Z"
            fill="currentColor"
            fillOpacity="0.15"
          />
          <path d="M10 18.6a2.1 2.1 0 0 0 4 0" />
        </svg>
      );

    case 'chart':
      return (
        <svg {...common}>
          <path d="M4.2 19.2h15.6" />
          <rect x="5.8" y="12.5" width="3" height="6.7" rx="1" fill="currentColor" fillOpacity="0.18" />
          <rect x="10.5" y="8.6" width="3" height="10.6" rx="1" fill="currentColor" fillOpacity="0.18" />
          <rect x="15.2" y="5.2" width="3" height="14" rx="1" fill="currentColor" fillOpacity="0.24" />
        </svg>
      );

    case 'quill':
      return (
        <svg {...common}>
          <path
            d="M19.2 4.5c-4.5.3-8.6 2.8-11 7.2l-1.8 3.6 3.6-1.8c4.4-2.4 6.9-6.5 7.2-11Z"
            fill="currentColor"
            fillOpacity="0.22"
          />
          <path d="M14.2 9.8 5 19" />
          <path d="M9.5 19.2h9.2" />
        </svg>
      );

    case 'compass':
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.18" />
          <path
            d="m15.4 8.6-2.2 5-4.6 1.8 2.2-5 4.6-1.8Z"
            fill="currentColor"
            fillOpacity="0.22"
          />
        </svg>
      );
  }
});

/**
 * Subtle brand micro-glyphs for AiLaunchBar chips (crisp 14x14 inline SVG, zero emoji).
 */
export const AiBrandGlyph = memo(function AiBrandGlyph({
  provider,
  className = 'h-3.5 w-3.5',
}: {
  provider: AiProviderId;
  className?: string;
}) {
  const base = {
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className,
  };

  switch (provider) {
    case 'gemini':
      return (
        <svg {...base}>
          <path
            d="M10 2.5C10.9 6.6 13.4 9.1 17.5 10c-4.1.9-6.6 3.4-7.5 7.5-.9-4.1-3.4-6.6-7.5-7.5C6.6 9.1 9.1 6.6 10 2.5Z"
            fill="currentColor"
            fillOpacity="0.22"
          />
        </svg>
      );
    case 'chatgpt':
      return (
        <svg {...base}>
          <circle cx="10" cy="10" r="6.4" fill="currentColor" fillOpacity="0.20" />
          <path d="M7.2 8.2 10 6.5l2.8 1.7v3.6L10 13.5l-2.8-1.7V8.2Z" />
          <path d="M10 3.6v2.9M10 13.5v2.9M4.5 7l2.7 1.2M12.8 11.8l2.7 1.2" />
        </svg>
      );
    case 'claude':
      return (
        <svg {...base}>
          <path d="M10 3v14M3.9 6.5l12.2 7M16.1 6.5l-12.2 7" />
          <circle cx="10" cy="10" r="2.2" fill="currentColor" fillOpacity="0.28" />
        </svg>
      );
    case 'deepseek':
    default:
      return (
        <svg {...base}>
          <path
            d="M3.5 11.4c1.6-3.8 5.2-6 9.4-5.4 1.6.2 2.8.8 3.6 1.6-1 1.1-1.4 2.4-1 3.9.4 1.6-.6 3.4-2.5 4.2-3.4 1.4-7.5-.1-9.5-4.3Z"
            fill="currentColor"
            fillOpacity="0.18"
          />
          <circle cx="12.2" cy="9.2" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
  }
});
