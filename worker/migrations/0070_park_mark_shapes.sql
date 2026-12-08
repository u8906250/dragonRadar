-- 3D 國館的標記加草地、地板（一塊長方形：w 寬、l 長，公尺，長的那邊朝 heading）和樹（w 是樹冠多寬；
-- src_lat、src_lng 是把航照判讀的哪一棵樹移到這裡，沒有就是新補的一棵）。2026-12-08 使用者說加草地、地板、樹
ALTER TABLE park_marks ADD COLUMN w REAL;
ALTER TABLE park_marks ADD COLUMN l REAL;
ALTER TABLE park_marks ADD COLUMN src_lat REAL;
ALTER TABLE park_marks ADD COLUMN src_lng REAL;
