'use client';

import { CLAY_ASSETS, type ClayAssetKey } from '@/lib/v2/clay';
import { cx } from './ui';

export interface ClayIconProps {
  name: ClayAssetKey;
  size?: number;
  eager?: boolean;
  alt?: string;
  className?: string;
}

export function ClayIcon({
  name,
  size = 28,
  eager = false,
  alt = '',
  className,
}: ClayIconProps) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] bg-v2-clay-tile',
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden={alt === '' ? true : undefined}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={CLAY_ASSETS[name]}
        width={size}
        height={size}
        alt={alt}
        aria-hidden={alt === '' ? true : undefined}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="h-full w-full object-cover"
      />
    </span>
  );
}
