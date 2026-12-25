-- 0280_hr_hiring_kit_bui_positions.sql — load the founder's BUI position
-- hiring kit (bui_position.json: 17 positions × SOP / JD / questionnaire)
-- into the HR Hiring Kit.
--
-- Existing roles are matched to their older hiring-kit names and renamed to
-- the canonical JSON title (id, createdBy, videoUrl and other fields stay):
--   telecaller              → Sales Coordinator / Executive
--   procurement             → Purchase Manager
--   mis                     → MIS Executive
--   fieldstaff              → Field Sales Executive
--   headsales               → Sales Head
--   digitalmarketingsenior  → Digital Marketing Head
--   digitalmarketingjunior  → Digital Marketing Executive
--   hr                      → HR Manager
--   teamlead                → Sales Team Leader
-- AI Automation Specialist, Senior Accountant and Junior Accountant already
-- match exactly. The remaining 5 roles are inserted as new positions.
--
-- Every position gets exactly one markdown document per kind. Existing
-- documents are overwritten on (positionId, kind); content is stored verbatim
-- from the JSON. Deterministic ids + upserts make this re-runnable.

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Sales Coordinator / Executive', "nameKey" = 'salescoordinatorexecutive', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'telecaller'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'salescoordinatorexecutive');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Purchase Manager', "nameKey" = 'purchasemanager', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'procurement'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'purchasemanager');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'MIS Executive', "nameKey" = 'misexecutive', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'mis'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'misexecutive');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Field Sales Executive', "nameKey" = 'fieldsalesexecutive', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'fieldstaff'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'fieldsalesexecutive');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Sales Head', "nameKey" = 'saleshead', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'headsales'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'saleshead');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Digital Marketing Head', "nameKey" = 'digitalmarketinghead', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'digitalmarketingsenior'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'digitalmarketinghead');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Digital Marketing Executive', "nameKey" = 'digitalmarketingexecutive', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'digitalmarketingjunior'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'digitalmarketingexecutive');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'HR Manager', "nameKey" = 'hrmanager', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'hr'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'hrmanager');

UPDATE "HumanResourcesHiringPosition"
   SET "name" = 'Sales Team Leader', "nameKey" = 'salesteamleader', "updatedAt" = datetime('now')
 WHERE "nameKey" = 'teamlead'
   AND NOT EXISTS (SELECT 1 FROM "HumanResourcesHiringPosition" WHERE "nameKey" = 'salesteamleader');

-- Insert any position that does not exist yet (exact matches are untouched).
INSERT OR IGNORE INTO "HumanResourcesHiringPosition"
  ("id", "name", "nameKey", "createdBy", "createdAt", "updatedAt")
VALUES
  ('hr-hiring-position-0001', 'Peon / Office Assistant', 'peonofficeassistant', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0002', 'Sales Coordinator / Executive', 'salescoordinatorexecutive', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0003', 'Store & Dispatch Manager', 'storedispatchmanager', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0004', 'E-Commerce Marketing Executive', 'ecommercemarketingexecutive', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0005', 'Customer Care Representative', 'customercarerepresentative', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0006', 'Purchase Manager', 'purchasemanager', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0007', 'Senior Accountant', 'senioraccountant', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0008', 'Junior Accountant', 'junioraccountant', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0009', 'Operations Manager', 'operationsmanager', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0010', 'MIS Executive', 'misexecutive', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0011', 'Field Sales Executive', 'fieldsalesexecutive', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0012', 'AI Automation Specialist', 'aiautomationspecialist', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0013', 'Sales Head', 'saleshead', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0014', 'Digital Marketing Head', 'digitalmarketinghead', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0015', 'Digital Marketing Executive', 'digitalmarketingexecutive', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0016', 'HR Manager', 'hrmanager', 'hiring-kit-backfill', datetime('now'), datetime('now')),
  ('hr-hiring-position-0017', 'Sales Team Leader', 'salesteamleader', 'hiring-kit-backfill', datetime('now'), datetime('now'));

-- Peon / Office Assistant
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0001-sop', p."id", 'sop', '# Peon / Office Assistant: Standard Operating Procedure

*Standard Operating Procedure | Administration & Hospitality Support*

### Daily Tasks & Operational Checklist

- Open office premises and ensure cabins, reception, and meeting rooms are clean before 8:40 AM.
- Serve tea/coffee/water to staff and visitors on schedule.
- Check pantry stock, drinking water, and stationery levels daily.
- Handle photocopying, printing, scanning, and inter-departmental document delivery.
- Execute assigned bank visits, courier dispatches, or external errands.
- Secure and assist in closing the office at 7:00 PM.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Office cleanliness | Maintain cleanliness and organization |
| Tea/coffee service | Timely service to employees and guests |
| Document delivery | Accurate and timely delivery |
| Meeting arrangements | Meeting rooms ready before scheduled meetings |
| Pantry management | Maintain adequate pantry supplies |
| Attendance & punctuality | Follow office timings and attendance rules |
| Task completion | Complete assigned work within timelines |
| Professional conduct | Maintain discipline and polite behaviour |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'peonofficeassistant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0001-jd', p."id", 'jd', '# Peon / Office Assistant: Job Description

| Field | Details |
|---|---|
| Designation | Peon / Office Assistant |
| Reporting To | Admin Manager / HR / Office Manager |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 |
| Salary Package | ₹10,000 – ₹15,000 per month |
| Working Timing | 8:40 AM to 7:00 PM |
| Qualification & Experience | Minimum 10th or 12th Pass; previous office experience and two-wheeler preferred. |

### Job Description & Role Overview

The Peon / Office Assistant is responsible for maintaining office cleanliness, hospitality services, routine document and file movement, pantry inventory monitoring, and general administrative errands to ensure a smooth and well-organized workplace.

### Key Responsibilities

- **Office Cleanliness & Maintenance:** Ensure cleanliness and proper maintenance of office cabins, meeting rooms, reception areas, and common spaces; keep office furniture, tables, and equipment neat and organized.
- **Tea, Coffee & Hospitality:** Serve tea, coffee, water, and refreshments to employees, management, and visitors; arrange refreshments during meetings/conferences; ensure cleanliness of cups, glasses, and pantry utensils.
- **Document & File Handling:** Deliver documents, files, letters, and office materials between departments; handle photocopying, scanning, printing; ensure confidential documents are delivered safely to the concerned person.
- **Office Administration Support:** Assist HR, Accounts, Admin, and other departments with routine office work; arrange stationery and support organizing office records.
- **Office Supplies & Inventory:** Monitor pantry items, drinking water, stationery, and housekeeping supplies; inform Admin about low stock; assist in receiving and distributing supplies.
- **General Office Support:** Assist with bank visits, courier dispatch, document collection, and official errands; support opening/closing office arrangements; report electrical, plumbing, or furniture maintenance issues.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'peonofficeassistant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0001-questionnaire', p."id", 'questionnaire', '# Peon / Office Assistant: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. Are you comfortable with the office timing (8:40 AM to 7:00 PM) and location?**\
Model Answer: Yes, I am punctual, reliable, and comfortable with the full shift timing and commuting to Bhikaji Cama Place daily.

**Q2. Do you know how to operate basic office machines like printers, scanners, and photocopiers?**\
Model Answer: Yes, I have basic hands-on experience with printing, scanning, and photocopying documents cleanly and safely.

**Q3. How do you ensure confidentiality when delivering important office documents?**\
Model Answer: I deliver sealed or confidential documents directly into the hands of the concerned person without reading, leaving them unattended, or sharing them with anyone else.

**Q4. What would you do if pantry supplies or drinking water run low?**\
Model Answer: I monitor stock levels daily and immediately inform the Admin Department before items run out completely so timely replenishment can be arranged.

**Q5. Do you own a two-wheeler for urgent bank visits or courier errands?**\
Model Answer: Yes/No (Candidate to confirm availability of a valid driving license and two-wheeler for official errands as preferred by the company).
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'peonofficeassistant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Sales Coordinator / Executive
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0002-sop', p."id", 'sop', '# Sales Coordinator / Executive: Standard Operating Procedure

*Standard Operating Procedure | Sales & Business Development*

### Daily Tasks & Operational Checklist

- Checking emails, WhatsApp & answering incoming calls.
- Estimate follow-ups and recall.
- Estimate creation.
- SO Creation (Account creation, email writing if required).
- Digi Lead Call.
- Report Task at day end.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'salescoordinatorexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0002-jd', p."id", 'jd', '# Sales Coordinator / Executive: Job Description

| Field | Details |
|---|---|
| Designation | Sales Coordinator / Executive |
| Salary Package | ₹20,000 – ₹30,000 In-Hand + Performance-Based Incentives |
| Experience Required | 2 – 5 Years |
| Minimum Qualification | Graduate |
| Mandatory Fields | Location within 10 KM \| Resume \| Married (Male) \| Age: 30–40 years |

### Job Description & Role Overview

We are looking for a Sales Coordinator / Executive (Married Candidate) to join Brindavan Udyog (India). This role involves acquiring new clients, driving business growth, building customer relationships, identifying leads, pitching products/services, and achieving sales targets.

### Key Responsibilities

- Contact inbound and outbound leads via phone, email, WhatsApp, or CRM.
- Understand customer requirements and explain products/services clearly.
- Qualify leads and identify genuine prospects.
- Follow up regularly to move leads through the sales funnel.
- Coordinate with the sales team for meetings, demos, or site visits.
- Handle objections and provide accurate information to customers.
- Maintain lead data, follow-up status, and conversion reports.
- Ensure timely closure and handover to sales/accounts teams.
- Achieve daily, weekly, and monthly conversion targets and maintain professional communication.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'salescoordinatorexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0002-questionnaire', p."id", 'questionnaire', '# Sales Coordinator / Executive: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. What do you understand by lead conversion?**\
Model Answer: Lead conversion is the process of turning an initial inquiry or potential buyer (lead) into a paying customer by understanding their needs, building trust, following up consistently, and closing the sale.

**Q2. What are the key responsibilities of a Lead Conversion Executive?**\
Model Answer: Contacting inbound/outbound leads, qualifying prospects, explaining products, preparing estimates/SOs, handling objections, following up systematically, updating CRM records, and achieving conversion targets.

**Q3. What is the difference between a lead and a prospect?**\
Model Answer: A lead is anyone who shows initial interest or provides contact details. A prospect is a qualified lead who matches the target customer profile, has a genuine need, budget, and authority to buy.

**Q4. Why is follow-up important in lead conversion?**\
Model Answer: Most buyers do not purchase on the first contact. Timely, polite follow-ups keep the brand top-of-mind, resolve doubts, build trust, and significantly improve conversion rates.

**Q5. What details should be captured from a lead during the first call?**\
Model Answer: Name, company name, contact number/email, location, exact product requirement, quantity, expected timeline, budget range, and preferred mode of communication.

**Q6. How would you explain a product/service to a customer who is not interested initially?**\
Model Answer: I listen calmly, ask open-ended questions to understand their current pain point, keep the pitch brief focusing on one key benefit (cost/quality/speed), and request permission to share a brief catalog or follow up later.

**Q7. How do you build trust with a customer over the phone?**\
Model Answer: By speaking clearly and politely, listening actively, knowing product details thoroughly, giving honest timelines/pricing, and delivering on every promised follow-up call or email.

**Q8. Explain the lead conversion process step by step.**\
Model Answer: 1) Capture lead → 2) First contact & requirement gathering → 3) Qualification → 4) Product pitch & estimate creation → 5) Follow-up & objection handling → 6) Final negotiation & closure → 7) SO creation & handover to accounts/dispatch.

