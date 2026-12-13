-- 台派雷達的補充貼文（2026-12-13 使用者說「回報的時候如果重複但不同貼文，就可以補充進去並增加台派分數」；
-- 選了不限帳號、台派分數算貼文則數、管理者以外的人補充要先給管理者審核）
-- 照店家那則貼文＋地點記（post_id、place_key = events.place_text 去掉空白，跟市政問題的後續進度一樣），重新判讀卡片編號換了照樣對得到
-- support_id 是補充的那則回報（posts.id）；permalink、username、posted_at 是它的，text 只給管理者審核看；word 是 AI 判成台派的依據
-- status：pending 等審核、approved 算進台派分數、rejected 沒通過（30 天後刪）
-- device、ip 是加鹽雜湊，只用來限制次數，30 天後清掉
CREATE TABLE IF NOT EXISTS taipai_supports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id TEXT NOT NULL,
  place_key TEXT NOT NULL,
  event_id INTEGER,
  store_title TEXT NOT NULL,
  support_id TEXT NOT NULL,
  permalink TEXT NOT NULL,
  username TEXT,
  text TEXT,
  word TEXT,
  posted_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  device TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_taipai_supports_store ON taipai_supports (post_id, place_key, status);
CREATE INDEX IF NOT EXISTS idx_taipai_supports_status ON taipai_supports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_taipai_supports_support ON taipai_supports (support_id);
CREATE INDEX IF NOT EXISTS idx_taipai_supports_device ON taipai_supports (device, created_at);
CREATE INDEX IF NOT EXISTS idx_taipai_supports_ip ON taipai_supports (ip, created_at);
