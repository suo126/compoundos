# CompoundOS Push Scheduler（iOS PWA Web Push companion Worker）

面向 `compoundos.suobai.dpdns.org` 的专属后台推送调度器：**零 npm 依赖、纯 Web Crypto（RFC 8291 / RFC 8292）加密**，用 **SQLite-backed Durable Object 的 `alarm()`** 在指定时间（精确到秒）触发一条系统推送，不需要 Cron 轮询，也不占用主应用 Worker 的打包体积（主应用仍远低于 3 MiB gzip 上限）。

## 为什么是 Durable Object Alarm（而不是 Cron）

| 方案 | 精度 | 免费档成本 | 结论 |
|---|---|---|---|
| **Durable Object `alarm()`（SQLite 后端）** | 精确到秒，按每条日程的 `fire_at` 唤醒 | 免费档支持 SQLite DO（100k req/天、13k GB-s/天、5M rows read/天、100k rows written/天）；每次 `setAlarm` 计 1 行写入 | ✅ 采用。番茄钟 25/45 分钟、组休 60–180 秒都能准点触发 |
| Cron Trigger | 最细 1 分钟，且要轮询空队列 | 每次唤醒都要读库 | ❌ 组间休息 60/90 秒会延迟，且空转耗配额 |
| 主应用 OpenNext Worker 内嵌 DO | — | — | ❌ OpenNext 单 Worker 导出 Durable Object 类需要额外的 `main` 包装与打包改造，风险大；拆成独立 companion Worker 更稳妥 |

> 免费档限制核对（Cloudflare 官方文档，2026-12）：Workers Free plan **只支持 SQLite 存储后端的 Durable Object**（`new_sqlite_classes` migration）；SQLite 存储计费自 2026-01-07 起启用，免费档内置上述每日额度。个人番茄钟/组休的量级（每天几十次 alarm、几百行读写）远低于免费额度。

## 架构

```
iPhone PWA (SettingsModal / PomodoroTimer / RestTimerCard)
   │  POST/DELETE /api/push/schedule (同源、PIN Cookie 鉴权)
   ▼
主应用 Worker (OpenNext, compoundos)
   │  Supabase 读 push_subscriptions；HTTP + Bearer PUSH_SCHEDULER_TOKEN
   ▼
companion Worker (compoundos-push-scheduler)
   ├─ POST /schedule ──► Durable Object「global」SQLite schedules 表 + setAlarm(fire_at)
   ├─ alarm() ──► RFC 8291 加密 + VAPID ES256 签名 ──► 推送服务（Apple/FCM/Mozilla）
   ├─ DELETE /cancel ──► 按 tag / endpoint 删除日程并重排 alarm
   └─ POST /notify ──► 立即发送一条（/api/push/test 用）
```

- **VAPID 私钥只存在 companion Worker**（`VAPID_PRIVATE_KEY` secret），主应用只拿公钥。
- `push_subscriptions`（Supabase）只保存 endpoint + p256dh + auth，不保存通知正文。
- `public/sw.js` 只监听 `push` / `notificationclick`，**没有 fetch 缓存处理器**，不会让新部署卡旧页面。
- 同一 `tag` 后一次调度覆盖前一次：`pomodoro` 与 `fitness-rest` 各最多一条待发。
- 定时到期时如果推送服务返回 404/410（订阅失效），该日程直接删除；网络/5xx 失败最多重试 1 次（5 秒后）。

## 文件

| 路径 | 作用 |
|---|---|
| `src/webpush.mjs` | RFC 8291 `aes128gcm` 加密 + RFC 8292 VAPID JWT（纯 Web Crypto），已用 RFC 8291 Appendix A 测试向量逐字节校验 |
| `src/scheduler.mjs` | `PushScheduler` Durable Object：SQLite 队列表、`alarm()`、重试、`/schedule /cancel /status` |
| `src/index.mjs` | Worker 入口：Bearer 鉴权、参数校验、`/health /schedule /cancel /notify /status` |
| `scripts/generate-vapid-keys.mjs` | 生成 VAPID 密钥对 + `PUSH_SCHEDULER_TOKEN`，**不向终端打印私钥**，写入 0600 权限的 gitignored 文件 |
| `test/webpush.test.mjs` | 单元测试：RFC 8291 向量、随机密钥往返加解密、VAPID 验签、`sendWebPush` 头部与密文 |
| `wrangler.jsonc` | Worker 配置（`new_sqlite_classes` migration、`PUSH_SCHEDULER` DO binding、`VAPID_SUBJECT`） |

## 上线前一次性基础设施步骤（3 步）

> 以下命令都在仓库根目录（`work/compoundos-app`）执行，需要 Node 22+ 与 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 或 `wrangler login`。

### 1) 建 Supabase 表（零破坏，幂等）

在 Supabase SQL Editor 执行 [`supabase/migration_v3_push.sql`](../../supabase/migration_v3_push.sql)（已包含 `GRANT ... TO service_role` 与 `NOTIFY pgrst, 'reload schema'`；启用 RLS 且仅授权 service_role）。

### 2) 生成 VAPID 密钥并部署 companion Worker

