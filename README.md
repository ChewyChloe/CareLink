# CareLink

CareLink 是一套用 LINE 操作的托育管理系統，給居家托育人員（保母）和把孩子交給保母照顧的家長使用

很多保母白天顧孩子連喘口氣的時間都沒有，晚上還得花時間整理寶寶日誌、對帳算托育費，甚至在 LINE 訊息海裡提醒家長補齊用品。CareLink 透過 LINE 官方帳號串聯網頁介面，把紀錄、費用計算跟備品提醒收進同一個地方，照顧當下隨手記，下班就真正下班。

<!-- readme-screenshots:start -->
## 手機版畫面

實際程式的手機版網頁畫面，使用內建合成資料展示。帳單圖呈現尚未加入孩子的空白狀態。

| 今日照護 | 每日時間軸 | 帳單（尚無孩子） |
|:---:|:---:|:---:|
| <a href="docs/screenshots/carelink-home-mobile.png"><img src="docs/screenshots/carelink-home-mobile.png" alt="今日照護" width="260"></a> | <a href="docs/screenshots/carelink-timeline-mobile.png"><img src="docs/screenshots/carelink-timeline-mobile.png" alt="每日時間軸" width="260"></a> | <a href="docs/screenshots/carelink-billing-mobile.png"><img src="docs/screenshots/carelink-billing-mobile.png" alt="帳單（尚無孩子）" width="260"></a> |

<!-- readme-screenshots:end -->

## 可以做什麼

**保母**直接在 LINE 傳文字或語音，例如「小明 10:30 喝奶 150ml」，AI 會整理成一筆紀錄草稿，保母確認後就會儲存。不用填表，也不用開試算表

**家長**在 LINE 裡打開 App，就能看到孩子今天每個時間點做了什麼、保母寫的備註，晚上也會收到當天的每日摘要

**雙方**都能看到依照契約和實際出席算出的帳單，臨托、延托、夜托、假日托育和副食品費用都會逐項列出

### 主要功能

- **LINE 記錄**：用文字或語音記錄喝奶、睡覺、換尿布、量體溫等，AI 先整理成草稿，確認後才會儲存
- **台語語音**：常用的台語詞會整理成正確的紀錄；另外架設台語模型後，聽起來像台語的語音會改用台語模型辨識
- **每日時間軸**：每筆紀錄都有時間，保母可以寫備註，家長可以回饋
- **出席與月曆**：到托、離托紀錄，月曆和月報
- **成長與趨勢**：每月的喝奶、睡眠、換尿布、排便圖表，身高體重變化；和寶寶自己前兩週比，差很多時提醒
- **發展小問題**：到了免費兒童發展篩檢的月齡，用 LINE 分別詢問保母和家長幾個日常觀察，整理成帶去健檢的摘要，不是診斷
- **副食品試吃**：自動整理吃過的食物，吃完兩天內有反應的會列在「留意」
- **餵藥單**：家長填寫藥名、劑量和時間，保母看過後按時提醒，餵完再對一次才回報
- **每日摘要**：晚上把當天的日常紀錄整理好傳給家長
- **即時通知**：生病、受傷、發燒、臨托接送遲到、該帶的用品還沒帶等重要事情，會馬上用 LINE 通知對方；可以設定哪些項目要即時通知，有 LINE 群組時優先發到群組
- **托育安排**：臨托、延托、夜托可以由任一方提出、對方在 LINE 上回覆；可以修改時間或取消；前一天晚上和當天早上會提醒
- **收費與帳單**：每個寶寶各自的收費方式（新寶寶、舊寶寶範本），月結、現金收款、病假退費、佳節禮金，帳單可以匯出 PDF；家長可以回報「我已付款」
- **紙本契約照片**：契約在紙本上簽，App 只存契約照片，上傳時會自動把個資打上馬賽克；家長可以對照收費方式按「和紙本契約一樣」
- **從契約照片帶入收費方式**：讀取遮好個資的契約照片，把月費、延托、臨托、夜托的數字先填寫到表單；沒有讀取到的會列出來，保母核對後自己按儲存。認得社會局「在宅托育服務契約範例」的勾選和手寫條款：逐年調整的延托費、開始餵才收費的副食費、按餐計算的假日餐食、家長請假退費、年終幾個月托育費
- **單筆疑問**：家長對帳單上的某一筆有疑問，可以只詢問那一筆，保母回覆；疑問和回覆跟著帳單留存，也進紀錄驗證
- **簽約前試算**：填寫大概的延托、臨托、夜托次數，照收費方式和下個月的日曆算出一個月大約多少，可以傳給還在考慮的家長
- **月底對帳**：保母填寫自己計算的總額，系統指出差在哪一筆（遺漏、沒有進位、用錯平假日時薪、已收現金）
- **準公共托育補助**：依家庭身分和胎次列出每月補助，帳單和試算上顯示補助後家裡實際負擔；補助由政府匯給家長，保母應收的金額不變
- **文件與期限**：新收托、停托、修改收托時間、孩子得傳染病時，列出要送居家托育服務中心的文件和期限；登記證書換發、健康檢查、在職訓練時數、保險到期前提醒。只提醒，不會替保母送出任何資料
- **假日與颱風假**：接政府行事曆和各縣市停班停課公告，保母也可以自己設定放假日，修改後會通知家長
- **用品交班**：提醒家長要帶的用品，可以取消；推算尿布哪天用完，附比價網站、商店和附近藥局的連結
- **訪視資料**：居托中心來訪視時，把出席、日常紀錄、契約照片整理成一份 PDF
- **紀錄驗證**：每筆紀錄的核對碼接在前一筆後面，被改過就對不上，保母和家長都能核對
- **照片**：紀錄可以附照片
- **邀請與權限**：保母新增寶寶、邀請家長，核對號碼後才啟用；可以移除家長、作廢邀請連結；兩位保母可以成為夥伴，共用全部寶寶
- **隱私**：隱私權政策、服務條款、同意紀錄，可以封存、恢復或刪除資料

