# 上線步驟：Render＋Supabase＋Cloudflare R2

照順序做，大約 40 分鐘。每一步拿到的值先存在自己的密碼管理器或記事本，**不要貼到聊天裡**；最後一次填進 Render。

| 用途 | 平台 | 費用 |
|---|---|---|
| 網站與後端 | Render（新加坡） | 免費 |
| 資料庫 | Supabase（新加坡） | 免費 |
| 照片 | Cloudflare R2 | 10 GB 內免費 |
| 文字整理成紀錄 | Anthropic（Claude Haiku 5.5） | 依用量計費，可設每月上限 |
| 語音轉文字 | Groq（Whisper） | 有免費額度 |
| 讓免費主機不睡著 | cron-job.org | 免費 |

## 0. 政策與條款

經營者名稱與聯絡信箱填在 Render 的 `VITE_OPERATOR_NAME`、`VITE_OPERATOR_EMAIL`（第 6 步），會出現在隱私權政策、服務條款和「隱私與資料」頁。不寫進程式碼，因為這個 repo 是公開的。政策或條款內容改了，要把 `operator.ts` 的 `NOTICE_VERSION` 和 `backend/src/modules/privacy/privacy.constants.ts` 的 `NOTICE_VERSION` 一起改成新日期，所有人下次打開時會再同意一次。

---

## 1. Supabase：資料庫

1. 到 supabase.com 註冊，按 **New project**。
2. Name 填 `carelink`；Database Password 按 **Generate a password**，把密碼記下來；Region 選 **Southeast Asia (Singapore)**。按 **Create new project**，等它建好。
3. 上方按 **Connect**。
4. 找 **Transaction pooler**（port 是 **6543**），複製那串網址，把 `[YOUR-PASSWORD]` 換成剛才的密碼，最後加上 `?pgbouncer=true&connection_limit=5`。這是 **DATABASE_URL**。
5. 找 **Session pooler**（同一個主機，port 是 **5432**），一樣換掉密碼。這是 **DATABASE_URL_UNPOOLED**（建立資料表用）。

> 不要用標著 Direct connection 的那串：它只走 IPv6，Render 連不到。

資料表不用自己建，Render 第一次啟動時會自動建好。

## 2. Cloudflare R2：照片

1. 到 dash.cloudflare.com 註冊並登入，左邊選 **R2 Object Storage**。第一次要綁信用卡，10 GB 內不收費。
2. 按 **Create bucket**，名稱填 `carelink-photos`，位置選 **Asia-Pacific**，按建立。不要開 Public access，照片由後端驗證身分後才給看。
3. 回 R2 首頁，右邊記下 **Account ID**。這是 **R2_ACCOUNT_ID**。
4. 按 **Manage API tokens** → **Create API token**：權限選 **Object Read & Write**，限定到 `carelink-photos` 這個 bucket，按建立。
5. 畫面只會顯示一次：**Access Key ID** 是 **R2_ACCESS_KEY_ID**，**Secret Access Key** 是 **R2_SECRET_ACCESS_KEY**。

## 3. Anthropic：文字整理

1. 到 console.anthropic.com 登入。
2. **Billing** 先儲值（最低 5 美元就夠測試很久）。如果你有 Claude Max 或 Team 方案，先看 Billing 裡有沒有每月贈送的 API 額度。
3. 建議到 **Limits** 設每月花費上限，例如 10 美元。
4. **API Keys** → **Create Key**，名稱填 `carelink`。這是 **ANTHROPIC_API_KEY**（`sk-ant-` 開頭）。

## 4. Groq：語音轉文字

1. 到 console.groq.com 登入。
2. **API Keys** → **Create API Key**。這是 **GROQ_API_KEY**（`gsk_` 開頭）。

## 5. LINE

到 developers.line.biz，在你的 Provider 下：

| 值 | 在哪裡 |
|---|---|
| **LINE_PROVIDER_ID** | Provider 的 **Settings** → Provider ID |
| **LINE_MESSAGING_CHANNEL_ID** | Messaging API channel → **Basic settings** → Channel ID |
| **LINE_CHANNEL_SECRET** | 同一頁的 Channel secret |
| **LINE_CHANNEL_ACCESS_TOKEN** | Messaging API channel → **Messaging API** 分頁最下面，Channel access token（long-lived）按 Issue |
| **LINE_MINI_APP_CHANNEL_ID** | LINE Mini App channel → **Basic settings** → Channel ID 有 Developing／Review／Published 三個：測試期間用 **Developing** |
| **LINE_LOGIN_CHANNEL_ID**、**LINE_LOGIN_CHANNEL_SECRET** | 選填，電腦登入用：同一個 Provider 裡的 **LINE Login** channel → **Basic settings** 的 Channel ID 和 Channel secret（見下方「電腦登入」） |
| **VITE_LIFF_ID** | 同一個 channel 的 LIFF ID，長得像 `2011632269-AbCdEfGh`。也要拿 **Developing** 那個，和上面的 Channel ID 同一階段 |

