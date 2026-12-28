# CompoundOS V2.0 — 保姆级上线、无损升级与四端配置指南

## 《V2.0 升级操作指引》（已上线 V1.0 用户必看）

如果你已经在 Vercel + Supabase 跑通了 CompoundOS V1.0，**升级到 V2.0 仅需 1 分钟，全程无损、零重建**：

1. **只需在 Supabase SQL Editor 中执行一次 `supabase/migration_v2.sql` 即可无损升级**：
   - 打开你的现有 Supabase 项目 → 左侧菜单 **SQL Editor** → **New query**。
   - 完整复制本仓库的 [`supabase/migration_v2.sql`](supabase/migration_v2.sql) 全部内容并粘贴，点击 **Run**（脚本严格幂等，可安全重复执行，**绝不清空或破坏任何 V1 历史数据**）。
   - 执行后将增量创建 6 张 V2 专属表并自动写入 10 条可编辑编程路线图初始节点：
     - `vocab_cards`（英语四分池 SRS 词库：四级错词 / 编程专业 / 推文表达 / 日常高频）
     - `coding_milestones`（可视化编程通关路线图，表为空时自动预置 10 条实战节点）
     - `books`（在读书架与页码进度）
     - `reading_inbox`（10 秒金句与推文闪记箱）
     - `workout_logs`（力量训练与 Epley 1RM PR 突破记录）
     - `fitness_daily`（每日训练分化、体重趋势与蛋白粉/肌酸补剂打卡）
2. **无需重建项目，也无需改动任何现有密钥**：
   - **无需**重建 Supabase 或 Vercel 项目；
   - **无需**修改已配置的 `SUPABASE_*`、`APP_ACCESS_PIN`、`NOTION_TOKEN`、`NOTION_DATABASE_ID`、`GOOGLE_*` 或 `N8N_WEBHOOK_URL` 环境变量。
3. **推送代码触发 Vercel 自动更新并冒烟验收**：
   - 将最新 `main` 分支推送到 GitHub 后，Vercel 会自动构建部署 V2.0。
   - 部署完成后可运行升级版冒烟脚本一键核验 V1 + V2 全部 11 项核心链路：
     ```bash
     BASE_URL=https://你的域名.vercel.app APP_ACCESS_PIN=你的PIN码 node scripts/smoke-test.mjs --strict
     ```

> **全新部署 / 全量迁移提示**：完整数据库初始化与升级顺序请按 [`supabase/README.md`](supabase/README.md) 依次执行（`schema.sql` → `migration_v2.sql` → `migration_v3_push.sql` → `migration_v4_security_rls.sql` → `migration_v5_atomic_and_v8.sql` → `migration_v6_reliability_and_security.sql`，全部严格幂等）。

---

本指南带你从零完成 **Supabase 数据库 → Notion 知识库 → Google Sheets/Docs 冷存档 → Vercel 一键上线 → 手机 PWA 桌面安装 → n8n 进阶自动化** 全流程配置。

> **渐进式启动提示**：只有 **第 1 步（Supabase）** 和 **PIN 码** 是必填项；Notion、Google Workspace 和 n8n 均为**热插拔可选通道**——未配置时系统会自动标记为 `skipped` 跳过，完全不影响主流程使用。

---

## 第 1 步：Supabase 建项目并初始化数据表（必填）

