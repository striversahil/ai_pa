-- 0275 — per-enquiry revision + indexes for the heaviest reads (2026-12-23).
--
-- EnquiryDataRev (0251) says THAT something changed, so every save rebuilt the
-- Management / Procurement queues from the whole Enquiry table. EnquiryRowRev
-- says WHICH enquiry changed, so a rebuild re-reads only those rows
-- (modules/enquiries/queues-cache.ts). Both are written by the database itself,
-- whatever code path saved. Quotation writes count too: the quotation's status
-- decides whether an enquiry is still live for Procurement. Additive: the 0251
-- triggers stay, a write simply moves the counter twice.
CREATE TABLE IF NOT EXISTS EnquiryRowRev (enquiryId TEXT PRIMARY KEY, rev INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_enquiry_row_rev ON EnquiryRowRev(rev);
CREATE TRIGGER IF NOT EXISTS trg_enquiry_rowrev_ins AFTER INSERT ON Enquiry BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (NEW.id, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
CREATE TRIGGER IF NOT EXISTS trg_enquiry_rowrev_upd AFTER UPDATE ON Enquiry BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (NEW.id, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
CREATE TRIGGER IF NOT EXISTS trg_enquiry_rowrev_del AFTER DELETE ON Enquiry BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (OLD.id, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
CREATE TRIGGER IF NOT EXISTS trg_quote_rowrev_ins AFTER INSERT ON core_quote WHEN NEW.enquiryId <> '' BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (NEW.enquiryId, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
CREATE TRIGGER IF NOT EXISTS trg_quote_rowrev_upd AFTER UPDATE ON core_quote WHEN NEW.enquiryId <> '' BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (NEW.enquiryId, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
CREATE TRIGGER IF NOT EXISTS trg_quote_rowrev_moved AFTER UPDATE OF enquiryId ON core_quote WHEN OLD.enquiryId <> '' AND OLD.enquiryId <> NEW.enquiryId BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (OLD.enquiryId, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
CREATE TRIGGER IF NOT EXISTS trg_quote_rowrev_del AFTER DELETE ON core_quote WHEN OLD.enquiryId <> '' BEGIN UPDATE EnquiryDataRev SET rev = rev + 1 WHERE id = 1; INSERT INTO EnquiryRowRev (enquiryId, rev) VALUES (OLD.enquiryId, (SELECT rev FROM EnquiryDataRev WHERE id = 1)) ON CONFLICT(enquiryId) DO UPDATE SET rev = excluded.rev; END;
-- Sales "Quotation created" list: newest-touched quoted enquiries.
CREATE INDEX IF NOT EXISTS idx_enquiry_ratestatus_updated ON Enquiry(rateStatus, updatedAt DESC, id DESC);
-- Stuck-intake sweeper: enquiries touched in the last day.
CREATE INDEX IF NOT EXISTS idx_enquiry_updated ON Enquiry(updatedAt);
-- Customer lookup by exact name (modules/sales-regions/region-sync.ts#matchCustomerId).
CREATE INDEX IF NOT EXISTS idx_core_customer_match_name ON core_customer(LOWER(TRIM(COALESCE(NULLIF(TRIM(displayName), ''), companyName))));
-- Client-type counts (modules/master-data/type-bases.ts), answered from the index.
CREATE INDEX IF NOT EXISTS idx_core_customer_typebase_status ON core_customer(customerTypeBase, status);
-- Call recordings still to convert (modules/device-calls/mp3.ts#pendingMp3).
CREATE INDEX IF NOT EXISTS idx_device_call_mp3_pending ON DeviceCall(attemptAt) WHERE recordingState = 'uploaded' AND recordingKey <> '' AND recordingMp3Error = '' AND substr(lower(recordingKey), -4) <> '.mp3';