開發版只有被加進名單的人打得開：在 Mini App channel 的 **Roles** 把要測試的保母、家長加為 **Tester**，對方在 LINE 按接受。之後正式上架，再把這兩個值換成 **Published** 那一組，按 Save, rebuild, and deploy。

Endpoint URL 先隨便填，第 8 步再改成正式網址。

## 6. Render：建立網站

1. 確認要上線的程式已經在 GitHub 的 `master` 分支上（`render.yaml` 要在裡面）。
2. 到 render.com 用 GitHub 登入，讓 Render 讀得到 `ChewyChloe/CareLink` 這個 repo。
3. 按 **New** → **Blueprint**，選 `CareLink` repo，分支選 `master`。
4. Render 會讀 `render.yaml`，列出要填的值。照下表填，填完按 **Apply**：

| 變數 | 填什麼 |
|---|---|
| DATABASE_URL | 第 1 步第 4 點 |
| DATABASE_URL_UNPOOLED | 第 1 步第 5 點 |
| FRONTEND_ORIGIN | `https://carelink.onrender.com`（名稱被用走時，Render 會加尾碼；建好後到服務頁左上角看實際網址，不同就回來改） |
| VITE_LIFF_ID、LINE_… 五個 | 第 5 步 |
| VITE_OPERATOR_NAME、VITE_OPERATOR_EMAIL | 經營者名稱、聯絡信箱（改了要重新建置） |
| ANTHROPIC_API_KEY | 第 3 步 |
| GROQ_API_KEY | 第 4 步 |
| TAIGI_ASR_URL、TAIGI_ASR_TOKEN | 選填，見下方「台語語音」；沒有就留空 |
| R2_ACCOUNT_ID、R2_ACCESS_KEY_ID、R2_SECRET_ACCESS_KEY | 第 2 步 |

`SESSION_SECRET` 和 `MESSAGE_ENCRYPTION_KEY` 由 Render 自動產生，不用填。**之後不要改 MESSAGE_ENCRYPTION_KEY**，改了以前存的訊息會讀不出來。

5. 第一次建置約 5–10 分鐘。**Logs** 出現 `CareLink Backend running` 就好了。
6. 之後改了任何變數，按 **Save, rebuild, and deploy**（改 `VITE_LIFF_ID` 一定要重新建置）。

## 7. 檢查

瀏覽器打開 `https://<你的網址>/api/health`，看到 `"database":{"status":"connected"}` 就是連上資料庫了。

## 8. 回 LINE 填正式網址

1. Messaging API channel → **Messaging API** 分頁：
   - Webhook URL 填 `https://<你的網址>/api/webhooks/line`，按 **Verify** 要顯示 Success。
   - 打開 **Use webhook**。
2. LINE Official Account Manager → 回應設定：關掉「自動回應訊息」，避免和 CareLink 的回覆重複。
3. 帳號設定：打開「允許被加入群組或多人聊天室」。
4. LIFF / Mini App 的 **Endpoint URL** 填 `https://<你的網址>/`。

## 9. cron-job.org：讓免費主機不睡著

Render 免費方案 15 分鐘沒人用就會睡著，睡著時每日摘要和提醒都不會發，醒來要等快一分鐘。

1. 到 cron-job.org 註冊。
2. **Create cronjob**：URL 填 `https://<你的網址>/health`，執行間隔選 **Every 10 minutes**，存檔。

這樣一個月大約用 730 小時，在 Render 免費的 750 小時內。之後要正式使用，建議改成 Render Starter（每月 7 美元），就不用 cron-job.org，也不會有冷啟動。

## 10. 試一次

1. 手機用 LINE 加官方帳號為好友，從選單打開 CareLink，用保母身分登入。
2. 新增寶寶，傳一句「11:40 喝奶 150」給官方帳號，App 裡應該出現待確認的紀錄。
3. 傳一則語音試試語音轉文字；在記錄裡加一張照片，確認照片看得到。

有問題先看 Render 的 **Logs**；紀錄裡不會出現訊息內容或金鑰。

### 電腦登入

LINE 迷你 App 只能在手機 LINE 裡登入，在電腦會出現「請用 LINE 掃描行動條碼」。電腦改用一個 LINE Login channel 登入：

