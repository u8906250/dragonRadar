-- 汪星的作品（2026-12-16 使用者說要讓 Claude 理解汪星 3D 的世界、自己建構，只能蓋在國館外面）：
-- 一個作品一列，parts 是零件的 JSON（格式在 web/src/woof-build.ts）；public 0 是只有管理者看得到；removed 1 是拆掉了（留著可以還原）
CREATE TABLE IF NOT EXISTS woof_builds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  heading REAL NOT NULL DEFAULT 0,
  parts TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  public INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- 每次改之前的樣子（可以還原成哪一版）
CREATE TABLE IF NOT EXISTS woof_build_versions (
  build_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  note TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  heading REAL NOT NULL,
  parts TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (build_id, version)
);
