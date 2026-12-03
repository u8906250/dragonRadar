-- 店家的細類（2026-12-03 使用者說餐廳、美容分細類，例如「餐廳｜義式」「美容｜美甲」；存在 events.extra.sub）
-- 回報問題的「類型錯誤」：回報的人一起選的細類（key）
ALTER TABLE event_feedback ADD COLUMN sub TEXT;
-- 手動改的店家類型（kind = 'topic'）一起選的細類：key；空字串是選了不分細類；NULL 是沒選（重新判讀照判讀出來的）
ALTER TABLE manual_fixes ADD COLUMN sub TEXT;
