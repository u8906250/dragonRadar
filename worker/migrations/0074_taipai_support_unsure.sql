-- 台派店家的補充貼文（2026-12-16 使用者說店家判斷出重複也要提供加入台派分數）：AI 看不出是台派的貼文也能補充了，
-- 管理者審核時要知道：NULL 是 AI 判成台派的，有值是看不出來（AI 寫的原因，沒寫是空字串）
ALTER TABLE taipai_supports ADD COLUMN unsure TEXT;
