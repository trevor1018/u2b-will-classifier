# u2b-will-classifier 🔍

> 非官方粉絲專案 — 把 YouTube 頻道 [X調查](https://www.youtube.com/@xdiaocha) 介紹過的所有案件，做成一頁式互動世界地圖。

致敬 X調查 主持人 **Will**（純巧合：作者也叫 Will）。本專案僅展示影片**標題、縮圖與 metadata** 並導回原影片，屬合理使用範圍，**絕無重製內容、非營利**。

---

## ✨ Features

📱 **一頁式版面**：桌機、手機（含橫向）都固定在一個畫面內，整頁不會上下左右捲動；只有篩選清單、案件抽屜這類長內容在面板內自行捲動

🗺 **案件世界地圖**（Leaflet + Esri Dark Gray 底圖）：佔滿畫面。每案件 = 一個圓點，**顏色** = 類型，**大小** = 觀看數；同一地點的案件自動分群（數字泡泡），點一下放大；多集案件合併成一個點

🎛 **篩選器**：關鍵字搜尋 + 案件類型 / 破案狀態 / 案發年份 / 國家。每個選項旁顯示「套用其他條件後還有幾件」；選國家時地圖會飛過去
- 搜尋涵蓋標題、案名、國家、城市與類型 / 狀態標籤，繁簡與異體字視為相同（臺北 = 台北、倫敦 = 伦敦）
- 設定年份範圍時預設排除年份不詳的案件，可勾選「含年份不詳」納入
- 國家依案件數排序，預設只列前 12 個，其餘收在「更多 (N)」裡（已選的國家一律顯示）
- 桌機：左側可收合的側欄（按「篩選」開關）
- 手機：「篩選」按鈕叫出底部抽屜，底部「顯示 N 件」按鈕即時顯示結果數並關閉抽屜；Esc 或點背景也可關閉

🔗 **Cross-filter 聯動**：篩選條件即時反映在地圖與頁首「顯示 N / 總數 件」

🔍 **案件詳情抽屜**：點地圖上的案件 → YouTube 影片（先顯示縮圖，點擊才載入 youtube-nocookie 播放器）+ 全 metadata（桌機為右側面板，手機為全螢幕）；多集案件可切換集數。網址會跟著開啟的案件變成 `#case=<videoId>`，可直接分享或加書籤；瀏覽器 / Android 的「上一頁」會關閉抽屜而不是離開網站

🕰 **後續追蹤時間軸**：抽屜內顯示案件「目前狀態」+ 依時間排序的關鍵事件，每則附出處連結（新聞 / 官方資料）。影片發布之後的事件標上「影片後」並以藍色強調，時間軸上會標出影片發布的位置；播放器在抽屜頂端固定，可以邊看影片邊讀後續。地圖上有後續進展的案件以白色外圈標示，篩選器另有「有後續進展」開關

🌒 **Dark Theme**：「案件偵探板」氛圍，Noto Sans TC + JetBrains Mono

---

## 🏗 Architecture

```
              GitHub Pages
            (static frontend)
                  │
        ┌─────────▼─────────┐
        │  React + Vite +   │
        │  TS + Tailwind    │
        │  Leaflet +        │
        │  Zustand          │
        └─────────▲─────────┘
                  │ fetch /data/cases.json
                  │
        ┌─────────┴─────────┐
        │  本地 Python 腳本   │
        │  scripts/refresh.py│
        │  ① YouTube Data    │
        │     API v3         │
        │  ② Anthropic Haiku │
        │     4.5 分類器      │
        │  → 寫 cases.json   │
        └────────────────────┘
```

無資料庫、無常駐後端，跟 `mlb-tracker`、`ig-autopilot` 同款全靜態風格。資料抓取是「**離線批次**」：本地跑 `refresh.py` → commit → push → Actions 自動部署。

---

## 🚀 Quick start

```powershell
# 1. Frontend dev (自動讀 mock 資料，不需 API key)
cd frontend
npm install
npm run dev          # http://localhost:5173/

# 2. 抓真實資料
cd ..
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r scripts/requirements.txt
copy .env.example .env       # 填入 YOUTUBE_API_KEY + ANTHROPIC_API_KEY
python scripts/refresh.py    # 全頻道完整 refresh
# 想快速測試只跑前 5 部：python scripts/refresh.py --limit 5

# 3. 人工校正資料（不需 API key、不連網）：編輯 scripts/overrides.json 後
python scripts/apply_overrides.py          # 寫回 cases.json
python scripts/apply_overrides.py --check  # 未同步時 exit 1
```

---

## 📁 Project layout

```
u2b-will-classifier/
├── .github/workflows/deploy.yml   GitHub Actions (Pages auto-deploy)
├── frontend/
│   ├── src/
│   │   ├── lib/
│   │   │   ├── types.ts           CaseRecord schema + 類型/狀態色票
│   │   │   ├── store.ts           Zustand cross-filter store
│   │   │   ├── fold.ts            搜尋用繁簡字對照表（由 scripts/build-fold-table.mjs 產生）
│   │   │   ├── useMediaQuery.ts   桌機 / 手機版面切換
│   │   │   ├── followups.ts       後續追蹤資料：型別、lazy 載入、索引
│   │   │   ├── description.ts     濾掉影片說明裡的會員連結樣板
│   │   │   ├── issueReport.ts     問題回報 Google 表單連結（含案件預填）
│   │   │   └── dataLoader.ts      fetch /data/cases.json
│   │   ├── components/
│   │   │   ├── Header.tsx         搜尋 + 篩選開關 + 案件數 + 問題回報
│   │   │   ├── FilterPanel.tsx    桌機側欄 / 手機底部抽屜
│   │   │   ├── CaseDetailDrawer.tsx (YouTube embed)
│   │   │   └── FollowupTimeline.tsx 抽屜內的「後續追蹤」時間軸
│   │   ├── views/
│   │   │   └── MapView.tsx        Leaflet + markercluster
│   │   ├── App.tsx                一頁式版面
│   │   ├── main.tsx
│   │   └── index.css              dark theme + 不捲動的頁面 + Leaflet tweaks
│   ├── tests/                     單元測試（npm test，Node 內建 test runner）
│   ├── public/data/cases.json     → mock 或真實資料（gitignored 不適用）
│   ├── public/data/followups/     → 每案一個 <videoId>.json 後續追蹤檔
│   ├── scripts/build-fold-table.mjs 以 OpenCC 重建 src/lib/fold.ts（手動執行）
│   ├── vite.config.ts             base + manual chunks
│   ├── tailwind.config.js
│   └── package.json
├── scripts/
│   ├── refresh.py                 主管線
│   ├── overrides.json             人工校正（以 video id 為鍵，每次 build 最後套用）
│   ├── overrides.py               overrides 驗證 + 套用
│   ├── apply_overrides.py         離線套用到 cases.json（--check 檢查是否已同步）
│   ├── generate_mock_data.py      34 筆假資料（無 API key 時 fallback）
│   ├── build_followup_index.mjs   產生 followups/index.json（npm dev/build 自動執行）
│   ├── requirements.txt
│   └── requirements-ci.txt        weekly-refresh CI 用的鎖版本 + hash 依賴
├── .env.example
├── .gitignore
├── DEPLOY.md
└── README.md
```

---

## 🧠 Data schema (`cases.json`)

每筆 case 結構（見 `frontend/src/lib/types.ts`）：

```ts
interface CaseRecord {
  id: string;                // YouTube video id
  title: string;             // 原影片標題
  caseName: string;          // LLM 抽出的案件正式名稱
  description?: string;
  thumbnail: string;
  url: string;               // YouTube 連結
  publishedAt: string;       // ISO date
  viewCount: number;
  likeCount: number;
  commentCount: number;
  crimeYear?: number;        // 案件實際發生年
  resolveYear?: number;      // 結案年
  country?: string;          // 中文國名
  city?: string;
  lat?: number;
  lon?: number;
  caseType: CaseType;        // murder|missing|serial|cult|fraud|disaster|mystery|kidnap|curio|other
  status: CaseStatus;        // solved|cold|partial|exonerated|ongoing|unknown
  memberOnly?: boolean;
  tags?: string[];
  milestones?: Array<{ date: string; event: string }>;
}
```

LLM 從標題（已含【標籤】+ 案件正式名稱）+ 描述 抽出來。Haiku 4.5 約 $0.05 / 100 集。

## 🕰 後續追蹤資料 (`followups/<videoId>.json`)

每個案件的後續追蹤是獨立檔案 `frontend/public/data/followups/<videoId>.json`（不放進 `cases.json`，因為每週的 refresh 會重寫它）。欄位見 `frontend/src/lib/followups.ts`：`currentStatus`、`statusAsOf`、依日期排序的 `events[]`（`date` + `datePrecision`、`title`、`detail`、`afterVideo`、至少一個 `sources[]` 出處），以及 `noFollowupFound`（影片發布後找不到可靠後續報導時為 `true`）。`notes` 是研究備註，前端不會顯示，`npm run build` 也會把它從部署的檔案中移除（repo 內的原始檔保留）。

- 沒有檔案 = 尚未整理，抽屜顯示「後續追蹤整理中」
- 抽屜打開時才 lazy 載入該案的檔案
- 多集案件若只有其中一集有檔案，其他集共用同一份時間軸

`followups/index.json` 是由 `scripts/build_followup_index.mjs` 從所有個案檔產生的摘要（每案的影片後事件數），供地圖白圈標示與「有後續進展」篩選使用。它是衍生資料、已 gitignore，`npm run dev` / `npm run build` 前會自動重新產生（`predev` / `prebuild`），新增個案檔後不需要手動更新；要單獨產生可在 repo 根目錄執行 `node scripts/build_followup_index.mjs`。

---

## 🚢 Deployment

見 [`DEPLOY.md`](./DEPLOY.md)。要點：

- Push `main` → Actions auto-builds → 部署到 `https://<user>.github.io/u2b-will-classifier/`
- 想自動化每週 refresh：DEPLOY.md 有現成的 cron workflow 範本

### 📝 問題回報表單（Google 表單）

頁首右上角的「問題回報」與案件抽屜底部的「回報此案件問題」都連到同一份 Google 表單；後者會預先填好案件的影片 ID、案件名稱與影片網址。表單網址在 build 時由環境變數帶入，**沒設定 `VITE_ISSUE_FORM_URL` 時兩個入口都會隱藏**。

| 變數 | 內容 |
| --- | --- |
| `VITE_ISSUE_FORM_URL` | 表單的填答網址，例如 `https://docs.google.com/forms/d/e/<表單ID>/viewform` |
| `VITE_ISSUE_FORM_ENTRY_CASE_ID` | 「影片 ID」欄位的 entry id（只填數字） |
| `VITE_ISSUE_FORM_ENTRY_CASE_NAME` | 「案件名稱」欄位的 entry id |
| `VITE_ISSUE_FORM_ENTRY_CASE_URL` | 「影片網址」欄位的 entry id |

取得 entry id：在表單編輯頁右上角「⋮」→「取得預先填入的連結」，每個欄位隨便填一個值後按「取得連結」，複製出的網址裡 `entry.123456789=…` 的數字就是該欄位的 entry id。沒設定的 entry id 對應欄位就不預填。

- 部署：在 repo 的 Settings → Secrets and variables → Actions → **Variables** 新增上面四個同名變數（不是 secrets），`deploy.yml` 的 Build 步驟會讀進去
- 本機：在 `frontend/.env.local` 寫入同樣的變數後 `npm run dev` / `npm run build`
- 連結產生器的單元測試：`cd frontend && npm test`

---

## 📜 Credits / 授權

- **資料來源**：YouTube 頻道 [X調查](https://www.youtube.com/@xdiaocha) — by Will
- **底圖**：Esri World Dark Gray Base + OpenStreetMap
- **字型**：Noto Sans TC, JetBrains Mono (Google Fonts)
- **Icons**：Lucide
- **本專案**：MIT License；對 X調查影片內容**不主張任何權利**，僅引用標題、縮圖與引導性 metadata（合理使用 / 致敬）

---

## 🛣 Roadmap (給未來的我)

- [ ] yt-dlp 抓自動字幕 → LLM 二輪抽 case milestones（每案的關鍵事件時間線）
- [ ] 受害者/加害者 Sankey 圖（需字幕資料）
- [ ] 「假如你是偵探」quiz 互動模式
- [ ] 個人化「你還沒看過的隱藏好片」（LocalStorage）
- [ ] 中英雙語切換
- [ ] PWA 離線模式
