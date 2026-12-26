-- ============================================================================
-- CompoundOS V8 — 可选结构演进迁移 SQL（严格幂等）
-- ============================================================================
-- 重要说明：
--   本迁移完全可选！CompoundOS V8 的全部新功能（书籍章节目录地图、编程伴学
--   微笔记与里程碑来源链接、多 AI 排序、英语实验区 URL、原子习惯 If-Then 线索）
--   默认通过现有 `app_settings` 表与浏览器 `localStorage` 兼容层开箱即用，
--   无需执行本 SQL 即可完整运行。
--
-- 若后续希望将目录地图与里程碑来源链接下沉为实体表列，可在 Supabase SQL
-- Editor 中安全重复执行本文件：
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'books'
  ) THEN
    ALTER TABLE public.books
      ADD COLUMN IF NOT EXISTS toc_json JSONB NOT NULL DEFAULT '[]'::jsonb;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'coding_milestones'
  ) THEN
    ALTER TABLE public.coding_milestones
      ADD COLUMN IF NOT EXISTS source_url TEXT;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
