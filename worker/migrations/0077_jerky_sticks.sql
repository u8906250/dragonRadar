-- 雞肉乾一包五根，餵小法一次吃一根（2026-12-18 使用者說「餵小法一包雞肉乾改成一根雞肉乾」）：
-- eaten 是這一包吃掉幾根，吃到第五根才記 used_at（used_for = feed:xiaofa）；其他道具都是 0
ALTER TABLE item_grants ADD COLUMN eaten INTEGER NOT NULL DEFAULT 0;