```bash
# 生成密钥（写入 gitignored 的 .push-secrets.json / .push-main-secrets.json / .dev.vars，终端只打印公钥）
node workers/push-scheduler/scripts/generate-vapid-keys.mjs

# 上传 companion Worker secrets（VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / PUSH_SCHEDULER_TOKEN）
npx wrangler secret bulk workers/push-scheduler/.push-secrets.json -c workers/push-scheduler/wrangler.jsonc

# 部署 companion Worker（输出类似 https://compoundos-push-scheduler.<你的子域>.workers.dev）
npx wrangler deploy -c workers/push-scheduler/wrangler.jsonc
curl https://compoundos-push-scheduler.<你的子域>.workers.dev/health
```

如果部署时还没有拿到 URL，可先部署再补生成主应用密钥文件：

```bash
node workers/push-scheduler/scripts/generate-vapid-keys.mjs --force \
  --scheduler-url https://compoundos-push-scheduler.<你的子域>.workers.dev
# 注意：--force 会换新 VAPID 密钥，已有订阅需要重新开启；若已生成过，请改用下面手动方式避免换钥：
# 直接编辑 .push-main-secrets.json，填入 PUSH_SCHEDULER_URL 即可。
```

### 3) 给主应用 Worker 写 3 个 secrets 并重新部署主应用

```bash
# VAPID_PUBLIC_KEY、PUSH_SCHEDULER_TOKEN、PUSH_SCHEDULER_URL
npx wrangler secret bulk workers/push-scheduler/.push-main-secrets.json -c wrangler.jsonc
```

然后合并本分支进 `main` 触发 GitHub Actions 自动部署（或手动 `npm run deploy:cf`）。上线后 iPhone 打开主屏幕 PWA → 设置 →「专注与外链」→「iPhone 后台推送提醒」→「开启后台提醒」→「发送一条测试推送」。确认收到后删除本地 `.push-*.json` / `.dev.vars*` 文件。

> 换 VAPID 密钥会让所有旧订阅失效：手机上需先「取消后台提醒」再「开启后台提醒」。

## 主应用 Worker 环境变量

| 变量 | 说明 |
|---|---|
| `VAPID_PUBLIC_KEY` | 与 companion 相同的 base64url 公钥（65 字节未压缩 P-256） |
| `PUSH_SCHEDULER_URL` | companion Worker 地址，末尾不要带 `/` |
| `PUSH_SCHEDULER_TOKEN` | 与 companion 相同的共享 Bearer token（32 字节随机 hex） |

## companion Worker 环境变量 / secrets

| 名称 | 类型 | 说明 |
|---|---|---|
| `VAPID_PUBLIC_KEY` | secret | base64url 未压缩公钥 |
| `VAPID_PRIVATE_KEY` | secret | base64url 32 字节私钥标量（**只在 companion Worker**） |
| `PUSH_SCHEDULER_TOKEN` | secret | 主应用 ↔ companion 共享 Bearer token |
| `VAPID_SUBJECT` | var（`wrangler.jsonc`） | `mailto:` 或 `https:` 联系方式，默认 `https://compoundos.suobai.dpdns.org`，可按需修改 |

## 接口速查（除 `/health` 外都要求 `Authorization: Bearer <PUSH_SCHEDULER_TOKEN>`）

```bash
# 健康检查（公开）
curl https://<companion>/health

# 预约一条 push（fireAt 为 epoch 毫秒；≤ 现在则立即发）
curl -X POST https://<companion>/schedule \
  -H "Authorization: Bearer $PUSH_SCHEDULER_TOKEN" -H "Content-Type: application/json" \
  -d '{
    "tag":"pomodoro","fireAt":1766300000000,
    "notification":{"title":"专注完成 · 编程","body":"45 分钟专注已结束","tag":"pomodoro","url":"/"},
    "subscription":{"endpoint":"https://...","keys":{"p256dh":"...","auth":"..."}},
    "ttl":3600,"urgency":"high"
  }'

# 按 tag / endpoint / all 取消
curl -X DELETE https://<companion>/cancel \
  -H "Authorization: Bearer $PUSH_SCHEDULER_TOKEN" -H "Content-Type: application/json" \
  -d '{"tag":"pomodoro"}'

# 立即发送（测试推送）
curl -X POST https://<companion>/notify \
  -H "Authorization: Bearer $PUSH_SCHEDULER_TOKEN" -H "Content-Type: application/json" \
  -d '{"notification":{"title":"测试","body":"hello","url":"/"},"subscription":{...}}'

# 查看待发日程（不返回订阅密钥）
curl https://<companion>/status -H "Authorization: Bearer $PUSH_SCHEDULER_TOKEN"
```

## 本地测试

```bash
cd workers/push-scheduler
node test/webpush.test.mjs
# 或 dry-run 校验 wrangler 配置 / DO migration（在仓库根目录）
npx wrangler deploy --dry-run --outdir /tmp/push-scheduler-dry -c workers/push-scheduler/wrangler.jsonc
```

## 已知限制 / 诚实提示

- **iOS 16.4+ 且必须添加到主屏幕**（`display-mode: standalone`）才能订阅 Web Push；Safari 标签页内不行。
- **iPhone 侧边静音拨片开启时**，系统推送仍可能被静音（iOS 行为）；建议同时保留横幅/锁屏显示。前台仍由现有 Web Audio 和弦提示音负责。
- 通知点击行为：聚焦已有 CompoundOS 窗口（同源），否则打开 `notification.url`（默认 `/`）。
- iOS 对每个 PWA 的推送订阅随主屏幕图标存在；删除图标/重装后旧订阅会 410，测试推送会自动清理并提示重新开启。
- Durable Object 的 alarm 精度通常为秒级，极端情况下可能延迟数秒（Cloudflare 调度特性）。