## 系統架構

```
LINE 官方帳號
  ├── Webhook（按鈕回傳、文字、語音）
  └── LINE Mini App（LIFF）
         │
    React + Vite + TailwindCSS
         │
    NestJS（單一服務，分成多個模組）
    ├── modules/line              – Webhook、簽章驗證、Flex 訊息
    ├── modules/ai                – AI 整理紀錄、語音轉文字
    ├── modules/care              – 草稿、紀錄、時間軸、月報
    ├── modules/daily-summary     – 每日摘要
    ├── modules/notifications     – 即時通知
    ├── modules/arrangements      – 臨托、延托、夜托
    ├── modules/billing、bills    – 收費方式、帳單計算、PDF、試算、對帳、補助、單筆疑問
    ├── modules/compliance        – 要送居托中心的文件與期限
    ├── modules/calendar          – 政府行事曆、颱風假、保母假日
    ├── modules/handoff           – 用品交班與提醒
    ├── modules/photos            – 照片、契約照片自動遮個資
    ├── modules/wellbeing         – 趨勢、發展小問題、副食品試吃、餵藥單
    ├── modules/visit-pack        – 訪視 PDF、紀錄驗證
    ├── modules/pickup            – 接送
    ├── modules/relationships     – 寶寶、邀請、家長、夥伴保母
    ├── modules/line-groups       – LINE 群組
    ├── modules/settings-commands – LINE 上的設定指令
    ├── modules/privacy           – 隱私、同意、刪除資料
    ├── modules/auth              – LINE 登入、登入狀態、存取權限
    ├── modules/audit             – 修改紀錄
    └── modules/jobs              – 背景工作（提醒、通知、摘要）
         │
    Prisma → PostgreSQL（Supabase）
```

後端是 NestJS，每個功能是一個模組，各有自己的 controller、service 和測試。前端是 React 單頁 App，透過 LIFF 在 LINE 裡打開。資料庫是 PostgreSQL，用 Prisma 存取

## 使用的技術

| 部分 | 技術 |
|---|---|
| 前端 | React 18、Vite、TailwindCSS、LIFF SDK |
| 後端 | NestJS 10、TypeScript、Zod |
| 資料庫 | PostgreSQL、Prisma 5（正式環境用 Supabase） |
| AI | 文字整理：Claude Haiku（沒有設定時改用 Gemini）；語音轉文字：Groq 上的 Whisper，台語再加上 Modal 上的 Breeze-ASR-26（選用） |
| 照片 | Cloudflare R2；圖片處理用 sharp |
| 訊息 | LINE Messaging API、Flex 訊息 |
| 登入 | LINE Login（LIFF），以 cookie 保持登入 |
| 測試 | 後端 Jest，前端 Vitest |
| 部署 | Docker，放在 Render |

## 開始使用

### 需要準備

- Node.js 22
- 已開啟 Messaging API 的 LINE 官方帳號
- LINE Mini App（LIFF）channel
- PostgreSQL 資料庫（本機用 Docker，或 Supabase）
- Anthropic API 金鑰（文字整理、契約照片遮個資）
- Groq API 金鑰（語音轉文字，可以不設定）

### 安裝步驟

1. 下載程式碼

```bash
git clone https://github.com/ChewyChloe/CareLink.git
cd CareLink
```

2. 準備資料庫。在本機開發可以用：

```bash
npm run docker:db:up
```

也可以在設定檔填 `DATABASE_URL`，連到 Supabase

3. 設定後端

```bash
cp backend/.env.example backend/.env
# 填入 LINE 金鑰、AI 金鑰和資料庫網址
```

