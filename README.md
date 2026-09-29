# pet-health

家用寵物健康記錄 PWA(貓狗通用、多寵物)。iPhone Safari 開啟後「加入主畫面」即可離線使用。

- 規劃:`docs/specs/狗狗健康記錄App-規劃文件-v3.md`
- 開發:`npm install` → 複製 `.dev.vars.example` 為 `.dev.vars` 並填 Google OAuth client → `npm run dev`(先套本機 D1 migration,再同時起 Vite 與 `wrangler dev`)
- 檢查:`npm run typecheck && npm run test && npm run build`
- 部署:`npm run deploy`(需先 `npx wrangler login`;會先套 remote D1 migration 再部署)

## M1 功能(核心記錄)

- 多寵物(狗 / 貓),首頁切換列與「全部」模式;寵物資料含晶片、母親、紀念日、封存;品種欄位可搜尋常見狗貓品種(中英文,也可自由輸入);頭像可拖曳、雙指縮放調整顯示位置。
- 12 種紀錄型別(食物、飲水、體重、大便、尿尿、清貓砂、美容、用藥、皮膚、出去玩、就醫、備註),型別是註冊表:`src/record-types/`,新增型別只加檔案並在 `index.ts` 登記。
- 拍照 / 相簿附加照片,存前壓縮為長邊 1600px、≤ 0.3 MB 的 JPEG,存在 IndexedDB 的 `photos` 表。
- 日曆:月曆色點(依類別)、當日清單、時間軸型別篩選。
- 快速記錄列:依物種預設,可在「更多 → 快速記錄設定」調整。
- 備份:`更多 → 備份與還原` 匯出 zip(manifest.json、data.json、photos/),iPhone 走分享面板存到「檔案」;還原前逐表 zod 驗證,單一交易寫入,失敗整體回滾。首頁在 30 天未備份時提醒,90 天轉紅。
- 皮膚量表頁固定顯示:「本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。」
