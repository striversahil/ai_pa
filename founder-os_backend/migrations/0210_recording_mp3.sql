-- 0210: every call recording in the cloud is MP3 (founder request 2026-12-05).
-- Phones upload whatever their recorder makes (AMR/AWB, M4A, 3GP, ...; unknown
-- types were even stored under a .m4a name). The 5-min GitHub runner converts
-- each non-MP3 object with ffmpeg (scripts/recording-mp3-runner.js) and the
-- Worker swaps the row to the .mp3 key. A file ffmpeg cannot read is marked here
-- so it is never retried every tick; the original stays playable as a download.
-- Apply ONCE (ALTER TABLE is not idempotent).
ALTER TABLE DeviceCall ADD COLUMN recordingMp3Error TEXT NOT NULL DEFAULT '';
