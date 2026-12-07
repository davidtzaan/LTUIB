# 國際智慧商務探寶航線

嶺東科大國際智慧商務系的校園尋寶遊戲。同一套程式有三種用法：

| 用法 | 怎麼開 | 適合 |
|---|---|---|
| **連線網頁版** | 部署伺服器後，學生用手機開網址 | 正式活動：答案在伺服器比對，所有隊伍即時排行 |
| **MCP App** | 把 `https://你的網址/mcp` 加到 Claude 等 MCP 主機 | 在 AI 對話裡直接開出遊戲介面，或用對話查排行、答題 |
| **離線展示版** | 直接開 `dist/demo.html` | 給長官、老師試玩；題目答案都在網頁裡，**不要拿來辦正式活動** |

## 快速開始

需要 Node.js 20 以上。

```bash
npm install
npm run build     # 產生 dist/quest.html（連線版）與 dist/demo.html（展示版）
npm start         # http://localhost:3000
npm test          # 端對端測試（網頁 API ＋ MCP）
```

## 活動前要改的地方：`quest.config.json`

- `ports[].where`：每個港口對應的**校園實體地點**，請換成真實位置。
- `ports[].answer`：找密碼關的代碼（例如台中站的 `LTU-ISC`），要印出來貼在現場。
- `ports[].x / y`：港口在地圖上的位置（畫布 1000×480）。
- `final.word`：寶箱密碼，必須剛好由各港的 `letter` 組成。
- `shop`：獎品與價格。
- `adminPin`：關主密碼。**正式活動請用環境變數 `ADMIN_PIN` 設定**，不要用預設的 2026。

改完記得重新 `npm run build`。建置時會自動檢查連線版網頁沒有夾帶答案。

題型：`code` 找密碼、`choice` 選擇題、`number` 計算題（可設 `tolerance`）、`match` 配對、`order` 排序、`photo` 拍照打卡（照片存到 `data/photos/`）。

## 環境變數

| 變數 | 說明 | 預設 |
|---|---|---|
| `PORT` | 埠號 | `3000` |
| `HOST` | 監聽位址 | `0.0.0.0` |
| `PUBLIC_URL` | 對外網址，例如 `https://quest.example.edu.tw` | `http://localhost:3000` |
| `ADMIN_PIN` | 關主密碼 | 設定檔裡的值 |
| `DATA_DIR` | 隊伍進度與合照存放處 | `./data` |
| `ALLOWED_HOSTS` | MCP 端點允許的主機名稱（逗號分隔） | localhost 與 `PUBLIC_URL` 的主機 |
| `QUEST_CONFIG` | 換用其他題目設定檔 | `./quest.config.json` |

## 部署

需要一台能跑 Node.js 並保存檔案的主機（學校 VM、Zeabur、Render、Railway、Fly.io 都可以）。**`data/` 資料夾要掛在持久儲存空間上**，否則重開機進度會消失。

```bash
docker build -t ltu-quest .
docker run -p 3000:3000 -v $(pwd)/data:/app/data \
  -e PUBLIC_URL=https://quest.example.edu.tw -e ADMIN_PIN=換成你的密碼 ltu-quest
```

MCP 主機需要 HTTPS 網址，請在前面放反向代理或用平台內建的 HTTPS。

## 發佈成 MCP 伺服器

伺服器上線後，MCP 端點是 `https://你的網址/mcp`（Streamable HTTP）。

- **Claude**：設定 → 連接器 → 新增自訂連接器，貼上 `/mcp` 網址。之後在對話說「開啟探寶遊戲」就會出現互動介面。
- **其他 MCP 主機**：支援 MCP Apps 的主機會顯示遊戲介面；不支援的主機仍可用文字工具查排行、答題，`open_quest` 也會回傳手機版網址。

提供的工具：

| 工具 | 誰看得到 | 用途 |
|---|---|---|
| `open_quest` | AI | 開啟遊戲介面 |
| `register_team` / `resume_team` / `team_status` | AI＋介面 | 登記、接續、查進度 |
| `submit_answer` / `get_hint` / `get_letters` / `open_chest` | AI＋介面 | 答題、提示、寶箱 |
| `leaderboard` | AI＋介面 | 即時排行 |
| `get_config` | 介面 | 取得題目（不含答案） |
| `redeem_reward` / `admin_*` | 只有介面 | 關主兌換與後台，需關主密碼，不經過 AI |

## 專案結構

```
quest.config.json   題目、答案、獎品（只在伺服器端讀取）
src/engine.js       遊戲規則：計分、答案比對、寶箱、排行
src/tools.js        工具名稱對應，網頁 API 與 MCP 共用
server.js           網頁、/api/call、/mcp
web/                介面原始碼（index.html 版面、app.js 邏輯、transport.js 三種連線模式）
build.mjs           打包成單檔網頁
test/e2e.mjs        端對端測試
```

## 關主操作

「玩法」頁最下方的「關主後台」可以列出所有隊伍與隊伍代碼、放行港口（搭配免答卡；不給幣但給字母）、刪除隊伍。兌換獎品時，學生把兌換畫面拿給關主，由關主輸入密碼確認。

各隊合照存在 `data/photos/`，檔名是「隊伍ID-港口代號.jpg」。
