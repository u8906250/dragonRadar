-- 景點雷達自己排的規劃：待辦清單（2026-12-24 使用者說四個功能都做；預訂、填入境卡這些可以打勾），JSON 陣列 {id, text, due, done}；沒有是 NULL。公開的不顯示
ALTER TABLE sight_plans ADD COLUMN todos TEXT;
