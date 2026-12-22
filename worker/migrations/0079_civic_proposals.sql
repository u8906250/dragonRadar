-- 地球 3D 的市政小幫手（2026-12-22 使用者說「放個小幫手 用來解決市政問題 使用可以詢問 並 實作解決 在地圖上可檢視並評分 最後由管理員決定」，在 3D 裡面）：
-- 同一個建造小幫手、同一份作品表；world 是蓋在哪一邊（woof 汪星、earth 地球的信義區），issue_id 是解決哪一則市政問題（events.id）。
-- decision：管理員的決定（adopted 採用、rejected 不採用、空的是還沒決定）；replaces：提案要換掉那裡現在的東西（例如遮陽傘），看這個提案時現在的不畫
ALTER TABLE woof_builds ADD COLUMN world TEXT NOT NULL DEFAULT 'woof';
ALTER TABLE woof_builds ADD COLUMN issue_id INTEGER;
ALTER TABLE woof_builds ADD COLUMN decision TEXT;
ALTER TABLE woof_builds ADD COLUMN replaces INTEGER NOT NULL DEFAULT 0;
ALTER TABLE woof_build_versions ADD COLUMN replaces INTEGER NOT NULL DEFAULT 0;
ALTER TABLE woof_jobs ADD COLUMN world TEXT NOT NULL DEFAULT 'woof';
ALTER TABLE woof_jobs ADD COLUMN issue_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_woof_builds_issue ON woof_builds (world, issue_id);
-- 大家替提案評分：1～5 顆星，一台裝置（登入的是帳號）一票、可以改
CREATE TABLE IF NOT EXISTS civic_ratings (
  build_id INTEGER NOT NULL,
  who TEXT NOT NULL,
  stars INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (build_id, who)
);
