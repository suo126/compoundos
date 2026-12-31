import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';

// 让 HTML 按请求动态渲染，避免静态预渲染的 s-maxage=31536000 被边缘缓存
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'CompoundOS · 旧功能',
};

/**
 * v1 全功能工作台（英语 / 编程 / 阅读 / 周复盘 / 盲盒等），v2 起不在主导航里，
 * 只从「设置 → 旧功能」进入。代码暂留，稳定后再决定是否删除。
 */
export default function LegacyPage() {
  return <AppShell />;
}
