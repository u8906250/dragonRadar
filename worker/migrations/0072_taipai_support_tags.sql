-- 台派店家的補充貼文讀到的店家標籤（2026-12-14 使用者說「補充台派 如果有新的標籤也幫我補進去」）：
-- JSON 陣列，補充時記下，審核通過時沒有的補到店家上；NULL 是這個欄位加之前補充的（管理者跑一次 fill-tags 補）
ALTER TABLE taipai_supports ADD COLUMN tags TEXT;
