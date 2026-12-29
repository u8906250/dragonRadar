-- 「滅鼠行動」過關有一張收集卡（No.004，2026-12-29 使用者說的）：在這之前已經過關的人補一張，照過關的先後算第幾位
INSERT OR IGNORE INTO card_claims (card, device_id, place, created_at)
  SELECT 'rat', device_id, '民權東路三段60巷', MIN(ended_at) FROM rat_runs WHERE clear = 1 AND ended_at IS NOT NULL GROUP BY device_id ORDER BY MIN(ended_at), device_id;