**Q9. What actions will you take after the first interaction with a lead?**\
Model Answer: Immediately log notes in the CRM/tracker, send the requested product details or estimate via WhatsApp/email, thank them for their time, and schedule a clear reminder for the next follow-up.

**Q10. How do you prioritize multiple leads?**\
Model Answer: I prioritize by urgency, buying readiness (hot/warm/cold), deal value, and scheduled follow-up timelines—handling hot leads and pending estimates first.

**Q11. What tools or software can be used for lead management?**\
Model Answer: CRM platforms (like Zoho CRM, HubSpot, LeadSquared, Salesforce), Google Sheets/Excel trackers, WhatsApp Business, and email automation tools.

**Q12. A lead is not responding after multiple follow-ups. What will you do?**\
Model Answer: I switch communication channels (e.g., from call to WhatsApp/email) with a concise value-focused message. If still unresponsive after 4–5 attempts, I move them to a periodic nurture list and politely leave the door open.

**Q13. A customer is interested but says the price is high. How will you handle it?**\
Model Answer: I acknowledge their concern, emphasize the product’s quality, durability, warranty, and service value rather than rushing to discount, compare total cost of ownership, and explore volume/bundle options if needed.

**Q14. You mistakenly marked a lead as ''not interested'' which later turns out to be genuine. What will you do?**\
Model Answer: I immediately correct the status in the CRM, apologize to the customer if needed, re-engage them promptly with the required details, and double-check my qualification criteria to avoid repeating the error.

**Q15. How do you handle rejection and pressure in a target-based role?**\
Model Answer: I view rejection as part of sales rather than personal criticism. I analyze why a deal was lost, stay disciplined with daily activity targets (calls/follow-ups), and maintain a positive, solution-oriented mindset.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'salescoordinatorexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Store & Dispatch Manager
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0003-sop', p."id", 'sop', '# Store & Dispatch Manager: Standard Operating Procedure

*Standard Operating Procedure | Warehouse, Inventory & Logistics Operations*

### Daily Tasks & Operational Checklist

- Ensure store cleanliness, safety, hygiene, and discipline.
- Check staff attendance, assign duties, train/guide staff, and resolve conflicts.
- Ensure shelves are properly stocked, arranged, and monitor fast-moving/low-stock items.
- Coordinate replenishment with warehouse/suppliers and watch for theft, damage, or losses.
- Verify inward/outward stock entries, conduct spot checks, and update inventory records/system.
- Verify cash, card, UPI, and online transactions; approve refunds/exchanges per policy.
- Prepare daily sales/expense reports, maintain compliance registers, secure cash/stock/premises, and plan next day''s priorities.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'storedispatchmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0003-jd', p."id", 'jd', '# Store & Dispatch Manager: Job Description

| Field | Details |
|---|---|
| Designation | Store & Dispatch Manager |
| Salary Package | ₹15,000 – ₹20,000 In-Hand per month (Growth opportunities available) |
| Experience Required | 2 – 3 Years in Store, Inventory, or Dispatch Management |
| Minimum Qualification | Graduate |
| Key Competencies | Inventory procedures, packing standards, courier/transport/logistics documentation |

### Job Description & Role Overview

We are looking for a Store & Dispatch Manager with a positive attitude and practical warehouse/dispatch experience to oversee store operations, inventory management, packing verification, and nationwide dispatch coordination at Brindavan Udyog (India).

### Key Responsibilities

- Manage goods, pack orders safely, and maintain accurate stock & storage records.
- Prepare packing lists and maintain accurate documentation for every dispatch.
- Capture clear photos of goods before packing and after packing for verification and record-keeping.
- Identify goods according to orders and prepare them for dispatch.
- Coordinate appropriate dispatch modes (courier, transport, rail, bus, porter) based on location and urgency across India.
- Ensure proper storage, handling, and arrangement of goods at designated warehouse locations.
- Accurately update labels, invoices, packing lists, and dispatch documents.
- Process receipts and dispatch-related paperwork on time; coordinate with transporters, courier partners, and logistics vendors.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'storedispatchmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0003-questionnaire', p."id", 'questionnaire', '# Store & Dispatch Manager: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. Store Manager ki key responsibilities kya hoti hain?**\
Model Answer: Inventory control, inward/outward stock management, order packing, pre- and post-packing photo verification, dispatch coordination (courier/transport/rail/bus), documentation (packing list, GRN, invoice), staff supervision, and store security.

**Q2. Store Manager cost control aur efficiency improve karne mein kaise contribute karta hai?**\
Model Answer: By preventing overstocking, theft, and damage, optimizing packing materials, selecting the most cost-effective transport mode, reducing dispatch errors, and maintaining accurate FIFO/reorder levels.

**Q3. Inventory management kya hota hai aur yeh kyun important hai?**\
Model Answer: Inventory management is tracking and controlling stock levels (inward, storage, outward). It prevents stockouts (lost sales), avoids dead stock (blocked capital), and ensures timely order fulfillment.

**Q4. Store mein kaun-kaun se documents / records maintain kiye jaate hain?**\
Model Answer: GRN (Goods Receipt Note), Stock Register/Ledger, Bin Cards, Packing Lists, Tax Invoices, Dispatch/LR Registers, Return/Damage Registers, and Daily Attendance/Expense logs.

**Q5. Store mein material receive karte waqt aap kaun-se steps follow karenge?**\
Model Answer: Verify PO and invoice, physically count quantities, inspect for damage/quality defects, take photos if discrepancies exist, update GRN/stock register, and move goods to their designated bin/location.

**Q6. Aap materials ka proper storage aur identification kaise ensure karte hain?**\
Model Answer: By using clearly labeled racks/bins, SKU codes, designated zones for fast-moving vs. slow-moving items, FIFO (First-In, First-Out) arrangement, and maintaining clean aisles.

**Q7. Stock reconciliation kya hota hai? Aur yeh kitni frequently ki jaani chahiye?**\
Model Answer: Matching physical stock with book/system stock. High-value or fast-moving items should be checked weekly/fortnightly via spot checks, and full reconciliation should happen monthly/quarterly.

**Q8. Damaged, expired ya excess stock ko aap kaise handle karenge?**\
Model Answer: Segregate it in a separate quarantine area, log it in the damage/excess register with photos, inform management/purchase team immediately, and initiate replacement, return, or write-off per policy.

**Q9. GRN (Goods Receipt Note) kya hota hai aur iska purpose kya hota hai?**\
Model Answer: A GRN is an internal document prepared upon receiving goods from a supplier. It confirms the exact quantity and condition received, used to match against the PO and supplier invoice before payment.

**Q10. Bin card aur stock ledger kya hote hain?**\
Model Answer: A Bin Card tracks physical stock quantity movements directly at the storage bin/rack. A Stock Ledger is maintained by accounts/store office and tracks both quantity and monetary value.

**Q11. Minimum stock level aur reorder level kya hota hai?**\
Model Answer: Minimum stock level is the safety threshold below which stock should not drop. Reorder level is the trigger point at which a new purchase request must be raised to avoid stockout during lead time.

**Q12. Store Manager management ko kaun-kaun se reports submit karta hai?**\
Model Answer: Daily inward/outward dispatch report, low-stock/reorder report, damaged/slow-moving stock report, stock reconciliation report, and daily expense/staff attendance report.

**Q13. Agar physical stock, book stock se kam ho, toh aap kya action lenge?**\
Model Answer: Recount thoroughly, check recent inward/outward vouchers, dispatch logs, and unrecorded entries; review CCTV/access logs if needed; document the shortage and report immediately to management.

**Q14. Agar urgent material chahiye aur stock available na ho, toh aap kya karenge?**\
Model Answer: Inform the Purchase Manager and Sales/Management immediately, arrange emergency local sourcing or alternate stock transfer, and communicate revised delivery timelines proactively.

**Q15. Aap store mein manpower aur discipline kaise manage karte hain?**\
Model Answer: Set clear daily duties and timelines, monitor attendance, lead by example, train staff on packing/safety standards, resolve conflicts fairly, and enforce accountability.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'storedispatchmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- E-Commerce Marketing Executive
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0004-sop', p."id", 'sop', '# E-Commerce Marketing Executive: Standard Operating Procedure

*Standard Operating Procedure | Online Marketplaces & Digital Growth*

### Daily Tasks & Operational Checklist

- Review ad performance (spend, clicks, ROI); monitor order volume, cancellations, and returns.
- Check emails, dashboards, and platform alerts; activate/monitor offers, discounts, coupons, and creatives.
- Upload new listings, optimize SEO titles/descriptions/keywords, update pricing and stock compliance.
- Monitor seller panels, track commissions/penalties/SLAs, resolve platform issues, and coordinate with logistics.
- Monitor customer reviews/ratings, respond to queries/escalations, track fast/slow-moving SKUs, and prepare daily sales/marketing reports.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'ecommercemarketingexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0004-jd', p."id", 'jd', '# E-Commerce Marketing Executive: Job Description

