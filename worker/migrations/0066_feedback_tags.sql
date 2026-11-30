-- 回報問題的「關鍵字」（2026-11-30 使用者說台派雷達回報問題可以增加標籤；台派、書店、美食品味的店家）：回報的人改成的整組關鍵字（JSON 陣列）
ALTER TABLE event_feedback ADD COLUMN tags TEXT;
-- 手動改的店家關鍵字：kind = 'tags'，place_key 是那個地點，at_key 是 0，tags 是整組關鍵字（JSON 陣列）；重新判讀這則貼文時同一個地點照樣用
ALTER TABLE manual_fixes ADD COLUMN tags TEXT;
