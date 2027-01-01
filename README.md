# phone-tiles-escape

多支手機平放在桌上拼成一張地圖的合作逃脫網頁遊戲。

每支手機是地圖的一塊。角色會自動往前走，玩家要及時轉動或重排手機，接出新的道路，幫角色躲開怪物、走到終點。

**目前狀態：驗證階段。** 已完成感測器測試頁和三款範例遊戲，等待實機測試結果。

## 第一版範圍

只用兩支手機，完成三件事：

1. 手指從 A 螢幕滑到 B 螢幕，兩機拼接
2. 手機原地轉 90 度，道路跟著改變
3. 角色跨螢幕走過去

## 文件

- [設計文件](docs/design.md)：玩法規則、風險、技術架構、待決定事項
- [驗證計畫](docs/validation.md)：寫正式遊戲前，要先用實機確認的項目

## 範例遊戲

每款都能單機試玩，也能兩支手機連線玩。

| 遊戲 | 玩法 |
|---|---|
| 接力逃脫 `/play?game=relay` | 角色不會停，把空著的手機搬到前面接路，別被怪物追上 |
| 拼路解謎 `/play?game=puzzle` | 同色的路口才能相接，用最少步數走到終點，共 5 關 |
| 坦克對戰 `/play?game=tank` | 砲彈只能穿過兩機相接的缺口，轉動手機來攻擊或閃避 |

兩支手機連線時，用滑動接上、原地轉動改變道路。感測器不準時的備案：

- 滑動沒反應：兩支手機各點一下相貼的那一邊。接力逃脫只要點空著的那支。
- 收不到陀螺儀：畫面會出現「轉手機」按鈕，轉完後按一下。

## 測試頁

- `/gyro`：陀螺儀測試，一支手機。
- `/swipe`：滑動拼接測試，兩支手機用 QR code 或房間碼加入。

測試方式與通過標準見[驗證計畫](docs/validation.md)。

## 開發

需要 Node.js 22.19 以上。

```sh
npm install
npm test        # 判斷邏輯的單元測試
npm run dev     # 建置並在 http://localhost:8787 啟動
```

手機的陀螺儀只能在 HTTPS 下使用，所以實機測試要用部署後的網址。

## 部署到 Cloudflare

在 Cloudflare 的 Workers & Pages 匯入這個 GitHub 庫，設定如下。之後每次更新 `main` 都會自動部署。

| 設定 | 值 |
|---|---|
| Worker 名稱 | `phone-tiles-escape` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

也可以在電腦上執行 `npx wrangler login`，再執行 `npm run deploy`。

## 程式結構

| 資料夾 | 內容 |
|---|---|
| `shared/` | 判斷邏輯：轉向、滑出滑入、配對、計分。不依賴瀏覽器，門檻數值也在這裡 |
| `shared/games/` | 三款遊戲的規則，伺服器和手機共用同一份 |
| `src/` | 畫面與操作，以及讀取觸控和陀螺儀 |
| `worker/` | Cloudflare Worker，每個房間是一個 Durable Object |
| `test/` | 單元測試 |
