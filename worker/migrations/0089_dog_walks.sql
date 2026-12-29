-- 帶小法出門（2026-12-29 使用者說「帶他出去5次 新增牽繩道具 可重複使用 並增加收藏卡片」）：
-- 餵了雞肉乾、一起走出國館一次一筆，滿 5 次給牽繩（item_grants 的 leash，不會用掉）和 No.006 卡；拿到以後不再記
CREATE TABLE IF NOT EXISTS dog_walks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dog_walks_device ON dog_walks (device_id);
