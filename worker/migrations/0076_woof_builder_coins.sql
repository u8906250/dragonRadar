-- 建造小幫手開放給大家用（2026-12-17 使用者說「其他人可以用順幣請他蓋 一次10個順幣 直到金額爆掉」）：
-- device_id 是誰請他蓋的（裝置代碼的雜湊或帳號 id；空的是管理者）、coins 扣了幾枚順幣（沒蓋成就退回）、token 只用來跟扣順幣對起來
ALTER TABLE woof_jobs ADD COLUMN device_id TEXT;
ALTER TABLE woof_jobs ADD COLUMN coins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE woof_jobs ADD COLUMN token TEXT;
-- 作品是誰請他蓋的：公開之前只有那個人和管理者看得到
ALTER TABLE woof_builds ADD COLUMN device_id TEXT;
