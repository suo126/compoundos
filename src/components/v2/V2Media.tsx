'use client';

import type { V24AssetPath } from '@/lib/v2/v24';
import { cx } from './ui';

/**
 * 轻量 3D .webp 小图标（一槽一图、无外框盒、自动适配暗色亮度）。
 */
export function AssetIcon({
  src,
  alt = '',
  size = 24,
  eager = false,
  className,
}: {
  src: V24AssetPath;
  alt?: string;
  size?: number;
  eager?: boolean;
  className?: string;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading={eager ? undefined : 'lazy'}
      decoding="async"
      aria-hidden={alt === '' ? true : undefined}
      className={cx('v2-asset-icon shrink-0', className)}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * 紧凑圆角头图（单层 1px 细线，无外白框套内灰框）。
 */
export function HeroBanner({
  src,
  alt = '',
  eager = false,
  className,
}: {
  src: V24AssetPath;
  alt?: string;
  eager?: boolean;
  className?: string;
}) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={src}
      alt={alt}
      width={1200}
      height={675}
      loading={eager ? undefined : 'lazy'}
      decoding="async"
      aria-hidden={alt === '' ? true : undefined}
      className={cx('v2-hero-banner block', className)}
    />
  );
}