| Field | Details |
|---|---|
| Designation | E-Commerce Marketing Executive |
| Salary Package | ₹20,000 – ₹35,000 In-Hand per month |
| Experience Required | 3 – 5 Years |
| Minimum Qualification | Graduate (Amazon, Flipkart, Meesho interface knowledge required) |
| Mandatory Fields | Location within 10 KM \| Resume \| Male/Female \| Age: 30–40 years |

### Job Description & Role Overview

Responsible for planning and managing online sales and marketing activities across marketplaces such as Amazon, Flipkart, Meesho, Myntra, Nykaa, and Blinkit—including product listings, visibility optimization, ad campaigns, order/return processing, and weekly P&L statements.

### Key Responsibilities

- Create, manage, and update accurate product listings (titles, descriptions, images, prices, stock).
- Optimize listings using SEO keywords to improve visibility, traffic, and conversions.
- Plan and run online advertising, promotional campaigns, pricing, discounts, and offers.
- Coordinate order processing and FBA / fulfillment center shipments.
- Track and manage product returns, refunds, customer queries, and file claims for lost/damaged items.
- Monitor platform performance, analyze sales data, and prepare weekly Profit & Loss (P&L) statements.
- Collaborate with marketing, operations, and logistics teams and maintain high customer response rates.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'ecommercemarketingexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0004-questionnaire', p."id", 'questionnaire', '# E-Commerce Marketing Executive: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. What does an E-Commerce Marketing Executive do in their job?**\
Model Answer: Manages marketplace seller accounts, optimizes listings, runs paid ads/promotions, coordinates fulfillment and returns, tracks reviews, and analyzes sales/P&L data to grow online revenue.

**Q2. Can you name five popular online selling websites or marketplaces?**\
Model Answer: Amazon, Flipkart, Meesho, Myntra, and Nykaa (also Blinkit, JioMart).

**Q3. What is the difference between online marketing and traditional marketing?**\
Model Answer: Online marketing uses digital channels (ads, SEO, social media) with real-time tracking, precise targeting, and measurable ROI, whereas traditional marketing uses TV, print, and billboards with broader, less measurable reach.

**Q4. What things affect a customer’s decision to buy a product online?**\
Model Answer: Product images, clear title/description, competitive pricing, discounts, customer ratings/reviews, delivery speed, return policy, and seller credibility.

**Q5. What is SEO and why is it important for online stores?**\
Model Answer: Search Engine Optimization involves using relevant keywords in titles, bullet points, and backend tags so products rank higher organically in marketplace searches, driving free traffic and sales.

**Q6. What is paid advertising? Can you give two examples?**\
Model Answer: Paid advertising is paying platforms to promote products for higher visibility. Examples: Amazon Sponsored Products (PPC) and Flipkart PLA (Product Listing Ads).

**Q7. What is a product listing and why is it important?**\
Model Answer: It is the online product page displaying images, title, specs, price, and reviews. It acts as the digital salesperson—a strong listing builds trust and converts views into orders.

**Q8. What information do you need to create a product listing?**\
Model Answer: SKU ID, HSN code, brand name, category, product title, bullet points, description, high-resolution images, MRP/selling price, GST rate, dimensions/weight, and stock count.

**Q9. How can you improve product titles and descriptions to increase sales?**\
Model Answer: Include high-intent search keywords naturally, highlight key features/benefits, size/material details, and answer common buyer questions clearly and concisely.

**Q10. What does pricing strategy mean in online selling?**\
Model Answer: Setting competitive yet profitable prices after factoring in product cost, marketplace commissions, shipping/closing fees, ad spend, GST, and expected return rates.

**Q11. How do discounts, offers, and coupons help increase sales?**\
Model Answer: They create urgency, attract price-sensitive buyers, boost click-through rates during festive/sale events, and improve listing ranking velocity.

**Q12. What does conversion rate mean in e-commerce?**\
Model Answer: The percentage of visitors who view a product listing and complete a purchase: (Total Orders / Total Sessions or Views) × 100.

**Q13. Can you name some tools used to track online sales performance?**\
Model Answer: Amazon Seller Central Analytics, Flipkart Seller Hub Insights, Google Analytics, Helium 10, Jungle Scout, and MS Excel.

**Q14. What is an e-commerce MIS report?**\
Model Answer: A structured Management Information System report summarizing daily/weekly orders, revenue, cancellations, returns, ad spend, commissions, and net profit/loss across platforms.

**Q15. Why is data analysis important in online marketing?**\
Model Answer: It identifies profitable vs. loss-making SKUs, highlights wasted ad spend, reveals return patterns, predicts inventory demand, and guides smarter scaling decisions.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'ecommercemarketingexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Customer Care Representative
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0005-sop', p."id", 'sop', '# Customer Care Representative: Standard Operating Procedure

*Standard Operating Procedure | Client Support, Order Tracking & Payment Collection*

### Daily Tasks & Operational Checklist

- **Order Confirmation:** Acknowledge receipt of client order and verify delivery address and transport mode.
- **Dispatch Coordination:** Liaise with dispatch team to ensure packing/shipping on promised timeline.
- **Documentation Sharing:** Send commercial invoice, packing list (with photos if applicable), and transport receipt.
- **Shipment Tracking & Delivery Confirmation:** Share proactive ETA updates and confirm successful delivery.
- **Feedback & Payment Collection:** Request Google review/feedback and follow up on all pending payments.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'customercarerepresentative'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0005-jd', p."id", 'jd', '# Customer Care Representative: Job Description

| Field | Details |
|---|---|
| Designation | Customer Care Representative |
| Salary Package | ₹15,000 – ₹20,000 In-Hand per month |
| Experience Required | 1 – 2 Years in customer service, client communication, or payment collection |
| Minimum Qualification | 12th Standard (Pass) |
| Additional Requirements | Must reside within 10 KM radius of office; Married Female is a plus. |

### Job Description & Role Overview

Serve as the primary point of contact for clients regarding order status, updates, delivery details, proactive payment collection, and gathering Google reviews/feedback to drive customer satisfaction and retention.

### Key Responsibilities

- Provide clear, timely communication regarding order status, updates, and delivery details.
- Proactively follow up with customers for timely payment collection and resolve billing inquiries.
- Request and gather customer reviews and feedback post-service (including Google reviews).
- Coordinate with internal sales and logistics teams for accurate, seamless order fulfillment.
- Document customer interactions, feedback, and payment records for management insights.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'customercarerepresentative'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0005-questionnaire', p."id", 'questionnaire', '# Customer Care Representative: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. How do you handle an angry or upset customer?**\
Model Answer: Listen calmly without interrupting, empathize and apologize for the inconvenience, gather facts, assure them of ownership, and provide a clear resolution timeline.

**Q2. What does good customer service mean to you?**\
Model Answer: Being polite, responsive, accurate, empathetic, and proactively keeping the customer informed so they feel valued and confident buying again.

**Q3. How would you explain a company policy that the customer doesn’t agree with?**\
Model Answer: Stay respectful, explain the reason behind the policy clearly without sounding defensive, and focus on what alternative solutions or help we can offer.

**Q4. A customer calls about a problem you don’t know the answer to. What will you do?**\
Model Answer: I stay transparent—tell the customer I want to give them accurate information, check internally with the concerned team, and call them back promptly at the promised time.

**Q5. How do you handle multiple customer queries at the same time?**\
Model Answer: Prioritize urgent issues (e.g., delayed dispatches/billing errors), use quick written templates for standard updates, log every query to avoid missing anyone, and maintain composure.

**Q6. Describe a time you went the extra mile for a customer.**\
Model Answer: Give a brief real example of tracking down an urgent shipment after hours, coordinating a replacement swiftly, or personally confirming delivery to ensure client satisfaction.

**Q7. How do you deal with work pressure or targets?**\
Model Answer: Stay organized with a daily checklist, break large tasks into time blocks, prioritize pending payments and active orders first, and keep a calm, positive tone on every call.

**Q8. Why do you want to work in customer care?**\
Model Answer: I enjoy interacting with people, solving problems smoothly, and building long-term client trust that directly supports company growth.

**Q9. How do you handle feedback from supervisors or customers?**\
Model Answer: I listen openly without defensiveness, view constructive feedback as a way to improve my service quality, and apply the suggested changes immediately.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'customercarerepresentative'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Purchase Manager
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0006-sop', p."id", 'sop', '# Purchase Manager: Standard Operating Procedure

*Standard Operating Procedure | Procurement, Vendor Management & Sourcing*

### Daily Tasks & Operational Checklist

- Evaluate incoming Sales Orders (SOs) and prioritize urgent/out-of-stock procurement.
- Consult Stock Manager daily on low-stock items; collect 3–5 comparative vendor quotations.
- Negotiate final pricing/terms and submit selected vendor details to Accounts for formal PO generation.
- Fulfill daily price requests for new products (min. 3 quotes) and build a state-wise vendor/manufacturer database.
- Coordinate material receipt with Stores, verify GRNs, submit verified PO/GRN/Invoice to Accounts, and update procurement trackers.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'purchasemanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0006-jd', p."id", 'jd', '# Purchase Manager: Job Description

| Field | Details |
|---|---|
| Designation | Purchase Manager |
| Salary Package | ₹15,000 – ₹20,000 In-Hand per month |
| Experience Required | 1 – 2 Years |
| Minimum Qualification | Graduate |
| Mandatory Fields | Location within 10 KM \| Resume \| Male \| Age: 25–30 years |

### Job Description & Role Overview

Manage essential procurement processes, vendor sourcing, comparative quotation analysis, cost control, and coordination with the Stock Manager and Accounts team to ensure optimal inventory levels and timely material delivery.

### Key Responsibilities

- **Procurement Planning & Inventory Coordination:** Review material requirements and plan purchases closely with the Stock Manager to prevent shortages or excess stock.
- **Vendor Management & Sourcing:** Source and collect 3–5 quotations from vendors per requirement; evaluate suppliers and negotiate best value.
- **Order Processing:** Forward selected quotations to the Accounts team for formal Purchase Order (PO) generation per company policy.
- **Cost Control:** Monitor daily expenses against budget, analyze quotations for cost-effectiveness, and track savings.
- **Quality & Delivery Coordination:** Coordinate with Stores for material receipt/quality checks and follow up with vendors on shortages/damages.
- **Documentation & Compliance:** Maintain accurate records of quotations, POs, GRNs, and correspondence.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'purchasemanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0006-questionnaire', p."id", 'questionnaire', '# Purchase Manager: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. Describe the procurement cycle in your previous role, from need identification to payment. What was your role in PO generation?**\
Model Answer: Need identification (via SO/Stock Manager) → Collecting 3–5 vendor quotes → Comparison & negotiation → Sending finalized selection to Accounts for formal PO generation → Delivery follow-up → GRN/quality verification → Forwarding verified PO, GRN & Invoice to Accounts for payment.

