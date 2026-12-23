-- 景點雷達自己排的規劃：每天一個備註（2026-12-23 使用者說每天也有一個備註），JSON 陣列照第幾天排、沒寫的是 null；整個都沒寫是 NULL
ALTER TABLE sight_plans ADD COLUMN day_notes TEXT;
