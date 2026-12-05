# CareLink 設計規範

給托育人員與家長在 LINE 裡單手使用的介面：溫暖、安靜、一眼看懂、不誇大。

## 原則

1. **誠實**：只顯示真的資料。載入中、失敗、沒有資料各有明確畫面，失敗不能看起來像「一切正常」或「沒有資料」。不寫健康判斷（「體溫正常」「作息規律」），不顯示虛構目標（「剩餘 2 項」）。
2. **單手、大目標**：可點擊區域至少 44×44；主要動作放在拇指範圍（底部）。
3. **層次靠字級與顏色**：全站使用 jf open 粉圓（Huninn），只有一種字重，不要依賴粗體區分層次。
4. **一頁一件事**：每頁一個標題、一個主要動作；次要入口收在卡片或標題列。

## Token

全部定義在 `frontend/src/styles/tokens.css`，Tailwind 顏色名稱對應這些變數。**不要寫 hex 色碼或 `text-[#...]`。**

| 用途 | class |
|---|---|
| 主色（按鈕、選取、強調） | `bg-primary` `text-primary` `bg-primary-fixed`（淡） |
| 喝奶、飲食 | `secondary` 系列 |
| 睡眠、清潔 | `tertiary` 系列 |
| 成功／已完成 | `success` `success-container` |
| 錯誤 | `error` `error-container` |
| 頁面底色／卡片 | `bg-surface` / `bg-surface-container-lowest` |
| 次要文字 | `text-on-surface-variant` |

字級：頁標題 20px、卡片標題 17px、內文 15px、說明 13px、標籤 12px。

## 元件（`frontend/src/components/ui`）

- `Page`：每頁外框，sticky 標題列（`title`、`subtitle`、`back`、`actions`、`headerExtra`），預留底部導覽空間。
- `Card`、`SectionTitle`：內容區塊。
- `Button`（`primary`／`tonal`／`outline`／`ghost`／`danger`）、`IconButton`（必填 `label`）。
- `Chip`、`IconBadge`：狀態與分類，用 `tone`。
- `LoadingState`、`EmptyState`、`ErrorState`（帶「重新載入」）、`InlineAlert`。
- `BottomSheet`：表單與確認。手機從底部滑出，桌面置中。
- `Field` + `TextInput`／`TextArea`／`ChoiceChips`／`NumberStepper`：表單。
- `useToast()`：操作成功或失敗的短訊息。
- `ChildAvatar`、`StatTile`。

資料：用 `lib/api.ts` 的 `api()` 與 `lib/useApi.ts` 的 `useApi()`。讀取會自動重試，錯誤訊息已是中文。

## 文案

- 口語、短句、主詞清楚：「已記錄湯圓的喝奶」，不要「操作成功」。
- 不用英文狀態碼給使用者看（`BLOCKED` → 「資料不足，暫時無法計算」）。
- 保母、家長、寶寶；不用「受託幼兒」「照護者」等公文語。