**Q2. How do you coordinate with a Stock or Inventory Manager to determine purchase quantities and timing?**\
Model Answer: By reviewing daily low-stock alerts, reorder levels, fast-moving SKU velocity, and open Sales Orders so we order the right quantity at the right time without blocking excess capital.

**Q3. Walk us through your process after receiving a purchase requisition, especially regarding vendor quotation collection and analysis.**\
Model Answer: Check exact specs/quantity → Send RFQs to 3–5 qualified vendors → Prepare a comparative sheet covering unit rate, GST, freight, delivery lead time, and payment terms → Negotiate best value → Submit approved quote to Accounts for PO.

**Q4. How do you ensure you get the best value when collecting and comparing multiple quotations?**\
Model Answer: Compare ''landed cost'' (price + tax + freight + packing) rather than just unit price, alongside product quality, delivery reliability, warranty, and credit terms.

**Q5. A vendor you selected is consistently late on deliveries after the PO is issued. How do you handle this?**\
Model Answer: Address the issue formally with documented delays, understand the root cause, enforce agreed timelines, shift urgent orders to backup approved vendors, and re-evaluate the vendor''s rating before future POs.

**Q6. In a process where the Accounts team generates the final PO, how do you ensure accuracy and clear communication of negotiated terms?**\
Model Answer: Send a standardized summary sheet containing exact SKU specs, negotiated unit price, GST, freight terms, delivery deadline, and payment terms—and review the draft PO before it is emailed to the vendor.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'purchasemanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Senior Accountant
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0007-sop', p."id", 'sop', '# Senior Accountant: Standard Operating Procedure

*Standard Operating Procedure | Finance, Taxation, Statutory Compliance & MIS*

### Daily Tasks & Operational Checklist

- Review/verify daily Tally/ERP entries, vouchers, general ledger/sub-ledgers, and trial balance.
- Supervise vendor bills, expense claims, customer invoices, receivables follow-up, and account reconciliations.
- Perform daily BRS, monitor cash flow/fund availability, and verify bank transactions.
- Review GST entries, prepare data for GSTR-1/GSTR-3B, and monitor TDS/TCS deductions and challans.
- Coordinate with auditors, banks, and tax consultants; prepare MIS reports; guide junior accountants.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'senioraccountant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0007-jd', p."id", 'jd', '# Senior Accountant: Job Description

| Field | Details |
|---|---|
| Designation | Senior Accountant |
| Salary Package | ₹25,000 – ₹35,000 In-Hand per month |
| Experience Required | 5 – 10 Years |
| Minimum Qualification | Graduate (Strong knowledge of Accounting & GAAP) |
| Mandatory Fields | Location within 10 KM \| Resume \| Male/Female \| Age: 30–50 years |

### Job Description & Role Overview

Manage financial transactions, ensure statutory tax compliance (GST, TDS, Income Tax), prepare accurate financial reports and MIS, oversee audits, and supervise/train junior accounting staff at Brindavan Udyog (India).

### Key Responsibilities

- Accounting & Financial Management
- Accounts Payable & Receivable
- Bank & Cash Management
- Taxation & Statutory Compliance (GST, TDS, Income Tax)
- Financial Reporting & MIS
- Audit & Compliance
- Team Supervision & Training
- Management Support & Coordination
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'senioraccountant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0007-questionnaire', p."id", 'questionnaire', '# Senior Accountant: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. Explain the difference between financial accounting and management accounting.**\
Model Answer: Financial accounting records historical transactions to prepare statutory statements (P&L, Balance Sheet) for external stakeholders. Management accounting uses internal MIS, budgets, and variance analysis to help management make business decisions.

**Q2. What are the key responsibilities of a Senior Accountant?**\
Model Answer: Finalizing accounts, GST/TDS compliance, BRS, AP/AR supervision, preparing P&L/Balance Sheet and MIS reports, handling audits, and mentoring junior accountants.

**Q3. Explain the accrual concept with an example.**\
Model Answer: Recording revenues and expenses when earned/incurred, not when cash is received/paid. Example: March electricity bill paid in April is still booked as an expense in March.

**Q4. What is depreciation? Explain methods used under the Companies Act.**\
Model Answer: Systematic reduction in a fixed asset''s value due to wear/tear or obsolescence. Methods under the Companies Act: Straight Line Method (SLM) and Written Down Value (WDV).

**Q5. How do you handle provisions and contingencies?**\
Model Answer: Provisions are recognized for probable, measurable present obligations (e.g., provision for doubtful debts). Contingent liabilities are disclosed in notes to accounts if possible but not probable.

**Q6. What is deferred tax asset and liability?**\
Model Answer: Arises from timing differences between book profit and taxable profit. If book profit > taxable profit (paying less tax now, more later) → DTL. If taxable profit > book profit → DTA.

**Q7. Explain GSTR-1, GSTR-3B, and GSTR-2B.**\
Model Answer: GSTR-1 details outward supplies (sales). GSTR-3B is a monthly summary return for tax payment and ITC claim. GSTR-2B is an auto-drafted static ITC statement based on suppliers'' GSTR-1 filings.

**Q8. What is Input Tax Credit (ITC)? When can it be blocked?**\
Model Answer: GST paid on business purchases/expenses offset against output GST liability. Blocked u/s 17(5) includes motor vehicles (with exceptions), food/beverages, personal consumption, and club memberships.

**Q9. How do you reconcile GSTR-2B with purchase books?**\
Model Answer: Match invoice numbers, dates, GSTINs, taxable values, and tax amounts between books and GSTR-2B; hold/defer unmatched ITC and follow up with non-filing vendors.

**Q10. Difference between CGST, SGST, and IGST.**\
Model Answer: CGST + SGST apply to intra-state (same state) supplies. IGST applies to inter-state supplies and imports/exports.

**Q11. How do you handle GST notices and departmental queries?**\
Model Answer: Verify the notice, reconcile books with returns/ledgers, gather supporting invoices/proof, consult tax advisors if complex, and file a timely, documented reply on the portal.

**Q12. What is reverse charge mechanism (RCM)?**\
Model Answer: Under RCM, the recipient of goods/services (rather than the supplier) is liable to pay GST directly to the government (e.g., GTA, legal services).

**Q13. What are the major TDS sections applicable to companies?**\
Model Answer: 194C (Contractors), 194J (Professional/Technical fees), 194I (Rent), 194H (Commission/Brokerage), 194Q (Purchase of goods), and 192 (Salaries).

**Q14. Explain TDS return filing process and due dates.**\
Model Answer: Deposit TDS by the 7th of the following month (30th April for March). File quarterly returns by 31st July, 31st Oct, 31st Jan, and 31st May.

**Q15. What is Form 26Q, 24Q, and 16/16A?**\
Model Answer: 24Q: Quarterly TDS on salary. 26Q: Quarterly TDS on non-salary payments. Form 16: Annual salary TDS certificate. Form 16A: Quarterly non-salary TDS certificate.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'senioraccountant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Junior Accountant
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0008-sop', p."id", 'sop', '# Junior Accountant: Standard Operating Procedure

*Standard Operating Procedure | Bookkeeping, Voucher Entry & Compliance Support*

### Daily Tasks & Operational Checklist

- Enter daily transactions in Tally/ERP (payment, receipt, journal, contra vouchers).
- Update customer, vendor, and expense ledgers; record purchase bills and sales invoices.
- Verify invoices for GST details, amounts, and approvals; file invoices/vouchers properly.
- Update daily cash book, record bank transactions/charges, and assist with BRS.
- Track vendor payments/customer receipts, prepare ageing reports, assist with GST/TDS data and MIS reports.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'junioraccountant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0008-jd', p."id", 'jd', '# Junior Accountant: Job Description

| Field | Details |
|---|---|
| Designation | Junior Accountant |
| Salary Package | ₹18,000 – ₹22,000 In-Hand per month |
| Experience Required | 1 – 2 Years |
| Minimum Qualification | Graduate (Knowledge of Accounting & GAAP) |

### Job Description & Role Overview

Support daily bookkeeping, voucher entries in Tally/ERP, accounts payable/receivable tracking, bank/cash handling, GST/TDS data entry, documentation, and audit preparation under the supervision of the Senior Accountant.

### Key Responsibilities

- Accounting & Bookkeeping
- Accounts Payable & Receivable
- Bank & Cash Handling
- Taxation Support (GST & TDS)
- Documentation & Compliance
- Reporting, Audit & Team Support
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'junioraccountant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0008-questionnaire', p."id", 'questionnaire', '# Junior Accountant: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. What is accounting?**\
Model Answer: The systematic process of recording, classifying, summarizing, and interpreting financial transactions to determine profit/loss and financial position.

**Q2. What are the basic accounting principles?**\
Model Answer: Matching, Accrual, Consistency, Prudence/Conservatism, Going Concern, and Business Entity concepts.

**Q3. Explain debit and credit with examples.**\
Model Answer: Debit records increases in assets/expenses (e.g., Debit Cash when received); Credit records increases in liabilities/income/capital (e.g., Credit Sales when selling goods).

**Q4. What is a journal entry?**\
Model Answer: The primary chronological record of a financial transaction showing equal debit and credit accounts.

**Q5. What is a ledger?**\
Model Answer: A book/account that groups all journal transactions belonging to a specific account (e.g., Cash Ledger, Vendor Ledger) to show its closing balance.

**Q6. What is trial balance and why is it prepared?**\
Model Answer: A summary list of all ledger debit and credit balances to verify arithmetical accuracy before preparing financial statements.

**Q7. Difference between capital and revenue expenditure?**\
Model Answer: Capital expenditure gives long-term benefit (e.g., buying machinery). Revenue expenditure supports day-to-day operations (e.g., rent, electricity).

**Q8. What is depreciation?**\
Model Answer: The gradual decrease in the value of a fixed asset due to usage, wear and tear, or passage of time.

