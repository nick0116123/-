# 🏸 台南羽球臨打快查工具

一套 **完全免費（\$0 免伺服器、免綁卡）** 的台南 Facebook 羽球臨打整理系統：
- **免手動開 FB 網頁（雙自動同步方案）**：
  1. **Chrome 擴充功能背景定時同步（`extension/` v1.1.0）**：在擴充功能設定頁填入 FB 社團網址並開啟「背景定時自動同步」，只要電腦開著 Chrome，每 1～6 小時自動在背景開無聲分頁抓完並推送 GitHub 再關閉分頁（完全 0 元無上限、私密社團也能用）；隨時也能點「⚡ 背景一鍵同步」免切分頁立即更新。
  2. **GitHub Actions 全雲端排程（`.github/workflows/sync-fb-groups.yml`）**：搭配 Apify 每月免費額度，**完全不用開電腦**，台灣時間每天 08:30、12:30、17:30 自動抓取公開社團更新手機網頁（也支援手機在 GitHub Actions 頁面一鍵手動觸發）。
- **手機端 PWA 網頁（`docs/`）**：託管在免費 GitHub Pages，可加入手機主畫面像 App 一樣打開；依日期分組卡片，**原汁原味保留貼文原本寫的程度文字**並對齊 **台灣羽球推廣協會 1–18 級分級表**（內建一鍵可開的 1–18 級白話對照表）。
- **雙軌解析引擎（`shared/`）**：內建 40+ 間台南熱門羽球館 ⇄ 行政區字典與規則引擎（免金鑰直接可用），並可選配免費 Google Gemini API Key 補強口語化與一篇多場次貼文。

---

## 首次使用設定步驟

### 1. 手機版查球網頁（已開啟 GitHub Pages）
- 網址：`https://nick0116123.github.io/-/`
- 手機瀏覽器打開後點「**加入主畫面**」，就能像 App 一樣隨時查球。

### 2. 免開 FB 網頁方案 A：Chrome 擴充功能「背景定時自動同步」（\$0 推薦）
1. 下載最新版並解壓縮：`https://github.com/nick0116123/-/archive/refs/heads/main.zip`
2. 在 Chrome 輸入 `chrome://extensions/` → 開啟右上角 **開發人員模式** → 點 **載入未封裝項目** → 選取解壓後的 **`extension`** 資料夾。
3. 建立最小權限 GitHub Fine-grained Token：`https://github.com/settings/personal-access-tokens/new`
   - 僅勾選 `nick0116123/-`，**Repository permissions → Contents** 改為 `Read and write`。
4. 點開 Chrome 右上角「台南羽球臨打同步助手」→「**3. 設定**」：
   - 填入 GitHub Token（及選填免費 Gemini API Key 並選「僅補強低信心／口語複雜貼文」）。
   - 在「**⚡ 背景定時自動同步**」勾選啟用、填入你的台南羽球社團網址（或打開社團頁後點「+ 帶入目前分頁的 FB 社團網址」）、選擇間隔（如每 2 小時），按最下方「**儲存設定**」。
5. 之後只要電腦 Chrome 開著就會自動在背景抓並同步到手機網頁；隨時想立即更新也可以直接點「**⚡ 背景一鍵同步（免開 FB 網頁）**」。

### 3. 免開電腦方案 B：GitHub Actions 雲端自動排程（選配・公開社團適用）
如果你希望**連電腦都不用開**，純手機每天定時收到更新：
1. 註冊免費 [Apify](https://apify.com/) 帳號（每月內含 \$5 免費額度，單一公開社團一天抓 2–3 次通常在免費額度內），到 Apify **Settings → API & Integrations** 複製你的 `Personal API token`。
2. 打開本 Repo 的 GitHub **Settings → Secrets and variables → Actions → New repository secret**，新增以下 Secret：
   - `APIFY_TOKEN`：貼上你的 Apify API Token
   - `FB_GROUP_URLS`：貼上公開 FB 社團網址（多個社團可用換行或逗號分隔）
   - `GEMINI_API_KEY`（選填）：貼上免費 Gemini API Key，自動補強口語貼文
3. 設定完畢後，系統會在每天台灣時間 **08:30、12:30、17:30** 自動抓取並更新手機網頁；你也可以隨時到 Repo 的 **Actions → 雲端定時同步台南羽球臨打 → Run workflow** 手動跑一次。

---

## 台灣羽球推廣協會 1–18 級參考對照

手機版卡片會**優先保留貼文原本寫的程度文字**（例如 `初上～中下（4-7級）`、`歡樂新手不爆殺`），篩選器則對齊協會 1–18 級標準方便快速過濾：

| 級數 | 協會階段 | 臨打圈常見稱呼 |
| --- | --- | --- |
| 1–3 級 | 新手階 | 歡樂 / 新手（球齡約 1 年內） |
| 4–5 級 | 初階 | 零打初階 / 初上 |
| 6–7 級 | 初中階 | 零打中下（臨打最大宗） |
| 8–9 級 | 中階 | 零打中階 |
| 10–12 級 | 中進階 | 零打中上 |
| 13–18 級 | 高階／職業 | 校隊前段 / 體保 / 甲乙組 |

---

## 專案目錄結構與測試

```text
├── shared/               # 共用解析核心（規則引擎、1-18級分級表、台南球館字典、去重清理、Gemini 封裝）
├── extension/            # Chrome Manifest V3 擴充功能 v1.1.0（含背景定時自動同步）
├── docs/                 # GitHub Pages 手機版 PWA 網頁與同步資料檔 (docs/data/games.json)
├── scripts/              # cloud-sync.mjs（雲端排程抓取）與 sync-shared.mjs（同步共用模組）
├── .github/workflows/    # GitHub Actions 雲端定時同步排程
└── tests/                # Node 內建單元測試 (node --test)
```

```bash
# 執行解析器、1–18級程度保留、去重清理與 Gemini 回退測試
npm test

# 修改 shared/*.js 後同步至 extension/lib/
npm run sync-ext
```