1. LINE Developers → 跟另外兩個 channel **同一個 Provider** → **Create a new channel** → **LINE Login**。App types 勾 **Web app**。
2. 進這個 channel → **LINE Login** 分頁 → **Callback URL** 填 `https://<你的網址>/api/auth/line-web/callback`。
3. **Basic settings** 的 Channel ID 和 Channel secret 填進 Render 的 `LINE_LOGIN_CHANNEL_ID`、`LINE_LOGIN_CHANNEL_SECRET`。
4. channel 狀態是 Developing 時只有 Roles 裡的人能登入；要給家長用，把它改成 **Published**。

`FRONTEND_ORIGIN` 也要是你的 https 網址。之後在電腦 LINE 點卡片或選單，會用瀏覽器打開，按「以 LINE 登入」即可。

### 圖文選單（聊天室下方的六格按鈕）

每次部署啟動時，主機會自動把 `backend/assets/richmenu/` 裡的選單圖和按鈕連結上傳到 LINE；LINE 上已經是同一版就跳過。Logs 會出現 `rich menu`、`rich menus are up to date` 或 `parent menu is now the default`。

- 需要 `LINE_CHANNEL_ACCESS_TOKEN` 和 `VITE_LIFF_ID` 都已設定。
- 用程式設定的選單會蓋過 LINE 官方帳號管理後台裡設定的選單；後台那份可以留著，也可以刪掉。
- 想改圖：換 `backend/assets/richmenu/icons/` 的圖或改 `scripts/render-rich-menu.mjs`，執行 `node scripts/render-rich-menu.mjs` 重畫，推上去就會更新。
- 不想自動上傳：環境變數加 `RICH_MENU_SETUP=false`。

---

## 費用

- 文字整理依 Anthropic 用量計費，單價見 Anthropic 官網的 Pricing 頁。一位保母的量很小，第 3 步設的每月上限可以防止意外。實際花費在 console.anthropic.com 的 **Usage** 看得到。
- 語音在 Groq 免費額度內。
- 其他都是免費方案。

## 台語語音（選填）

平常的語音用 Groq 上的 Whisper。它聽不太懂台語，所以可以再接一個台語模型 `MediaTek-Research/Breeze-ASR-26`（Apache-2.0，可以商用）。我們把它架在 [Modal](https://modal.com)：有人說話才開機，沒人用就關機，不計費。

1. 到 modal.com 註冊並綁定付款方式，在 Usage & Billing 把 Workspace budget 設成 30 美元以內。每月有 30 美元免費額度，超過會自動扣款，所以上限一定要設。
2. 打開 [架設筆記本](https://colab.research.google.com/github/ChewyChloe/CareLink/blob/master/docs/notebooks/deploy_modal.ipynb)，照順序按每一格。會打指令的人也可以直接 `modal deploy asr-service/modal_app.py`。
3. 在 Render 填 `TAIGI_ASR_URL`（筆記本會印出來）和 `TAIGI_ASR_TOKEN`（Modal 的 Proxy Token，兩段用小數點接起來：`wk-….ws-…`；要在 Manage Environments 勾選 `main`，沒勾會被拒絕）。

接上以後：

- 每一則語音兩個模型都會聽，再挑比較像照護紀錄的那一份，差不多時用台語模型的。
- 兩個模型聽到的數字不一樣時，會請保母看一下再存。LINE 群組裡平常會直接存，這時改成私訊確認卡給說話的人。
- 主機關機後，下一句要等它醒來。在 App 裡最多多等 12 秒（Whisper 聽起來不對勁時 45 秒），來不及就先用 Whisper 的；LINE 語音最多等 90 秒。Demo 前先傳一則語音叫醒它。
- 開機一次加上 2 分鐘待命大約 0.03 美元（依 2026-12 的 T4 單價估算），實際花費看 Modal 的 Usage 頁。

想換模型或再比較一次，用 [Colab 測試筆記本](https://colab.research.google.com/github/ChewyChloe/CareLink/blob/master/docs/notebooks/taigi_asr_test.ipynb) 錄 25 句（Whisper、Breeze-ASR-26、BlackBear-ASR）。也接得上別的主機：Hugging Face 的 Inference Endpoint，或網址結尾是 `/audio/transcriptions` 的服務，網址一定要是 https。改用 Modal 以外的公司時，先改 `frontend/src/legal/content.ts` 的服務商清單，再把兩邊的 `NOTICE_VERSION` 改成當天日期，使用者會被請求重新確認。

沒有填的話照舊只用 Whisper，常用的台語詞（例如 放尿、落屎）仍然會整理成對的紀錄。`TAIGI_ASR_ROUTING=auto` 只把聽起來像台語的送給台語模型，比較省，但 Whisper 把台語寫成通順的錯句時會漏掉，所以預設是每一則都送。

## 尿布用完預測

預設開啟。保母在「交班」點過一次數量後才會推算，快用完時用 LINE 提醒家長。要關掉就加 `DIAPER_FORECAST=off`。
