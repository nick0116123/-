# 🏸 台南羽球臨打快查工具

一套 **完全免費（\$0 免伺服器、免綁卡）** 的台南 Facebook 羽球臨打整理系統：
- **電腦端 Chrome 擴充功能 (`extension/`)**：在你平常登入的 Chrome 打開 FB 社團頁面，一鍵擬人化捲動擷取最新貼文、自動展開「查看更多」、過濾賣拍廣告、拆解「一篇多場次」，預覽確認後一鍵同步至 GitHub。
- **手機端 PWA 網頁 (`docs/`)**：託管在免費 GitHub Pages，可加入手機主畫面像 App 一樣打開；依日期分組卡片，快速篩選台南行政區、時段、程度、費用與隱藏已額滿，支援記憶個人預設條件、一鍵開 FB 原文／LINE／Google 地圖／Google 日曆與本機收藏／已報名追蹤。
- **雙軌解析引擎 (`shared/`)**：內建台南熱門羽球館 ⇄ 行政區字典與規則引擎（免申請任何 API Key 即可使用），同時可選填免費 Google Gemini API Key 補強口語化與複雜貼文。

---

## 首次使用 5 分鐘設定步驟

### 1. 開啟免費 GitHub Pages（手機查球網址）
1. 打開本 Repository 的 GitHub 頁面 → 點擊上方 **Settings** → 左側 **Pages**。
2. **Source** 選擇 `Deploy from a branch`。
3. **Branch** 選擇 `main`，資料夾選擇 `/docs`，點擊 **Save**。
4. 等待約 1 分鐘即可取得免費 HTTPS 網址：`https://nick0116123.github.io/-/`

### 2. 建立最小權限 GitHub Token（供擴充功能寫入資料）
1. 前往 GitHub **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**。
2. **Repository access** 選 `Only select repositories` → 只勾選 `nick0116123/-`。
3. **Repository permissions** → 將 **Contents** 改為 `Read and write`（其餘維持 No access）。
4. 點 **Generate token** 並複製保存（只會顯示一次）。

### 3. 在電腦 Chrome 載入擴充功能
1. 將本 Repo 下載（`git clone` 或 Download ZIP 解壓）到你的電腦。
2. 在 Chrome 網址列輸入 `chrome://extensions/`。
3. 開啟右上角 **開發人員模式**。
4. 點擊左上角 **載入未封裝項目**，選擇本專案的 `extension/` 資料夾。

### 4. 完成擴充功能設定並同步
1. 點擊 Chrome 右上角「台南羽球臨打同步助手」圖示 → 切到 **3. 設定**。
2. 確認 Repo 為 `nick0116123/-`，貼入剛才的 GitHub Token，點 **測試 GitHub 連線** 確認顯示可寫入後點 **儲存設定**。
   - *(選填)* 若希望更精準解析口語貼文，可到 [Google AI Studio](https://aistudio.google.com/apikey) 申請免費 Gemini API Key 貼入並選擇「僅補強低信心／口語複雜貼文」。
   - *(選填)* 可在「自訂台南球館字典」補上你常去的新球館（格式：`球館名稱,行政區,別名`）。
3. 在 Chrome 打開你的台南羽球臨打 FB 社團頁面 → 點擴充功能 **開始抓取社團貼文** → 在 **2. 預覽** 核對清單 → 點 **確認推送至 GitHub**。
4. 約 30–60 秒後，用手機打開 `https://nick0116123.github.io/-/` 並點瀏覽器 **加入主畫面**，以後就能像 App 一樣隨時查球！

---

## 專案目錄結構

```text
├── shared/               # 共用解析核心（規則引擎、台南球館字典、去重與過期清理、Gemini 封裝）
├── extension/            # Chrome Manifest V3 擴充功能（FB DOM 擷取、預覽確認、GitHub 同步）
├── docs/                 # GitHub Pages 手機版 PWA 網頁與同步資料檔 (docs/data/games.json)
├── tests/                # Node 內建單元測試 (node --test)
└── scripts/              # 同步 shared/ 至 extension/lib/ 的輔助腳本
```

## 開發與測試指令

不需要安裝任何第三方 npm 套件（Node.js 20+ 原生執行）：

```bash
# 執行台南羽球解析器、一篇多場次、去重過期清理與 Gemini 回退測試
npm test

# 修改 shared/*.js 後同步至 extension/lib/
npm run sync-ext
```
