# CompoundOS Supabase SQL 迁移执行顺序

所有脚本均严格幂等（可安全重复执行，不破坏历史数据）。请在 Supabase Dashboard → **SQL Editor** 中按以下顺序依次执行：

| 顺序 | 文件 | 必填 | 主要内容 |
| :---: | :--- | :---: | :--- |
| 1 | [`schema.sql`](./schema.sql) | **必填** | 核心 5 表（`focus_sessions`、`daily_logs`、`vocab_queue`、`app_settings`、`user_stats`）与默认种子数据 |
| 2 | [`migration_v2.sql`](./migration_v2.sql) | **必填** | 6 张领域表（`vocab_cards`、`coding_milestones`、`books`、`reading_inbox`、`workout_logs`、`fitness_daily`）与 10 条默认编程路线图 |
| 3 | [`migration_v3_push.sql`](./migration_v3_push.sql) | 推送必填 | Web Push 订阅表 `push_subscriptions` |
| 4 | [`migration_v4_security_rls.sql`](./migration_v4_security_rls.sql) | **必填** | 全量核心表启用 RLS 并收紧 `anon`/`authenticated` 权限，仅保留 `service_role` 服务端读写；补充 `daily_logs` 联合索引与 GIN 索引 |
| 5 | [`migration_v5_atomic_and_v8.sql`](./migration_v5_atomic_and_v8.sql) | **必填** | `sync_outbox`、`weekly_commitments` 表；行锁原子 RPC `apply_xp_and_grand_slam_atomic` 与 `reorder_coding_milestones_atomic` |
| 6 | [`migration_v6_reliability_and_security.sql`](./migration_v6_reliability_and_security.sql) | **必填** | 持久化限流表 `auth_rate_limits`；`daily_logs`/`focus_sessions` 幂等唯一索引 + 事务结账 RPC `checkout_log_and_xp_atomic` / `pomodoro_session_and_xp_atomic`；`fitness_daily.supplement_bonus_awarded` 回填与 `vocab_cards` 唯一索引 |
| 可选 | [`migration_v4_v8.sql`](./migration_v4_v8.sql) | 可选 | 历史可选迁移：为 `books` / `coding_milestones` 预留实体列 `toc_json` / `source_url`（默认功能通过 `app_settings` 开箱即用，无需强制执行） |

> **命名说明**：历史上存在 `migration_v4_security_rls.sql`（RLS 安全加固，必填）与 `migration_v4_v8.sql`（可选实体列扩展）两个 `v4_` 前缀文件。为保持已发布文档与回滚路径兼容，保留原文件名并在本表明确区分执行顺序。
