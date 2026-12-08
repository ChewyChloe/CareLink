# 部署（通用 Docker）

> 用 Render＋Supabase＋Cloudflare R2 上線，照 [deploy-render.md](deploy-render.md) 一步步做。

一個映像檔同時提供 NestJS API 與前端（LINE Mini App），前後端同源，session cookie 不需另外架反向代理。任何能跑 Docker 的平台都可用（Render、Fly.io、Cloud Run、Railway、自有 VPS）。

## 建置

```bash
docker build --build-arg VITE_LIFF_ID=<你的 LIFF ID> -t carelink .
```

`VITE_LIFF_ID` 在建置時寫進前端，換 LIFF ID 要重新建置。

## 執行

```bash
docker run --env-file backend/.env -p 3000:3000 carelink
```

容器啟動時會自動執行 `prisma migrate deploy`。若平台另有 release 步驟負責 migration，設 `RUN_MIGRATIONS=false`。

### 必要環境變數

| 變數 | 說明 |
|---|---|
| `DATABASE_URL` | PostgreSQL（Supabase 用 transaction pooler，加 `?pgbouncer=true`） |
| `DATABASE_URL_UNPOOLED` | migration 用（Supabase 用 session pooler；一般 PostgreSQL 可與上面相同） |
| `FRONTEND_ORIGIN` | 正式 HTTPS 網址，例如 `https://carelink.example.com`；production 必填 |
| `LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`、`LINE_PROVIDER_ID`、`LINE_MESSAGING_CHANNEL_ID`、`LINE_MINI_APP_CHANNEL_ID`；選填 `LINE_LOGIN_CHANNEL_ID`、`LINE_LOGIN_CHANNEL_SECRET`（電腦登入） | LINE Developers Console |
| `SESSION_SECRET` | 32 字元以上隨機字串 |
| `MESSAGE_ENCRYPTION_KEY` | 隨機長字串；上線後不可更改，否則舊訊息讀不出來 |
| `ANTHROPIC_API_KEY`、`CLAUDE_MODEL` | 把文字整理成紀錄（預設 claude-haiku-5-5） |
| `GROQ_API_KEY` | 語音轉文字（LINE 語音訊息、App 按住說話）。沒有時改用 `GEMINI_API_KEY`；都沒有時只能打字 |
| `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET` | Cloudflare R2 存照片；production 沒設時照片功能關閉 |

映像檔預設 `NODE_ENV=production`、`PORT=3000`、`STATIC_DIR=/app/public`。

## 上線後的 LINE 設定

- Messaging API webhook：`https://<網域>/api/webhooks/line`，按 Verify。
- LIFF endpoint：`https://<網域>/`。
- LINE 群組：在 LINE Official Account Manager 的「帳號設定」開啟「允許被加入群組或多人聊天室」。保母在 App 的「LINE 群組」產生綁定碼，貼到群組即可連結；沒連結群組的孩子，提醒照樣發個人訊息。
- 假日：伺服器每天讀人事行政總處的辦公日曆表（data.gov.tw），每 10 分鐘讀一次天然災害停班停課公告（www.dgpa.gov.tw），兩個網址都要能連出去。不想連時設 `HOLIDAY_SYNC=off`，只會用週末和保母自己設定的假日。
- 健康檢查：`https://<網域>/api/health` 應回 `database.status: connected`。

其餘核對項目見 [competition-demo-runbook.md](competition-demo-runbook.md)。

## 本機不用 Docker

照 README 的 Getting started。後端設 `STATIC_DIR=../frontend/dist` 也能由後端直接提供已建置的前端。