**Q9. What vouchers are commonly used in Tally?**\
Model Answer: Payment, Receipt, Contra, Journal, Sales, Purchase, Debit Note, and Credit Note.

**Q10. How do you record a cash purchase?**\
Model Answer: Payment Voucher (or Purchase Voucher in cash): Debit Purchase A/c, Credit Cash A/c.

**Q11. What is bank reconciliation statement (BRS)?**\
Model Answer: A statement reconciling the bank balance per the company''s cash book with the balance per the bank statement.

**Q12. What documents are required for a payment entry?**\
Model Answer: Approved invoice/bill, PO/GRN (if applicable), supporting expense proof, and payment approval from authorized personnel.

**Q13. How do you handle petty cash?**\
Model Answer: Maintain a petty cash book using an imprest system, collect signed vouchers/receipts for every small expense, and reconcile cash physically every day.

**Q14. What is GST?**\
Model Answer: Goods and Services Tax—a unified indirect tax levied on the supply of goods and services in India.

**Q15. Difference between CGST, SGST, and IGST?**\
Model Answer: CGST & SGST apply to within-state sales; IGST applies to inter-state sales.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'junioraccountant'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Operations Manager
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0009-sop', p."id", 'sop', '# Operations Manager (Accounts Background Mandatory): Standard Operating Procedure

*Standard Operating Procedure | Cross-Functional Operations & Accounts Oversight*

### Daily Tasks & Operational Checklist

- Review attendance and assign backup responsibilities if required.
- Verify completion of daily checklists of all departments.
- Supervise Tally entries, billing, and basic reconciliations.
- Monitor e-commerce orders, customer queries, dispatch status, and stock movement/ERP updates.
- Step in to execute accounts/dispatch/coordination tasks if staff is absent; resolve discrepancies and submit EOD report.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'operationsmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0009-jd', p."id", 'jd', '# Operations Manager (Accounts Background Mandatory): Job Description

| Field | Details |
|---|---|
| Designation | Operations Manager (Accounts Background Mandatory) |
| Salary Package | ₹20,000 – ₹30,000 In-Hand + Performance-Based Incentives |
| Experience Required | 3 – 5 Years in Operations and Accounts Handling |
| Minimum Qualification | Graduate (Tally & ERP expertise mandatory) |
| Mandatory Fields | Location within 10 KM \| Resume \| Married (Male) \| Age: 30–40 years \| Accounts & Tally Exp. |

### Job Description & Role Overview

Oversee daily business operations across Accounts, E-Commerce, Customer Support, Dispatch, and Stock Management. Monitor checklists, ensure uninterrupted workflow, enforce Tally/ERP discipline, and step in as a backup whenever any team member is absent.

### Key Responsibilities

- Oversee daily operations of Senior/Junior Accountant, E-commerce Executive, Customer Care, Dispatch Manager, and Stock Manager.
- Ensure daily checklists and assigned tasks across all departments are completed on time.
- Act as a backup resource and personally execute tasks if any team member is absent.
- Supervise accounts activities (billing, entries, and reconciliations) and enforce correct Tally/ERP usage.
- Monitor work quality, timelines, and accuracy, resolve bottlenecks, and submit consolidated end-of-day reports to management.
- Implement process improvements and enforce adherence to company SOPs.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'operationsmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0009-questionnaire', p."id", 'questionnaire', '# Operations Manager (Accounts Background Mandatory): Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. Explain your experience in accounts and operations together.**\
Model Answer: Candidate to highlight hands-on experience managing daily billing, Tally entries, stock/dispatch coordination, and supervising multi-department teams.

**Q2. What modules of Tally have you worked on?**\
Model Answer: Sales/Purchase invoicing, Payment/Receipt/Journal/Contra vouchers, Inventory/Godown management, GST returns/reconciliation, and BRS.

**Q3. How do you ensure accuracy between accounts, stock, and dispatch?**\
Model Answer: Enforce a mandatory flow: Sales Order → Picking/Packing Verification → Invoice in Tally/ERP → Dispatch Register & LR update → Daily EOD cross-check.

**Q4. How will you manage operations if the accountant is absent?**\
Model Answer: Because of my mandatory accounts background, I step in directly to handle urgent billing, payment entries, vouchers, and critical reconciliations so dispatch and cash flow never halt.

**Q5. What daily reports should an Operations Manager review?**\
Model Answer: Attendance, EOD checklists, pending Sales Orders, dispatch status, low-stock alerts, daily cash/bank position, billing summary, and open customer complaints.

**Q6. How do you ensure work continuity when a team member is absent?**\
Model Answer: Maintain cross-trained backups, clear SOPs/checklists, shared digital trackers, and step in personally for critical bottlenecks.

**Q7. Explain how you would handle a billing error discovered after dispatch.**\
Model Answer: Immediately inform management and the client, issue the appropriate Credit/Debit Note or corrected invoice per GST rules, update Tally/ERP, and record the root cause to prevent recurrence.

**Q8. How do you prioritize tasks across departments?**\
Model Answer: Prioritize tasks that directly impact customer delivery, billing accuracy, statutory deadlines, and revenue before routine administrative tasks.

**Q9. What ERP systems have you worked on and for what functions?**\
Model Answer: Candidate to specify ERP tools used for billing, inventory, dispatch, or order tracking.

**Q10. How do you ensure discipline in data entry and system usage?**\
Model Answer: Enforce daily cutoff timings, conduct random spot checks, restrict unauthorized edits, and tie daily checklist sign-off to management review.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'operationsmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- MIS Executive
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0010-sop', p."id", 'sop', '# MIS Executive: Standard Operating Procedure

*Standard Operating Procedure | Management Information Systems, Data & Reporting*

### Daily Tasks & Operational Checklist

- Collect daily data from sales, accounts, operations, warehouse, and HR; follow up on pending data.
- Verify accuracy, update Excel/MIS/ERP systems and master data within defined timelines.
- Prepare daily MIS reports (sales, dispatch, inventory, attendance, collection) and update dashboards.
- Cross-check figures with source documents, flag anomalies, apply Excel formulas/Pivots/Lookups, maintain backups, and support audits.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'misexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0010-jd', p."id", 'jd', '# MIS Executive: Job Description

| Field | Details |
|---|---|
| Designation | MIS Executive |
| Salary Package | ₹20,000 – ₹35,000 In-Hand per month |
| Experience Required | 2 – 5 Years in MIS, reporting, or data management |
| Minimum Qualification | Graduate (Advanced MS Excel, Pivot Tables, Lookups mandatory) |
| Mandatory Fields | Location within 10 KM \| Resume \| Age: 25–40 years \| Advanced Excel Knowledge |

### Job Description & Role Overview

Manage, verify, analyze, and report business data across departments (sales, accounts, operations, warehouse, HR) to support management decision-making, ensuring accuracy, confidentiality, version control, and timely reporting.

### Key Responsibilities

- Collect, maintain, verify, and manage business data across digital and physical records.
- Prepare and present daily, weekly, and monthly MIS reports and dashboards.
- Maintain master data (customers, vendors, products, employees).
- Track trends, variances, and deviations; highlight exceptions promptly.
- Ensure version control, file naming, backups, strict confidentiality, and suggest reporting automation.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'misexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0010-questionnaire', p."id", 'questionnaire', '# MIS Executive: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. What is MIS and why is it important for an organization?**\
Model Answer: Management Information System transforms raw operational data into structured, actionable reports that help management monitor performance, spot issues early, and make informed decisions.

**Q2. Difference between raw data and information?**\
Model Answer: Raw data consists of unprocessed facts/numbers (e.g., individual invoices). Information is organized, analyzed data with context (e.g., monthly sales growth by region).

**Q3. What types of MIS reports have you prepared?**\
Model Answer: Daily sales/dispatch reports, inventory ageing, collection/outstanding reports, attendance trackers, expense variance reports, and weekly/monthly management dashboards.

**Q4. How do you validate data before reporting?**\
Model Answer: Check for blanks, duplicates, formatting errors, outliers, and cross-verify totals against source documents (ERP/Tally/registers).

**Q5. What is data reconciliation?**\
Model Answer: Comparing two datasets from different sources (e.g., ERP sales vs. Tally invoices) to identify and resolve discrepancies.

**Q6. Why do we use VLOOKUP and what is its constraint?**\
Model Answer: VLOOKUP searches the leftmost column and pulls a matching value from the right. Constraint: searches only left-to-right, breaks if columns move, and defaults to approximate match unless FALSE is specified.

**Q7. What is XLOOKUP and how is it better than VLOOKUP?**\
Model Answer: XLOOKUP searches both left-to-right and right-to-left, doesn’t break when columns move, defaults to exact match, and includes built-in error handling.

**Q8. How can INDEX and MATCH be used together?**\
Model Answer: MATCH finds the row/column position of a lookup value, and INDEX returns the value at that position—allowing flexible two-way lookups.

**Q9. Is it possible to create a Pivot Table from multiple sources?**\
Model Answer: Yes, using Excel’s Data Model (Power Pivot) with related tables or Power Query to combine multiple sheets/files.

**Q10. What is version control in reporting and why is it important?**\
Model Answer: Saving files with standardized naming and dates/versions (e.g., Sales_MIS_2026-12-25_v2) so teams always reference the latest accurate file without overwriting history.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'misexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Field Sales Executive
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0011-sop', p."id", 'sop', '# Field Sales Executive: Standard Operating Procedure

*Standard Operating Procedure | Outdoor Sales, Client Acquisition & Territory Expansion*

### Daily Tasks & Operational Checklist

- Plan daily territory route and schedule client meetings/cold visits.
- Present product catalogs/samples, gather client requirements, and negotiate orders.
- Share order details and client updates with internal coordination/accounts team.
- Track competitor pricing/products and submit daily visit & pipeline report to management.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'fieldsalesexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0011-jd', p."id", 'jd', '# Field Sales Executive: Job Description

| Field | Details |
|---|---|
| Designation | Field Sales Executive |
| Salary Package | ₹30,000 – ₹40,000 per month |
| Experience Required | 2 – 5 Years |
| Minimum Qualification | 12th Pass |
| Travel Requirement | Willing to travel outside Delhi as per company requirements |

### Job Description & Role Overview

