-- 3D 汪星的建造小幫手（2026-12-16 使用者說在 3D 裡請他蓋；只有管理者能用、每個月最多 US$10）：
-- 一次請他蓋是一列，think 在想／在蓋、photos 等 3D 拍照給他看、done 好了、failed 沒蓋成；messages 是跟 Claude 的對話（做完就清掉）
CREATE TABLE IF NOT EXISTS woof_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  heading REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'think',
  build_id INTEGER,
  build_version INTEGER,
  messages TEXT,
  steps INTEGER NOT NULL DEFAULT 0,
  micro INTEGER NOT NULL DEFAULT 0,
  reply TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- 給他看的照片（JPEG 的 base64，做完就刪）
CREATE TABLE IF NOT EXISTS woof_photos (
  job_id INTEGER NOT NULL,
  k INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (job_id, k)
);
-- 每個月花了多少（百萬分之一美元；問 Claude 之前先記最多會花多少，問完改成實際的）
CREATE TABLE IF NOT EXISTS woof_spend (
  month TEXT PRIMARY KEY,
  micro INTEGER NOT NULL DEFAULT 0
);
-- 配方：他寫的短短的樣子（worker/src/woofRecipe.ts），之後要改才看得懂；沒有的是別的辦法蓋的
ALTER TABLE woof_builds ADD COLUMN recipe TEXT;
ALTER TABLE woof_build_versions ADD COLUMN recipe TEXT;
