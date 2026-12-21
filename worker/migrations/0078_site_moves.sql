-- 搬家（2026-12-21 使用者說雷達首頁改成 current.taipeiopen.com，舊網址 current-radar.pages.dev 自動搬過去、資料一起帶）：
-- 舊網址把這台瀏覽器存的設定（含裝置代碼）加密後暫存在這裡，鑰匙只在網址的 # 後面（伺服器看不到）；新網址拿一次就清掉，10 分鐘內有效
CREATE TABLE IF NOT EXISTS site_moves (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  taken_at INTEGER
);
CREATE INDEX IF NOT EXISTS site_moves_ip ON site_moves (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS site_moves_created ON site_moves (created_at);
