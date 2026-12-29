// ============================================================================
// Human-Readable UI Copy Mapper (Pure Module — Zero React/DOM/API Changes)
// Translates internal/developer fallback warnings (e.g. unconfigured Supabase
// or env-var hints) into calm, user-facing product language at the UI layer.
// ============================================================================

export type ServiceWarningScope =
  | 'english'
  | 'coding'
  | 'reading'
  | 'fitness'
  | 'vault'
  | 'general';

const INTERNAL_ENV_PATTERN =
  /Supabase|SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|\.env(?:\.local)?|环境变量|migration_[a-z0-9_]+\.sql|表尚未创建|NOTION_TOKEN|NOTION_DATABASE_ID/i;

const FRIENDLY_OFFLINE_DEMO_MESSAGES: Readonly<
  Record<ServiceWarningScope, string>
> = {
  english: '云端词库暂未连接 · 当前展示本地演示数据',
  coding: '云端路线图暂未连接 · 当前处于本地演示模式',
  reading: '云端书架暂未连接 · 当前处于本地演示模式',
  fitness: '云端训练记录暂未连接 · 本地体验模式（组间计时正常可用）',
  vault: '云端档案库暂未连接 · 当前处于本地演示模式',
  general: '云端同步暂未连接 · 当前处于本地体验模式',
};

export function humanizeServiceWarning(
  raw: string | null | undefined,
  scope: ServiceWarningScope = 'general',
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (INTERNAL_ENV_PATTERN.test(trimmed)) {
    return FRIENDLY_OFFLINE_DEMO_MESSAGES[scope];
  }

  return trimmed;
}
