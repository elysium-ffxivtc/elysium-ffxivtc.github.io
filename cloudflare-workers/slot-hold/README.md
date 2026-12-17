# elysium-slot-hold Worker

讓 registry.html 可以「選完場次/使徒後真的鎖定，離開或取消時真的能釋放」。

## 為什麼需要這個

Firebase 的 `bookedSlots` 規則只允許訪客端**新增**資料，不允許修改或刪除已存在的項目。
這個 Worker 用 Firebase Realtime Database 的「資料庫密鑰」（舊版，但仍可用，等同 Admin 權限，
可繞過所有安全規則）當中介，寫入/刪除另一個節點 `slotHolds/{date}/{時段4碼}/{使徒uid}`。

## 部署步驟

1. **拿一把資料庫密鑰**
   - [Firebase Console](https://console.firebase.google.com/project/elysiumpos/settings/serviceaccounts/adminsdk) → 左側「資料庫密鑰」
   - 點右上角「新增密鑰」產生一把專用的新密鑰（不要跟現有的共用），複製起來

2. **安裝 wrangler（如果還沒裝過）**
   ```
   npm install -g wrangler
   wrangler login
   ```

3. **設定密鑰**（在這個資料夾下執行，會跳互動輸入，貼上剛複製的密鑰）
   ```
   wrangler secret put FB_DB_SECRET
   ```

4. **部署**
   ```
   wrangler deploy
   ```
   成功後會印出一個網址，例如 `https://elysium-slot-hold.<你的子網域>.workers.dev`，
   把這個網址告訴我，我會把它接進 `registry.html`。

## 之後要做什麼事

部署完、網址給我之後，我會：
- 把 `registry.html` 的「下一步」改成呼叫 `POST {worker網址}/hold`，拿到 `token` 存起來
- 「上一步」改成呼叫 `POST {worker網址}/release` 並帶上 `token`
- 判斷使徒時段是否已被佔用的邏輯，一併檢查 `slotHolds`（不只看 `bookedSlots`）

## 安全性備注

- CORS 目前只允許 `https://elysium-ffxivtc.github.io` 這個來源呼叫
- 暫留有效期 10 分鐘，過期後下一個人來鎖同一格時會自動蓋掉舊的
- 這把「資料庫密鑰」等同完整管理權限，不要外流；只存在 Cloudflare 的 secret 裡，不要寫進任何程式碼或推到 git
- 沒有做速率限制；如果之後發現被濫用（例如有人狂打 API 洗掉所有使徒的空檔），
  可以在 Cloudflare Dashboard 的 Workers → 該 Worker → Rate Limiting 加規則，或跟我說我再補程式碼限制