Expand the client base, meet revenue targets, conduct field visits inside and outside Delhi, build strong client relationships, promote product/service offerings, and ensure exceptional customer satisfaction.

### Key Responsibilities

- Research and identify new client opportunities in the target market.
- Build strong, professional relationships with clients through regular in-person visits and communication.
- Promote product and service offerings that align with customer needs.
- Collaborate with internal teams (sales coordinator, accounts, dispatch) for seamless order delivery.
- Monitor industry trends and competitor activity to adapt sales strategies.
- Provide regular field feedback, visit reports, and market insights to management; travel outside Delhi as required.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'fieldsalesexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0011-questionnaire', p."id", 'questionnaire', '# Field Sales Executive: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. Are you comfortable traveling outside Delhi regularly as per business requirements?**\
Model Answer: Yes, I am fully comfortable with outstation travel, overnight stays when needed, and managing client visits across assigned territories.

**Q2. How do you research and generate new leads in a new territory?**\
Model Answer: Map industrial/commercial hubs, ask existing happy clients for referrals, leverage trade directories/IndiaMART/digital leads, and conduct structured cold visits.

**Q3. How do you structure an effective in-person client sales pitch?**\
Model Answer: Build quick rapport, ask discovery questions about their current supplier/pain points, present tailored product benefits clearly, handle objections calmly, and close with a clear next step.

**Q4. How do you coordinate with internal teams after closing a field order?**\
Model Answer: Immediately send complete client KYC, exact SKU/quantity, pricing, delivery address, and transport mode to the Sales Coordinator/Accounts team to ensure error-free dispatch.

**Q5. How do you handle targets and track your daily field productivity?**\
Model Answer: Break monthly revenue targets into weekly/daily visit and quotation goals, log every meeting and follow-up date, and prioritize high-potential prospects.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'fieldsalesexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- AI Automation Specialist
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0012-sop', p."id", 'sop', '# AI Automation Specialist: Standard Operating Procedure

*Standard Operating Procedure | Process Automation, AI Workflows & Digital Transformation*

### Daily Tasks & Operational Checklist

- Check automation dashboards/logs for any failed workflows, webhook errors, or API limit alerts.
- Monitor AI chatbot responses on WhatsApp/web and refine prompts to improve accuracy.
- Verify automated lead syncing from IndiaMART/Meta Ads/website into CRM and Google Sheets.
- Build, test, or optimize one active automation request from Sales, HR, Accounts, or Operations.
- Update automation documentation, API key rotation logs, and submit a brief EOD efficiency summary.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Manual hours saved | Measurable weekly reduction in manual data entry/follow-up hours |
| Workflow uptime | Maintain ≥ 99% reliability across active automations |
| Lead response automation | Instant (< 2 min) automated acknowledgment for inbound digital leads |
| Documentation & handover | 100% of live workflows documented with SOPs and backup access |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'aiautomationspecialist'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0012-jd', p."id", 'jd', '# AI Automation Specialist: Job Description

| Field | Details |
|---|---|
| Designation | AI Automation Specialist |
| Reporting To | Management / Operations Head |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 |
| Salary Package | ₹35,000 – ₹50,000 In-Hand per month |
| Experience Required | 2 – 5 Years in AI tools, workflow automation, or API integrations |
| Minimum Qualification | Graduate (B.Tech / BCA / B.Sc IT or equivalent practical portfolio) |
| Key Competencies | n8n / Zapier / Make, ChatGPT/Gemini APIs, WhatsApp Business API, Google Sheets/AppSheet, Python basics |

### Job Description & Role Overview

Design, build, and maintain AI-powered workflows and business process automations across Sales, Marketing, HR, Accounts, and Operations at Brindavan Udyog India—eliminating repetitive manual work, speeding up lead response times, automating MIS reporting, and improving operational accuracy.

### Key Responsibilities

- **Workflow & Process Automation:** Audit repetitive manual tasks across departments (lead entry, follow-up reminders, invoice/PO alerts, daily MIS consolidation) and automate them using Make, Zapier, n8n, or Google Apps Script.
- **AI Integration & Chatbots:** Build and manage AI assistants/chatbots on WhatsApp Business, website, and internal tools for instant lead qualification, FAQ handling, and order status updates.
- **CRM & ERP Syncing:** Connect IndiaMART, TradeIndia, Meta Ads, Google Forms, CRM, Tally/ERP, and Google Sheets via webhooks and REST APIs for seamless real-time data flow.
- **Prompt Engineering & Internal Enablement:** Create reusable AI prompt templates and train department staff on using AI tools safely for drafting emails, catalogs, SEO listings, and data analysis.
- **Data Security & Monitoring:** Monitor automation uptime, troubleshoot failed workflows/API errors, maintain documentation, and enforce strict company data privacy and credential security.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'aiautomationspecialist'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0012-questionnaire', p."id", 'questionnaire', '# AI Automation Specialist: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. What business processes can be automated immediately in a trading/sales company like ours?**\
Model Answer: Lead capture from IndiaMART/Meta Ads into CRM, instant WhatsApp welcome & catalog delivery, automated estimate follow-up reminders, daily MIS report compilation, low-stock alerts, and payment reminder notifications.

**Q2. Which automation tools have you worked with practically?**\
Model Answer: Candidate should demonstrate hands-on experience with tools like n8n, Make (Integromat), Zapier, Google Apps Script, Power Automate, or Python scripts.

**Q3. How do you connect two software tools that don’t have a native integration?**\
Model Answer: By using webhooks, REST APIs (HTTP GET/POST requests with JSON payloads), and authentication methods like API keys or OAuth 2.0.

**Q4. How do you ensure an AI chatbot gives accurate answers and doesn''t hallucinate pricing?**\
Model Answer: Use Retrieval-Augmented Generation (RAG) or strict system prompts grounded in verified product/price sheets, set low temperature, add fallback rules to route complex/pricing queries to a human executive, and log conversations for review.

**Q5. What do you do when a live automation workflow breaks unexpectedly?**\
Model Answer: Receive instant error alerts (via email/Slack/WhatsApp), inspect the execution log to identify whether it''s an API outage, expired token, or bad data format, fix or pause safely, back-fill missed records, and add error-handling retries.

**Q6. How do you protect sensitive company and customer data when using AI tools?**\
Model Answer: Never paste raw financial/banking credentials or sensitive PII into public consumer AI models; use enterprise/API tiers with no-training guarantees, mask sensitive fields, and enforce role-based access control.

**Q7. Explain how you would automate our daily Sales MIS report.**\
Model Answer: Pull data automatically from CRM/Google Sheets/ERP on a scheduled trigger every evening, clean and aggregate totals (leads, calls, estimates, SOs, revenue), format a summary message/PDF, and email or WhatsApp it automatically to management.

**Q8. How do you calculate the ROI of an automation project?**\
Model Answer: Compare (hours saved per week × employee hourly cost + error reduction value) against (software subscription + API usage + setup/maintenance time).
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'aiautomationspecialist'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Sales Head
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0013-sop', p."id", 'sop', '# Sales Head: Standard Operating Procedure

*Standard Operating Procedure | National Sales Strategy, Revenue Leadership & P&L*

### Daily Tasks & Operational Checklist

- Review yesterday’s revenue, collections, pipeline movement, and hot deals dashboard.
- Conduct morning huddle with Sales Team Leaders on daily targets, bottlenecks, and priority accounts.
- Join critical client negotiation calls or key account meetings.
- Review pending estimates, lost-deal reasons, and approval requests for special pricing/discounts.
- Monitor outstation field visit productivity and submit executive summary to Management.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Monthly / Quarterly Revenue Target | ≥ 100% achievement of approved top-line revenue target |
| Gross Margin Preservation | Maintain target gross margins while controlling ad-hoc discounting |
| Team Productivity & Retention | Ensure every sales rep achieves ≥ 85% activity & conversion benchmarks |
| Receivables / DSO | Coordinate with Accounts/CCR to keep overdue receivables under target limit |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'saleshead'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0013-jd', p."id", 'jd', '# Sales Head: Job Description

| Field | Details |
|---|---|
| Designation | Sales Head |
| Reporting To | Managing Director / Founders |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 (with Pan-India travel) |
| Salary Package | ₹50,000 – ₹60,000 In-Hand + Performance Incentives |
| Experience Required | 4 – 6 Years (Min. 3+ Years leading B2B/B2C sales teams) |
| Minimum Qualification | Graduate (MBA in Sales/Marketing preferred) |
| Key Competencies | Revenue forecasting, P&L ownership, team leadership, key account management, CRM governance |

### Job Description & Role Overview

Lead and scale Brindavan Udyog India’s entire sales organization—spanning Field Sales, Inside Sales/Lead Conversion, and Sales Team Leaders—to consistently achieve monthly/annual revenue targets, expand regional markets, improve profit margins, and build a high-performance sales culture.

### Key Responsibilities

- **Sales Strategy & Revenue Ownership:** Define quarterly/annual sales targets, pricing policies, territory expansion plans, and channel strategies to maximize revenue and gross margins.
- **Team Leadership & Coaching:** Direct, mentor, and evaluate Sales Team Leaders, Field Sales Executives, and Sales Coordinators; conduct weekly pipeline reviews and close skill gaps.
- **Key Account & Enterprise Deals:** Personally handle high-value institutional/key accounts, strategic distributor partnerships, and major contract negotiations.
- **Sales Process & CRM Governance:** Enforce disciplined lead management, follow-up SLAs, accurate revenue forecasting, and clean CRM hygiene across the team.
- **Cross-Functional Alignment:** Partner with Digital Marketing Head for lead quality, Operations/Purchase for stock readiness, and Accounts for timely payment collection/credit control.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'saleshead'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0013-questionnaire', p."id", 'questionnaire', '# Sales Head: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. How do you build a predictable sales revenue forecast?**\
Model Answer: By analyzing historical conversion rates, average deal size, sales cycle length, and weighted pipeline stages (qualified, estimate sent, negotiation) combined with seasonal demand trends.

**Q2. How do you structure and motivate a mixed team of Field Sales and Inside Sales?**\
Model Answer: Set clear, role-specific KPIs (visits/deals for Field; response time/estimates/closures for Inside), pair transparent monthly incentive slabs with weekly recognition, and coach underperformers individually.

