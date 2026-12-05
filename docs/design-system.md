# CareLink 設計規範：聯絡簿

給保母與家長在 LINE 裡單手使用的介面。參考的是紙本托育聯絡簿：紙、墨、一枚朱紅印章色，用細線分行，不用一堆卡片和彩色圖示。

## 原則

1. **誠實**：只顯示真的資料。載入中、失敗、沒有資料各有明確畫面；失敗不能看起來像「一切正常」。不寫健康判斷（「體溫正常」「作息規律」），不虛構數字。
2. **單手、大目標**：可點擊區域至少 44×44。
3. **層次靠字級與墨色**：全站 jf open 粉圓（Huninn），只有一種字重。不用粗體、不用全大寫、不加字距。
4. **一頁一個主要動作**：只有它用實心朱紅按鈕，其他用外框按鈕或文字連結。

## 顏色（`frontend/src/styles/tokens.css`）

| 名稱 | 用途 |
|---|---|
| `paper` | 頁面底色 |
| `paper-raised` | 必須成組的清單、輸入框底色 |
| `well` | 淡色凹槽：展開的細節、選取背景 |
| `rule` | 所有分隔細線、框線 |
| `ink` / `ink-2` / `ink-3` | 內文 / 次要文字 / 註記 |
| `accent`（朱） | 主要按鈕、目前選取、需要注意的事（體溫、用藥、逾期） |
| `accent-soft` | 選取狀態的淡底 |
| `ok` / `ok-soft` | 已完成、已讀，只用在文字 |

舊的 Material 名稱（`primary`、`surface-container-*`…）仍對應到上表，但新程式碼請用上表名稱。**不寫 hex。不要類別彩色**（喝奶黃、睡眠藍那種）：類別用文字標出來。

## 版面

- **細線清單優先**：一組同類資料用 `<ul className="divide-y divide-rule border-y border-rule">`，每列 `py-3`，直接放在紙上。
- **卡片只給「可以獨立操作的東西」**（例如一筆待處理的交班任務），`Card` = `paper-raised` + 一條 `rule` 邊框，無陰影。**卡片裡不放卡片**，也不要每個區塊都包卡片。
- **區塊標題**：`<h2 className="text-[17px] text-ink">`，需要時右側放 `ink-3` 的補充。不要在標題前加小標籤（eyebrow），不要「標題＋一行說明」重複說同一件事。
- **數字**：`StatTile` 直接把數字排在紙上（大數字＋單位＋下方說明），兩欄排列，不加框。
- **圖示**：只在導覽列、按鈕或需要辨識的地方用，大小同字高、墨色。**不要放進彩色圓角方塊**（`IconBadge` 現在只是一個墨色圖示）。不要用 emoji 當圖示。
- **孩子切換**：用 `ChildTabs`（文字分頁＋底線），不要頭像膠囊。
- 間距：區塊之間 `gap-6` 以上，區塊內 `gap-2`～`gap-3`。

## 文案

- 口語、短句、主詞清楚：「已記錄湯圓的喝奶」，不要「操作成功」。
- **不用「·」串資訊**（「喝奶 · 1 次」→「喝奶 1 次」；多項用「，」）。不用「→」黏在連結文字後。不用破折號。
- 不寫問候語、口號、行銷句（「智慧閉環」「無縫」）。
- 錯誤：發生什麼、可以怎麼做。不寫「哎呀」、不用驚嘆號。
- 空白狀態：什麼是空的、接下來可以做什麼（最多一個動作）。
- 成功提示只在使用者看不到結果時出現（例如送出後頁面沒變）。
- 不給使用者看英文狀態碼（`BLOCKED` →「資料不足，暫時無法計算」）。

## 元件（`frontend/src/components/ui`）

`Page`、`Card`、`SectionTitle`、`Button`（`primary` 一頁一個／`outline`／`ghost` 文字／`danger`）、`IconButton`（必填 `label`）、`Chip`（外框小標籤）、`StatTile`、`ChildTabs`、`LoadingState`／`EmptyState`／`ErrorState`／`InlineAlert`、`BottomSheet`、`Field`＋`TextInput`／`TextArea`／`ChoiceChips`／`NumberStepper`、`useToast()`。

資料：`lib/api.ts` 的 `api()` 與 `lib/useApi.ts` 的 `useApi()`。

參考實作：`features/timeline/*`（細線日誌）、`features/home/ChildCard.tsx`（一句話描述加按鈕）。
