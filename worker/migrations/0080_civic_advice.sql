-- 市政小幫手的建議（2026-12-22 使用者說「可以詢問 市政小幫手 有什麼建議」）：對公民雷達的一則市政問題打字問，Claude 用文字回答 2～3 個建議。
-- device_id 是問的人（null 是管理員）；answer 是 JSON {items: [{title, detail, build}], note}；status：think（想中）、done、failed；
-- public：回答好就公開（沒有建議的只有問的人看得到）；decision：管理員採用 adopted、不採用 rejected；coins：暫扣幾枚順幣（item_grants.used_for = 'advice:<id>'）；
-- micro：花了多少（百萬分之一美元，跟建造小幫手共用 woof_spend 每個月的額度）；token：同一個 batch 裡扣順幣用的
CREATE TABLE IF NOT EXISTS civic_advice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_id INTEGER NOT NULL,
  device_id TEXT,
  question TEXT NOT NULL,
  answer TEXT,
  status TEXT NOT NULL DEFAULT 'think',
  reply TEXT,
  public INTEGER NOT NULL DEFAULT 0,
  decision TEXT,
  coins INTEGER NOT NULL DEFAULT 0,
  micro INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  token TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_civic_advice_issue ON civic_advice (issue_id, removed);
CREATE INDEX IF NOT EXISTS idx_civic_advice_device ON civic_advice (device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_civic_advice_token ON civic_advice (token);
-- 建議的評分：一個人（裝置、登入的是帳號）一票 1～5 顆星，可以改
CREATE TABLE IF NOT EXISTS civic_advice_ratings (
  advice_id INTEGER NOT NULL,
  who TEXT NOT NULL,
  stars INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (advice_id, who)
);
