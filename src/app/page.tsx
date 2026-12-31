import { V2App } from '@/components/v2/V2App';

// 让 HTML 按请求动态渲染，避免静态预渲染的 s-maxage=31536000 被边缘缓存
export const dynamic = 'force-dynamic';

/** v2：输出 / 复习 / 知识库 / 健身 + 全局计时器 */
export default function HomePage() {
  return <V2App />;
}