主要設定如下：

| 變數 | 用途 |
|---|---|
| `DATABASE_URL` | PostgreSQL 連線網址 |
| `DATABASE_URL_UNPOOLED` | 資料庫直連網址，給資料庫更新（migration）用；本機和 `DATABASE_URL` 一樣 |
| `LINE_CHANNEL_SECRET` | LINE Messaging API channel 的密鑰 |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Messaging API channel 的存取權杖 |
| `LINE_PROVIDER_ID` | LINE provider ID |
| `LINE_MESSAGING_CHANNEL_ID` | LINE Messaging API channel ID |
| `LINE_MINI_APP_CHANNEL_ID` | LIFF channel ID |
| `SESSION_SECRET` | 任意字串，至少 32 個字元 |
| `MESSAGE_ENCRYPTION_KEY` | 加密訊息用的金鑰 |
| `FRONTEND_URL` | 前端網址 |
| `ANTHROPIC_API_KEY` | Claude 的金鑰。用來把文字整理成紀錄，也用來幫契約照片遮個資；沒有設定時不能上傳契約照片 |
| `CLAUDE_MODEL` | 要用的 Claude 模型，預設 `claude-haiku-5-5` |
| `GROQ_API_KEY` | Groq 的金鑰，用來把語音轉成文字；沒有設定時改用 Gemini |
| `TAIGI_ASR_URL`、`TAIGI_ASR_TOKEN` | 台語語音辨識服務，可以不設定。做法見 [部署步驟](docs/deploy-render.md) |
| `DIAPER_FORECAST` | 設成 `off` 會關掉尿布用完預測 |
| `GEMINI_API_KEY` | Gemini 的金鑰，備用 |
| `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET` | Cloudflare R2 照片儲存。正式環境沒有設定時，不能上傳照片 |

4. 安裝套件、更新資料庫

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate dev

cd ../frontend
npm install
```

5. 設定前端

```bash
cp frontend/.env.example frontend/.env
# 把 VITE_LIFF_ID 設成你的 LIFF App ID
```

隱私權政策和服務條款上顯示的營運者名稱和聯絡信箱，請用 `VITE_OPERATOR_NAME`、`VITE_OPERATOR_EMAIL` 在部署平台上設定，不要寫進程式碼

6. 啟動

```bash
# 在專案最上層資料夾
npm run dev:backend    # 啟動後端，port 3000
npm run dev:frontend   # 啟動前端，port 5173
```

要測試 LINE Webhook 的話，需要用 localtunnel 或 ngrok 把 port 3000 開放到網路上

### 執行測試

```bash
cd backend
npm test

cd ../frontend
npx vitest run
```

## 資料夾結構

```
CareLink/
├── backend/
│   ├── prisma/              # 資料表結構與資料庫更新紀錄
│   ├── src/
│   │   ├── modules/         # 各功能模組（見上方架構）
│   │   └── main.ts
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── pages/           # 各頁面：時間軸、帳單、月曆等
│   │   ├── features/        # 各功能的畫面元件
│   │   ├── components/      # 共用的畫面元件
│   │   ├── auth/            # 登入與 LIFF
│   │   └── App.tsx          # 頁面路由
│   ├── tests/               # 前端測試
│   └── package.json
├── docs/                    # 部署與設計文件
├── Dockerfile               # 前後端打包成一個映像檔
├── docker-compose.yml       # 本機 PostgreSQL
└── package.json             # 最上層的指令
```

## 部署

- Render 部署步驟：[docs/deploy-render.md](docs/deploy-render.md)
- Docker 映像檔：[docs/deployment.md](docs/deployment.md)
- 每次部署啟動時會自動執行 `prisma migrate deploy`，更新資料庫

## 補助與期限的資料來源

這兩個功能用到的數字都寫在程式裡並標了來源，法規或金額調整時要跟著改：

| 內容 | 來源 | 程式位置 |
|---|---|---|
| 準公共托育補助金額（一般 13,000／14,000／15,000，中低收 +2,000，低收 +4,000） | 衛福部「未滿二歲兒童托育公共化及準公共服務作業要點」，113 年 1 月 1 日起的金額，2026-12-25 查證 | `backend/src/modules/billing/subsidy.ts` |
| 登記證書 6 年、健康檢查每 2 年、在職訓練每年 18 小時、收托異動 7 日內報備 | 《居家式托育服務提供者登記及管理辦法》第 4、12、16 條 | `backend/src/modules/compliance/rules.ts` |
| 記分（只在保母縣市是臺北市時顯示） | 臺北市居家托育人員輔導管理原則（110 年 6 月） | 同上 |

各縣市的準公共收費上限沒有寫進程式，由保母自己填寫契約上的數字。《兒童托育服務法》的全國記點制還沒施行、點數還沒公告，上路後要補進 `rules.ts`
