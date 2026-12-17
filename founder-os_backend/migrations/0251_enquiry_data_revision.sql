-- 0251 — Enquiry data revision (2026-12-17).
-- One counter row that the database itself bumps on EVERY write to Enquiry or
-- Estimate (insert / update / delete), whichever code path made it. The cached
-- Management / Procurement / Sales queues record the revision they were built
-- from and are rebuilt as soon as it moves, so a save can never be overwritten
-- on screen by a queue copy built before it (see queues-cache.ts).
CREATE TABLE IF NOT EXISTS EnquiryDataRev (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO EnquiryDataRev (id, rev) VALUES (1, 0);
CREATE TRIGGER IF NOT EXISTS trg_enquiry_rev_ins AFTER INSERT ON Enquiry BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_enquiry_rev_upd AFTER UPDATE ON Enquiry BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_enquiry_rev_del AFTER DELETE ON Enquiry BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_estimate_rev_ins AFTER INSERT ON Estimate BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_estimate_rev_upd AFTER UPDATE ON Estimate BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; END;
CREATE TRIGGER IF NOT EXISTS trg_estimate_rev_del AFTER DELETE ON Estimate BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; END;
