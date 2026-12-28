-- 小遊戲「滅鼠行動」（2026-12-28）：一場一筆。seed 決定這場鼠洞在哪；score 是伺服器照紀錄重算的（沒玩完的是 NULL）；
-- week 是台灣時間的第幾週（星期一換週，排行榜用）；coins 這場給了幾枚順幣；device_id 是裝置代碼的加鹽雜湊或帳號
CREATE TABLE IF NOT EXISTS rat_runs (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  ip_hash TEXT,
  stage TEXT NOT NULL,
  seed INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  ended_at INTEGER,
  week INTEGER,
  score INTEGER,
  clear INTEGER NOT NULL DEFAULT 0,
  rats INTEGER,
  sec REAL,
  coins INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS rat_runs_board ON rat_runs (stage, week, score);
CREATE INDEX IF NOT EXISTS rat_runs_device ON rat_runs (device_id, created_at);
CREATE INDEX IF NOT EXISTS rat_runs_ip ON rat_runs (ip_hash, ended_at);
-- 每週排行榜前三名的順幣發過了（一關一週一筆，不會發兩次）
CREATE TABLE IF NOT EXISTS rat_weeks (
  stage TEXT NOT NULL,
  week INTEGER NOT NULL,
  settled_at INTEGER NOT NULL,
  players INTEGER NOT NULL,
  PRIMARY KEY (stage, week)
);