**Q3. What do you do if the team is missing revenue targets by 25% mid-quarter?**\
Model Answer: Diagnose the exact funnel leak (insufficient leads, low contact rate, poor pitch, pricing objection, or slow closure), immediately run a focused campaign on warm/pending estimates, adjust territory focus, and personally join key deals.

**Q4. How do you balance aggressive sales growth with healthy profit margins?**\
Model Answer: Link sales incentives to realized gross margin/collection rather than just billed revenue, enforce tiered discount approvals, and train the team on value-based selling.

**Q5. How do you collaborate with Marketing when your team complains about ''poor lead quality''?**\
Model Answer: Move past opinions to data: audit 20–30 recent leads together, refine ideal customer criteria (ICP), define MQL/SQL handoff rules, and track conversion rate by campaign source.

**Q6. Describe your approach to handling a key account that threatens to move to a competitor.**\
Model Answer: Meet the client personally, listen without defensiveness, quantify the root issue (price/delivery/quality), present a concrete recovery plan with timelines, and reinforce our long-term reliability.

**Q7. What metrics do you review every single week as Sales Head?**\
Model Answer: Pipeline value by stage, lead-to-estimate and estimate-to-SO conversion rates, average order value, revenue per rep, discount %, lost-deal reasons, and pending payment ageing.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'saleshead'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Digital Marketing Head
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0014-sop', p."id", 'sop', '# Digital Marketing Head: Standard Operating Procedure

*Standard Operating Procedure | Performance Marketing, Brand Strategy & Online Revenue*

### Daily Tasks & Operational Checklist

- Review ad spend, ROAS, CPL, CTR, and lead quality scores across all active campaigns.
- Monitor website traffic, landing page conversion rates, and SEO ranking movements.
- Review daily tasks and creative/content pipeline with Digital Marketing & E-Commerce Executives.
- Coordinate with Sales Head/Team Leader to verify lead quality from yesterday''s campaigns.
- Approve new ad creatives, copy variations, A/B tests, and optimize underperforming budgets.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Return on Ad Spend (ROAS) | Achieve or exceed target ROAS across paid campaigns |
| Cost Per Qualified Lead (CPQL) | Continuous reduction in CPQL while maintaining Sales acceptance rate |
| Organic Traffic & Rankings | Month-on-month growth in non-paid organic leads and keyword rankings |
| Budget Discipline | 100% adherence to approved monthly ad budgets and clean reporting |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'digitalmarketinghead'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0014-jd', p."id", 'jd', '# Digital Marketing Head: Job Description

| Field | Details |
|---|---|
| Designation | Digital Marketing Head |
| Reporting To | Managing Director / Founders |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 |
| Salary Package | ₹50,000 – ₹85,000 In-Hand per month |
| Experience Required | 6 – 10 Years in Digital & Performance Marketing |
| Minimum Qualification | Graduate (MBA / Digital Marketing certifications preferred) |
| Key Competencies | Meta/Google Ads, SEO, E-Commerce/Marketplace growth, GA4, CRO, Budget & ROAS ownership |

### Job Description & Role Overview

Own Brindavan Udyog India’s complete digital growth engine—strategizing and managing Performance Marketing (Google & Meta Ads), SEO, Social Media, Marketplace visibility, Content, and Website Conversion Optimization—to generate high-quality B2B/B2C leads and maximize Return on Ad Spend (ROAS).

### Key Responsibilities

- **Digital Strategy & Budget Ownership:** Plan annual/monthly digital budgets across Google Ads, Meta Ads, YouTube, SEO, and marketplaces; allocate spend strictly toward high-ROI channels.
- **Lead Generation & Funnel Optimization:** Architect landing pages, lead forms, WhatsApp click-to-chat funnels, and remarketing campaigns to continuously lower Cost Per Lead (CPL) and raise lead quality.
- **Team & Agency Leadership:** Manage, mentor, and audit Digital Marketing Executives, E-Commerce Executives, graphic designers, and any external agencies/freelancers.
- **Brand Presence & Content:** Oversee brand messaging, social media calendars, video reels, catalogs, and online reputation management (Google Reviews, ratings).
- **Analytics & Attribution:** Track full-funnel attribution (Ad Spend → Click → Lead → Qualified Prospect → Revenue) and present weekly executive performance dashboards to Management.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'digitalmarketinghead'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0014-questionnaire', p."id", 'questionnaire', '# Digital Marketing Head: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. How do you decide how to allocate a monthly digital marketing budget across channels?**\
Model Answer: Split based on funnel stage and proven unit economics—e.g., high-intent Google Search & Marketplace ads for immediate capture, Meta Ads for scalable demand/remarketing, and SEO/content for compounding long-term organic traffic—shifting budget toward lowest CPQL/highest ROAS channels.

**Q2. What is the difference between vanity metrics and business metrics?**\
Model Answer: Vanity metrics (likes, impressions, raw clicks) look good but don''t guarantee revenue. Business metrics (Cost Per Qualified Lead, CAC, conversion rate, ROAS, and net revenue generated) directly drive profitability.

**Q3. A Meta Ads campaign is generating cheap leads, but Sales says they are junk. What do you do?**\
Model Answer: Audit lead form friction (add qualifying questions like city/quantity/budget), tighten audience targeting, shift optimization from ''Leads'' to ''Conversion Leads'' via CRM feedback loop, and exclude irrelevant placements.

**Q4. How do you improve a website landing page''s conversion rate (CRO)?**\
Model Answer: Ensure fast mobile load speed, clear above-the-fold value proposition, trust signals (reviews, GST/client logos, real photos), simple single-focus CTA (Call/WhatsApp/Form), and run structured A/B tests.

**Q5. Explain how you measure full-funnel ROI from ad click to actual closed sale.**\
Model Answer: Use UTM parameters, GA4 events, CRM source tagging, and offline conversion tracking so every closed Sales Order maps back to the exact campaign, keyword, and creative that generated it.

**Q6. How do you stay updated with algorithm changes on Google, Meta, and marketplaces?**\
Model Answer: Follow official platform blogs, run controlled small-budget tests on new formats (e.g., Performance Max, Advantage+), review competitor ad libraries, and learn continuously from live account data.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'digitalmarketinghead'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Digital Marketing Executive
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0015-sop', p."id", 'sop', '# Digital Marketing Executive: Standard Operating Procedure

*Standard Operating Procedure | Paid Ads, Social Media, SEO & Content Execution*

### Daily Tasks & Operational Checklist

- Check active Meta & Google Ads accounts for spend pacing, disapprovals, CPC, and CTR.
- Verify all overnight social media DMs, comments, and lead forms are passed to Sales.
- Publish scheduled social media content and Google Business Profile updates.
- Work on assigned SEO updates, blog/product copy, keyword tracking, or email/WhatsApp campaigns.
- Update the daily digital marketing tracker (spend, leads, CPL, reach) before EOD.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Lead Delivery SLA | 100% of ad/DM leads routed to Sales within 15 minutes during working hours |
| Posting Consistency | 100% adherence to the approved monthly social media & GBP calendar |
| Campaign Hygiene | Zero wasted spend from disapproved ads, broken links, or missing tracking |
| CPL & CTR Improvement | Steady month-on-month optimization of click-through rate and cost per lead |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'digitalmarketingexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0015-jd', p."id", 'jd', '# Digital Marketing Executive: Job Description

| Field | Details |
|---|---|
| Designation | Digital Marketing Executive |
| Reporting To | Digital Marketing Head |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 |
| Salary Package | ₹20,000 – ₹35,000 In-Hand per month |
| Experience Required | 2 – 4 Years in hands-on digital marketing |
| Minimum Qualification | Graduate |
| Key Competencies | Meta Ads Manager, Google Ads, SEO basics, Canva/basic creative tools, Social Media, Google Analytics |

### Job Description & Role Overview

Execute day-to-day digital marketing campaigns across social media, Google Ads, Meta Ads, SEO, WhatsApp/email broadcasts, and Google Business Profile to drive consistent brand visibility, website traffic, and qualified inquiries for Brindavan Udyog India.

### Key Responsibilities

- **Paid Campaign Execution:** Set up, monitor, and optimize daily Google Search/Display and Meta (Facebook/Instagram) ad campaigns under the Digital Marketing Head''s direction.
- **Social Media Management:** Plan, schedule, and publish engaging posts, reels, carousels, and stories; respond promptly to comments and DMs to capture leads.
- **On-Page & Local SEO:** Perform keyword research, optimize website meta tags, blogs, product pages, and update Google Business Profile (posts, photos, review replies).
- **Content & Creative Coordination:** Write persuasive ad copies/captions and design quick creatives in Canva (or brief graphic designers).
- **Reporting & Lead Handover:** Export daily leads to the CRM/Sales team promptly and prepare daily/weekly campaign performance sheets.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'digitalmarketingexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0015-questionnaire', p."id", 'questionnaire', '# Digital Marketing Executive: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. What is the difference between SEO and SEM?**\
Model Answer: SEO (Search Engine Optimization) focuses on ranking organically in search results over time for free traffic. SEM (Search Engine Marketing) involves paid ads (like Google Ads) for immediate top visibility.

**Q2. Explain CTR, CPC, CPL, and ROAS in simple terms.**\
Model Answer: CTR (Click-Through Rate): % of viewers who click an ad. CPC: Cost Per Click. CPL: Cost Per Lead. ROAS (Return on Ad Spend): Revenue generated divided by ad spend.

**Q3. What are the key elements of an effective Facebook/Instagram lead ad?**\
Model Answer: Eye-catching visual/hook in the first 3 seconds, clear benefit-driven copy, social proof, simple qualifying lead form, strong CTA, and targeted audience.

**Q4. What is On-Page SEO? Name 4 important factors.**\
Model Answer: Optimizing elements on a webpage to rank higher: 1) Title tag & Meta description with target keywords, 2) H1/H2 headings, 3) High-quality relevant content, 4) Image alt tags, internal linking, and mobile speed.

**Q5. How do you optimize a Google Search campaign with a high CPC and low conversions?**\
Model Answer: Audit Search Terms report and add negative keywords, switch broad match to phrase/exact match, improve ad relevance and Quality Score, and refine the landing page CTA.

**Q6. How do you handle negative comments on a company''s social media post or Google Review?**\
Model Answer: Stay calm and polite, never argue publicly, acknowledge the concern, offer to resolve it immediately offline via call/WhatsApp, and escalate genuine complaints to Customer Care.

