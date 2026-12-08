-- 景點規劃的後續貼文（2026-12-08 使用者說後續還有貼文可以用補充的方式加進去；選了同一個帳號發的誰都可以直接加、只從規劃卡片的按鈕加）：
-- 這則貼文加到哪個景點規劃（規劃第一則貼文的 posts.id）；每一站的 events.extra.plan.of 也記這個
ALTER TABLE posts ADD COLUMN plan_of TEXT;