1. 打开 [Supabase Dashboard](https://supabase.com/dashboard) 并登录，点击 **New project**。
2. 填写项目名称（如 `compoundos`）、设置数据库密码、选择离你较近的 Region（例如 `Singapore` 或 `Tokyo`），点击 **Create new project** 等待约 1 分钟初始化完成。
3. 在左侧菜单点击 **SQL Editor** → 点击 **New query**。
4. 打开本仓库的 `supabase/schema.sql`，**全选复制全部 SQL 代码**，粘贴到 SQL Editor 中，点击右下角 **Run**（或 `Cmd/Ctrl + Enter`）。
   - 执行成功后将自动创建以下 5 张表及索引、触发器和默认种子数据（脚本幂等，可安全重复执行）：
     - `focus_sessions`（番茄钟与专注时长记录）
     - `daily_logs`（每日战利品小票与结账原始 JSON 归档）
     - `vocab_queue`（英语待练生词队列）
     - `app_settings`（默认写入 `english_site_url` 与 `daily_targets_json`）
     - `user_stats`（初始化唯一用户行 `id = 1`，赠送 1 枚每周护盾）
5. 获取 API 凭证：
   - 点击左侧 **Project Settings**（齿轮图标）→ **API**（或 **API Keys**）。
   - 复制 **Project URL**（形如 `https://xxxxxxxxxxxx.supabase.co`）→ 填入环境变量 `SUPABASE_URL`。
   - 复制 **service_role** 密钥（Secret Key）→ 填入环境变量 `SUPABASE_SERVICE_ROLE_KEY`。

> **安全提醒**：`SUPABASE_SERVICE_ROLE_KEY` 拥有服务端完整读写权限，仅在 Next.js Server API Route 中读取，**严禁**添加 `NEXT_PUBLIC_` 前缀，也**切勿**将 `.env.local` 提交到 Git。

---

## 第 2 步：Notion 创建 `Knowledge_Cards` 数据库并绑定 Integration（推荐）

配置后，每次结账会自动在 Notion 写入知识复利卡片，并驱动首页的 **「3 分钟旧知盲盒」** 艾宾浩斯间隔复习（1/3/7/14/30 天）。

### 2.1 创建数据库与精确字段

在 Notion 中新建一个 **Full page Database**，命名为 `Knowledge_Cards`，并严格按照下表配置 **9 个属性列**（**列名区分大小写，请一字不差**）：

| 字段名（Name） | 字段类型（Type） | 说明 / 选项 |
| :--- | :--- | :--- |
| `Title` | **Title**（标题） | 将 Notion 默认的 `Name` 列直接重命名为 `Title` |
| `Pillar` | **Select**（单选） | 建议预建选项：`english`、`coding`、`reading`、`thinking`、`fitness` |
| `Takeaways` | **Text**（文本） | 核心收获要点（自动编号换行写入） |
| `ActionScenario` | **Text**（文本） | 具体可迁移的行动与应用场景 |
| `ReviewQuestion` | **Text**（文本） | 主动回忆考题（旧知盲盒正面显示） |
| `Tags` | **Multi-select**（多选） | 检索关键词标签（自动创建新选项） |
| `ReviewStage` | **Number**（数字） | 复习阶段（初始为 `0`，记住后依次递增推进间隔） |
| `NextReviewDate` | **Date**（日期） | 下次到期复习日期（盲盒按 `NextReviewDate <= 今天` 升序拉取） |
| `GoogleDocURL` | **URL**（链接） | 若同时启用了 Google Docs，系统会自动回填当月冷存档文档链接 |

### 2.2 创建 Internal Integration 并授权给数据库

1. 访问 [Notion Integrations](https://www.notion.so/profile/integrations)，点击 **New integration**。
2. 名称填写 `CompoundOS`，关联你的 Workspace，Capabilities 保持默认勾选（Read / Update / Insert content），点击 **Save**。
3. 复制生成的 **Internal Integration Secret**（通常以 `ntn_` 或 `secret_` 开头）→ 填入环境变量 `NOTION_TOKEN`。
4. **关键授权步骤（最容易漏）**：
   - 回到刚刚建好的 `Knowledge_Cards` 数据库页面。
   - 点击右上角 **`...`** → **Connections（连接）** → 搜索并选中 `CompoundOS` → 点击 **Confirm**。
5. 获取数据库 ID：
   - 查看 `Knowledge_Cards` 浏览器地址栏，格式通常为：
     `https://www.notion.so/<workspace>/<32位DatabaseID>?v=<ViewID>`
   - 复制 `?v=` 之前那段 **32 位字母数字字符串** → 填入环境变量 `NOTION_DATABASE_ID`。

---

## 第 3 步：Google Cloud Service Account + Sheets/Docs/Drive 零过期归档（可选）

CompoundOS 使用 Google Service Account JWT 鉴权，**永久免刷新、不会出现 OAuth Token 过期失效**。

### 3.1 创建项目并启用 3 个 API

1. 登录 [Google Cloud Console](https://console.cloud.google.com/)，新建一个项目（如 `compoundos`）。
2. 在左侧导航进入 **APIs & Services（API 和服务） → Library（库）**，依次搜索并点击 **Enable（启用）** 以下 **全部 3 个 API**：
   - **Google Sheets API**
   - **Google Docs API**
   - **Google Drive API**

### 3.2 创建 Service Account 并下载 JSON 私钥

1. 进入 **IAM & Admin → Service Accounts（服务账号）**，点击 **Create Service Account**。
2. 名称填写 `compoundos-bot`，点击 **Create and Continue** → 直接点击 **Done**。
3. 点击刚创建的服务账号邮箱 → 切换到 **Keys（密钥）** 标签页 → **Add Key → Create new key → JSON → Create**。
4. 用文本编辑器打开下载的 `.json` 文件，找到这两个字段：
   - `"client_email"`（形如 `compoundos-bot@xxxx.iam.gserviceaccount.com`）→ 填入 `GOOGLE_CLIENT_EMAIL`。
   - `"private_key"`（以 `-----BEGIN PRIVATE KEY-----` 开头）→ 填入 `GOOGLE_PRIVATE_KEY`。

### 3.3 共享 Google Sheet 与 Drive 冷存档文件夹（务必设为 Editor！）

> **重点提醒**：Service Account 本质上是一个独立的机器人账号，**必须手动将目标表格和文件夹共享给它的邮箱，且权限必须设为 `Editor（编辑者）`**，否则会报 `403 Permission denied`！

1. **配置 Google Sheets 流水账**：
   - 在 Google Drive 新建一个空白表格（如 `CompoundOS_流水账`）。
   - 点击右上角 **Share（共享）** → 粘贴你的 `GOOGLE_CLIENT_EMAIL` → 权限选择 **Editor（编辑者）** → 取消勾选“通知用户”后保存。
   - 从浏览器地址栏复制表格 ID（`https://docs.google.com/spreadsheets/d/`**`<这里就是 GOOGLE_SHEET_ID>`**`/edit`）→ 填入 `GOOGLE_SHEET_ID`。
   - *说明：首次结账时，系统会自动创建 `Daily_Logs` 与 `Knowledge_Index` 两张工作表并写入表头，无需手动建列。*
2. **配置 Google Docs 按月冷存档**：
   - 在 Google Drive 新建一个文件夹（如 `CompoundOS_冷存档`）。
   - 右键该文件夹 → **Share（共享）** → 粘贴你的 `GOOGLE_CLIENT_EMAIL` → 权限选择 **Editor（编辑者）** → 保存。
   - 打开该文件夹，从地址栏复制文件夹 ID（`https://drive.google.com/drive/folders/`**`<这里就是 GOOGLE_DOCS_FOLDER_ID>`**）→ 填入 `GOOGLE_DOCS_FOLDER_ID`。
   - *说明：系统会自动在该目录下创建/追加名为 `CompoundOS_冷存档_YYYY-MM` 的月度聚合文档。*

---

## 第 4 步：Vercel 一键部署与环境变量清单

1. 将本仓库代码推送到你的 GitHub 私有或公开仓库。
2. 登录 [Vercel](https://vercel.com/new) → **Import Git Repository** → 选择 `compoundos` 仓库（Vercel 会自动识别为 Next.js 项目，Build Command 保持 `npm run build` 即可）。
3. 展开 **Environment Variables**，按下方清单逐条填入：

| 环境变量名 | 必填 | 来源与填写格式说明 |
| :--- | :---: | :--- |
| `SUPABASE_URL` | **是** | 第 1 步 Supabase Project URL（`https://xxx.supabase.co`） |
| `SUPABASE_SERVICE_ROLE_KEY` | **是** | 第 1 步 Supabase `service_role` 密钥 |
| `APP_ACCESS_PIN` | **生产必填** | 自定义个人解锁口令（建议 ≥8 位）；生产环境未配置时默认 **Fail-Closed 拒绝访问** |
| `APP_SESSION_SECRET` | **生产必填** | 至少 32 字符随机密钥（如 `openssl rand -hex 32`），用于签发 v3 HMAC 会话 Cookie；生产缺失将锁定（503） |
| `APP_API_TOKEN` | 否 | 可选独立机器/脚本调用令牌（≥32 字符），用于 CI 冒烟脚本或自动化工具请求头认证（业务路由不再接受明文 PIN 请求头） |
| `APP_TIMEZONE` | 否 | 统计每日进度的时区，默认 `Asia/Shanghai` |
| `NOTION_TOKEN` | 否 | 第 2 步 Notion Integration Secret（`ntn_...`） |
| `NOTION_DATABASE_ID` | 否 | 第 2 步 `Knowledge_Cards` 32 位数据库 ID |
| `GOOGLE_CLIENT_EMAIL` | 否 | 第 3 步 Service Account `client_email` |
| `GOOGLE_PRIVATE_KEY` | 否 | 第 3 步 `private_key`（在 Vercel 中直接粘贴原始带 `\n` 字符串即可，代码会自动兼容处理转义换行与首尾引号） |
| `GOOGLE_SHEET_ID` | 否 | 第 3 步 Google Sheet ID |
| `GOOGLE_DOCS_FOLDER_ID` | 否 | 第 3 步 Google Drive 文件夹 ID |
| `N8N_WEBHOOK_URL` | 否 | 第 6 步 n8n Webhook 接收地址 |

4. 点击 **Deploy**，约 1~2 分钟即可拿到专属 HTTPS 域名（如 `https://compoundos.vercel.app`）。
5. **上线后一键验收**：在本地终端运行冒烟测试脚本验证线上全接口（包含脏 Gemini JSON 结账解析）：
   ```bash
   BASE_URL=https://你的域名.vercel.app APP_ACCESS_PIN=你的PIN码 node scripts/smoke-test.mjs --strict
   ```

---

## 第 5 步：手机端添加到主屏幕（原生级 PWA 体验）

CompoundOS 已内置 `manifest.json`、192/512/180 高清图标、`standalone` 全屏声明与 iOS 状态栏/底部安全区适配。

### iOS（iPhone / iPad）
1. **务必使用系统自带 Safari 浏览器**打开你的 CompoundOS 网址（微信/QQ 内置浏览器不支持安装 PWA）。
2. 点击底部工具栏中间的 **分享图标**（方框带向上箭头 `□↑`）。
3. 向下滑动菜单，点击 **「添加到主屏幕（Add to Home Screen）」**。
4. 确认图标名称为 `CompoundOS`，点击右上角 **「添加」**。
5. 回到桌面点击 CompoundOS 图标打开——顶部无浏览器地址栏，底部浮动「番茄钟 + 结账/快记」操作舱自动避开 Home Indicator，享受原生 App 手感。

### Android（Chrome / Edge）
1. 使用 **Chrome** 浏览器打开你的 CompoundOS 网址。
2. 点击右上角菜单 **`⋮`** → 选择 **「安装应用（Install app）」** 或 **「添加到主屏幕（Add to Home screen）」**。
3. 点击 **「安装」** 确认，等待数秒后即可从桌面直接全屏启动。

---

## 第 6 步（进阶练手）：接入 `N8N_WEBHOOK_URL` 扩展自动化工作流

CompoundOS 在每次结账完成后，会通过 Next.js `after()` 以 **非阻塞 + 5 秒超时** 的方式向 `N8N_WEBHOOK_URL` 推送标准 JSON（即使 n8n 离线或超时，也绝不影响主流程结账成功）。

### 6.1 在 n8n 中创建 Webhook 接收节点

1. 打开你的 n8n 实例（自托管或 n8n Cloud），点击 **Create Workflow**。
2. 点击 `+` 添加触发器节点，搜索并选择 **Webhook**。
3. 配置 Webhook 节点参数：
   - **HTTP Method**：`POST`
   - **Path**：`compoundos-checkout`
   - **Authentication**：`None`（如需鉴权可在 URL query 中附加自定义秘钥）
   - **Respond**：`Immediately`（确保毫秒级响应，不触发 5s 超时）
4. 复制节点顶部的 **Production URL**（开发调试阶段可先点 `Listen for test event` 用 Test URL），例如：
   `https://your-n8n.domain/webhook/compoundos-checkout`
5. 在本地 `.env.local` 或 Vercel 环境变量中填入 `N8N_WEBHOOK_URL`，保存并重新部署（Vercel 需触发 Redeploy 生效）。
6. 回到 n8n 点击右上角 **Active** 开关启用工作流。

### 6.2 n8n 实际收到的真实结账 JSON 结构

你在 CompoundOS 点一次「结账打卡」或运行 `node scripts/smoke-test.mjs` 后，n8n Webhook 节点会收到如下标准 Payload：

```json
{
  "event": "compoundos.checkout",
  "mode": "gemini_json",
  "log_id": "550e8400-e29b-41d4-a716-446655440000",
  "log_date": "2026-12-18",
  "created_at": "2026-12-18T12:30:00.000Z",
  "xp_earned": 30,
  "grand_slam_triggered": false,
  "duration_minutes": 45,
  "notion_url": "https://www.notion.so/...",
  "doc_ref": "https://docs.google.com/document/d/.../edit",
  "payload": {
    "title": "Promise.allSettled 并发写隔离与幂等护盾设计",
    "pillar": "coding",
    "takeaways": [
      "主通道 Supabase 先落库再并发同步外部通道",
      "Promise.allSettled 隔离多端写入异常"
    ],
    "action_scenario": "设计多系统写入接口时隔离非核心副作用",
    "review_question": "为什么多端同步不能直接使用 Promise.all？",
    "loot_summary": "掌握主库优先 + 四路隔离 + 非阻塞 Webhook 范式",
    "tags": ["并发控制", "高可用", "Next.js"],
    "source_type": "coding",
    "full_notes": "## 根因剖析\n..."
  }
}
```

### 6.3 推荐练手扩展思路

- **即时战报推送**：Webhook → `Telegram / 飞书 / 企业微信 / Slack` 节点，把 `{{ $json.body.payload.loot_summary }}` 与 `+{{ $json.body.xp_earned }} XP` 推送到私人频道。
- **全满贯庆祝触发器**：Webhook → `IF` 节点判断 `{{ $json.body.grand_slam_triggered }} === true` → 发送特别烟花祝贺或触发智能家居灯光。
- **双链笔记同步**：Webhook → `HTTP Request` 将 `full_notes` 与 `tags` 同步到 Flomo / Obsidian Git / Readwise / Anki。
