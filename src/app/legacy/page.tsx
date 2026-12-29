import type { Metadata } from 'next';
import { AppShell } from '@/components/AppShell';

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
