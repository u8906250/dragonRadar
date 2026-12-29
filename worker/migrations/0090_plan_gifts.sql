-- 景點雷達自己排的規劃：伴手禮清單（2026-12-29 使用者說「幫我新增一個伴手禮的清單」），JSON 陣列 {id, text, place, note, done}；沒有是 NULL。公開的不顯示
ALTER TABLE sight_plans ADD COLUMN gifts TEXT;
