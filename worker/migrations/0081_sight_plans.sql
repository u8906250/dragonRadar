-- 景點雷達的手動規劃（2026-12-23 使用者說景點雷達新增手動增加、想手動新增清邁的活動規劃，可以決定要不要公開）：
-- id：連結上的亂數（拿到連結的人才看得到）；pub_id：公開後雷達上那則「貼文」的代碼（plan-<pub_id>），跟 id 不一樣，從雷達上看不到連結的 id、出發日期；
-- device_id：誰建的（裝置或帳號）；stops：每一站（JSON：id、第幾天、名稱、類型、位置、地點、幾點、做什麼、備註）；start_date：出發日期 YYYY-MM-DD（公開的不顯示）；
-- public：1 是公開（每一站也在 events，extra.plan.sid 記是哪一站）；checked：審核過的公開文字的雜湊；saves、saves_day：今天存了幾次
CREATE TABLE IF NOT EXISTS sight_plans (
  id TEXT PRIMARY KEY,
  pub_id TEXT NOT NULL UNIQUE,
  device_id TEXT NOT NULL,
  ip_hash TEXT,
  title TEXT NOT NULL,
  days INTEGER NOT NULL DEFAULT 1,
  start_date TEXT,
  stops TEXT NOT NULL DEFAULT '[]',
  public INTEGER NOT NULL DEFAULT 0,
  checked TEXT,
  saves INTEGER NOT NULL DEFAULT 0,
  saves_day INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sight_plans_device ON sight_plans (device_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_sight_plans_ip ON sight_plans (ip_hash, created_at);