**Q7. Which tools do you use daily in digital marketing?**\
Model Answer: Meta Ads Manager, Google Ads, Google Analytics (GA4), Google Search Console, Google Keyword Planner, Canva, and MS Excel / Google Sheets.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'digitalmarketingexecutive'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- HR Manager
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0016-sop', p."id", 'sop', '# HR Manager: Standard Operating Procedure

*Standard Operating Procedure | Talent Acquisition, Payroll, Compliance & Employee Relations*

### Daily Tasks & Operational Checklist

- Review daily staff attendance, late arrivals, and leave requests; alert Operations Manager of critical absences.
- Screen new candidate resumes, conduct telephonic/HR interviews, and coordinate hiring manager rounds.
- Follow up on onboarding paperwork for new joiners and pending documentation.
- Address employee queries, workplace coordination issues, or disciplinary follow-ups.
- Update hiring pipeline tracker, payroll inputs, and submit daily HR update to Management.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Time to Fill | Fill critical approved vacancies within 15–25 days |
| Payroll Accuracy | 100% error-free attendance & salary input handover before payroll cutoff |
| Compliance On-Time | 100% timely filing/record maintenance for statutory HR requirements |
| Retention & Onboarding | 100% of new hires completed KYC & SOP induction within Week 1 |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'hrmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0016-jd', p."id", 'jd', '# HR Manager: Job Description

| Field | Details |
|---|---|
| Designation | HR Manager |
| Reporting To | Managing Director / Founders |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 |
| Salary Package | ₹35,000 – ₹50,000 In-Hand per month |
| Experience Required | 4 – 7 Years in generalist HR, recruitment & payroll |
| Minimum Qualification | Graduate (MBA in HR preferred) |
| Key Competencies | End-to-end recruitment, Payroll/Attendance, PF/ESI compliance, SOP enforcement, Conflict resolution |

### Job Description & Role Overview

Manage end-to-end Human Resources functions at Brindavan Udyog India—including manpower planning, recruitment using this Designation SOP Manual, onboarding, attendance & payroll processing, statutory compliance (PF/ESI/Labour Laws), performance reviews, and maintaining a disciplined, positive workplace culture.

### Key Responsibilities

- **Recruitment & Talent Acquisition:** Manage end-to-end hiring (job posting, screening, scheduling, conducting HR interviews using mandatory SOP Q&As, salary negotiation, and offer letters).
- **Onboarding & Documentation:** Collect KYC, background checks, signed appointment letters, NDAs, and conduct structured inductions covering company policies and daily SOPs.
- **Attendance, Leave & Payroll:** Track biometric/daily attendance, late marks, leaves, and incentives; coordinate monthly salary sheets accurately with Accounts.
- **Statutory Compliance & Policies:** Ensure timely compliance with PF, ESI, Shops & Establishments Act, Minimum Wages, and update HR policy/SOP manuals as the company grows.
- **Performance Management & Employee Relations:** Run periodic appraisals, handle grievances/conflicts fairly, enforce workplace discipline, manage PIPs, and execute smooth exit/F&F settlements.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'hrmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0016-questionnaire', p."id", 'questionnaire', '# HR Manager: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. How do you ensure you hire the right candidate for a role?**\
Model Answer: Start with a clear role SOP, screen strictly against mandatory criteria (experience, location, skills), ask structured role-specific questions with model answers, verify past employment/references, and assess cultural fit and stability.

**Q2. What is your end-to-end recruitment process?**\
Model Answer: Manpower requisition → JD & job posting (Naukri/Indeed/LinkedIn/Referrals) → Resume screening → Telephonic pre-screen → In-person HR + Technical/HOD interview → Salary negotiation & offer letter → Onboarding & documentation.

**Q3. How do you handle an employee who is frequently late or absent without notice?**\
Model Answer: Check attendance logs factually, hold a private one-on-one conversation to understand any genuine issue, clearly reiterate company policy, issue documented verbal/written warnings if repeated, and escalate per policy.

**Q4. Explain how PF and ESI applicability works in India.**\
Model Answer: EPF applies to establishments with 20+ employees (mandatory for basic+DA up to ₹15,000, optional above). ESI applies to establishments with 10+ employees (in most states) for employees earning gross wages up to ₹21,000/month.

**Q5. How do you calculate Full & Final (F&F) settlement for a resigning employee?**\
Model Answer: Include unpaid salary for days worked, encashable earned leave (per policy), pending approved reimbursements/incentives, minus notice period shortfall recovery, salary advances, or unreturned company asset deductions.

**Q6. Two employees in different departments are having a conflict affecting work. How do you handle it?**\
Model Answer: Listen to both sides individually and neutrally, focus on work impact rather than personalities, facilitate a structured joint resolution, clarify roles/boundaries per SOP, and follow up after a week.

**Q7. How do you motivate employees and reduce attrition in an SME environment?**\
Model Answer: Ensure fair and on-time salaries, clear growth paths, transparent incentive rules, regular recognition, respectful communication, and listening to operational bottlenecks before people decide to leave.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'hrmanager'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

-- Sales Team Leader
INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0017-sop', p."id", 'sop', '# Sales Team Leader: Standard Operating Procedure

*Standard Operating Procedure | Team Supervision, Pipeline Coaching & Target Execution*

### Daily Tasks & Operational Checklist

- Run a 10–15 minute morning briefing: assign hot leads, review yesterday''s conversions, and set today''s targets.
- Monitor live call volume, response speed on fresh leads, and overdue follow-ups.
- Take over escalated client calls/negotiations and help executives close pending estimates.
- Audit 5–10 random CRM entries/WhatsApp follow-ups daily for quality and professionalism.
- Compile EOD team report (calls, estimates, SOs, revenue, lost reasons) and share with Sales Head.

### Key Performance Indicators (KPIs)

| KPI | Performance Expectations |
|---|---|
| Team Target Achievement | ≥ 95–100% achievement of monthly team revenue & SO target |
| Lead Response Time | 100% of assigned inbound leads contacted within 15–30 minutes |
| CRM & Follow-Up Compliance | Zero overdue hot/warm follow-ups left untouched beyond 24 hours |
| Conversion Rate | Steady improvement in team estimate-to-order conversion percentage |
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'salesteamleader'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0017-jd', p."id", 'jd', '# Sales Team Leader: Job Description

| Field | Details |
|---|---|
| Designation | Sales Team Leader |
| Reporting To | Sales Head / Operations Head |
| Job Location | Bhikaji Cama Place, New Delhi – 110066 |
| Salary Package | ₹35,000 – ₹40,000 In-Hand + Team Performance Incentives |
| Experience Required | 2 – 3 Years in B2B/B2C sales (Min. 1 Years handling a small team) |
| Minimum Qualification | Graduate |
| Key Competencies | Daily target tracking, live call coaching, CRM hygiene, objection handling, deal closing |

### Job Description & Role Overview

Lead a pod of Sales Coordinators / Lead Conversion Executives and/or Field Sales Executives on the floor—driving daily call/visit activity, reviewing estimates, jumping into difficult closing calls, ensuring CRM discipline, and delivering consistent weekly/monthly team targets.

### Key Responsibilities

- **Daily Floor Supervision & Targets:** Assign daily lead queues and call/estimate/follow-up targets to each executive; track hourly and daily progress.
- **Live Coaching & Escalations:** Listen to difficult calls, coach reps on product pitching and objection handling, and personally step in to close stalled or high-value deals.
- **Lead Distribution & Hygiene:** Allocate fresh inbound/digital leads fairly, ensure zero unattended leads, and audit CRM notes/follow-up reminders daily.
- **Estimate & SO Review:** Spot-check estimates before/after sending for pricing accuracy, delivery commitments, and timely follow-up.
- **Reporting & Coordination:** Submit consolidated daily team activity and conversion reports to the Sales Head; coordinate with Accounts and Dispatch to resolve order delays.
- **Quotations:** Quotation/Estimates handle by only Team Leader
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'salesteamleader'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');

INSERT INTO "HumanResourcesHiringDoc"
  ("id", "positionId", "kind", "content", "updatedBy", "createdAt", "updatedAt")
SELECT
  'hr-hiring-doc-0017-questionnaire', p."id", 'questionnaire', '# Sales Team Leader: Interview Questionnaire

### Mandatory Interview Questions & Model Answers

**Q1. How do you run an effective daily morning sales huddle?**\
Model Answer: Keep it crisp (10–15 minutes): celebrate yesterday''s wins, review exact pending numbers against target, highlight top 3 hot estimates/follow-ups for the day, share one quick objection-handling tip, and get the team on the phones quickly.

**Q2. One executive on your team makes lots of calls but closes very few deals. What do you do?**\
Model Answer: Audit their call recordings and WhatsApp pitches to diagnose the exact gap (weak discovery, rushing to price, poor follow-up, or talking too much). Do side-by-side roleplay, pair them on a few live calls, and track improvement weekly.

**Q3. How do you fairly distribute incoming leads among team members?**\
Model Answer: Use round-robin distribution for standard leads, rewarding top performers with faster/higher-value queues, while ensuring reps who fail to follow up within SLA get paused until overdue leads are cleared.

**Q4. A hot client wants a discount beyond the executive''s authority. How do you handle it?**\
Model Answer: Review the deal margin, competitor quote, and order volume first. Try trading value (bulk order, faster payment, repeat contract) before offering a discount—and seek Sales Head approval if it crosses policy limits.

**Q5. How do you keep team morale high during a slow sales week?**\
Model Answer: Focus the team on controllable daily inputs (quality calls, estimate follow-ups, re-engaging old warm clients), run a short daily mini-contest/recognition, stay energetic and positive on the floor, and never panic-blame the team.

**Q6. What makes the difference between a good Sales Executive and a good Sales Team Leader?**\
Model Answer: A Sales Executive focuses on closing their own deals; a Team Leader multiplies results by coaching others, maintaining system discipline, removing bottlenecks, and helping the whole team hit target consistently.
', 'hiring-kit-backfill', datetime('now'), datetime('now')
FROM "HumanResourcesHiringPosition" p
WHERE p."nameKey" = 'salesteamleader'
ON CONFLICT("positionId", "kind") DO UPDATE SET
  "content" = excluded."content",
  "updatedBy" = excluded."updatedBy",
  "updatedAt" = datetime('now');
