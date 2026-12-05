-- 0209 — Auto dialer 1.2.7: connected leads never loop, live account, call-log thread.
--
-- DialerQueue.settledBy: idempotencyKey of the call that last settled the row.
--   The old guard ("row touched after this call was placed") compared the
--   phone's clock with the server's, so a phone running a few minutes behind
--   never settled a fresh lead and it was dialed again and again even after a
--   connected disposition. A resend of the same call is now recognised by key.
-- DeviceRegistration.liveCustomerId/liveMobile/liveCallKey: who the phone is
--   dialing right now, so the agent's Founder OS opens that account live.
-- Indexes: the per-customer call-log thread reads DeviceCall by customer + number.
--
-- NOTE: ALTER TABLE ... ADD COLUMN is not idempotent in SQLite. Apply once.
ALTER TABLE DialerQueue ADD COLUMN settledBy TEXT NOT NULL DEFAULT '';
ALTER TABLE DeviceRegistration ADD COLUMN liveCustomerId TEXT NOT NULL DEFAULT '';
ALTER TABLE DeviceRegistration ADD COLUMN liveMobile TEXT NOT NULL DEFAULT '';
ALTER TABLE DeviceRegistration ADD COLUMN liveCallKey TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_device_call_customer ON DeviceCall(customerId);
CREATE INDEX IF NOT EXISTS idx_device_call_number ON DeviceCall(numberE164);
