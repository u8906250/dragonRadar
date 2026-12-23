-- 景點雷達自己排的規劃，每一站可以放照片（2026-12-23 使用者說支援照片）：檔案在 R2（plan/<id>），這裡記是誰的、在哪個規劃；
-- id：猜不到的亂數，拿到規劃連結的人用這個看；pub_id：公開後雷達上用的另一個代碼，public = 1 才拿得到（關掉公開就失效）；
-- plan_id：存進哪個規劃，還沒存是 NULL（放太久會刪掉）；category：上傳時 AI 看過的分類（none 才會公開）
CREATE TABLE IF NOT EXISTS plan_photos (
  id TEXT PRIMARY KEY,
  pub_id TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL,
  ip_hash TEXT,
  plan_id TEXT,
  category TEXT NOT NULL,
  public INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_photos_plan ON plan_photos (plan_id);
CREATE INDEX IF NOT EXISTS idx_plan_photos_device ON plan_photos (device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_plan_photos_ip ON plan_photos (ip_hash, created_at);
