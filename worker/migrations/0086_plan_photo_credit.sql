-- 規劃照片的來源（2026-12-24）：管理者幫忙放的開放授權照片要標作者、授權。JSON {text, url}；使用者自己的照片是空的
ALTER TABLE plan_photos ADD COLUMN credit TEXT;
