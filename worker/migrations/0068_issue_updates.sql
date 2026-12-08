-- 市政問題的後續進度（2026-12-08 使用者說政黨雷達的市政問題可以加後續進度在同一張卡片，用 Threads 貼文、可以設定標題，管理員直接加、其他人要審核）
-- 照問題那則貼文、地點記（post_id、place_key = events.place_text 去掉空白），重新判讀卡片編號換了照樣對得到
-- code、permalink、username、posted_at 是後續進度那則 Threads 貼文；text 只給管理者審核看
-- status：pending 等審核、approved 顯示在卡片上、rejected 沒通過（30 天後刪）
-- device、ip 是加鹽雜湊，只用來限制次數，30 天後清掉
CREATE TABLE IF NOT EXISTS issue_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id TEXT NOT NULL,
  place_key TEXT NOT NULL,
  event_id INTEGER,
  issue_title TEXT NOT NULL,
  code TEXT NOT NULL,
  permalink TEXT NOT NULL,
  username TEXT,
  text TEXT,
  posted_at INTEGER NOT NULL,
  title TEXT NOT NULL,
  title_ai INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  device TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_issue_updates_issue ON issue_updates (post_id, place_key, status);
CREATE INDEX IF NOT EXISTS idx_issue_updates_status ON issue_updates (status, created_at);
CREATE INDEX IF NOT EXISTS idx_issue_updates_device ON issue_updates (device, created_at);
CREATE INDEX IF NOT EXISTS idx_issue_updates_ip ON issue_updates (ip, created_at);
