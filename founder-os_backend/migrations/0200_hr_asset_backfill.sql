-- 0200_hr_asset_backfill.sql — employee mobile and computer assets.
--
-- Backfill the assigned-asset register from the founder's employee mobile &
-- computer sheet (2 Dec 2026). One Mobile Phone row per handset (the phone
-- number(s) live in identifier) and one Laptop/Desktop row per computer.
-- The sheet does not state hand-over dates, so the backfill date is used and
-- the note says so; edit a row in HR -> Assets once the real date is known.
-- Harish Kumar and Amit Kumar Jha have no device details in the sheet.

INSERT OR IGNORE INTO "HumanResourcesAssetType"
  ("id", "name", "nameKey", "defaultSpecs", "order", "active")
VALUES
  ('hrasset-desktop', 'Desktop', 'desktop', 'CPU, RAM, storage and model configuration', 0, 1);

INSERT OR IGNORE INTO "HumanResourcesAsset"
  ("id", "memberId", "assetTypeId", "label", "identifier", "specs", "status", "assignedOn", "notes")
VALUES
  ('hra-heena-mobile', '93964b2f-eb4c-4845-9cf9-e4bc34fc033d', 'hrasset-mobile', 'POCO C3', '8448493404, 9667453694', '32 GB storage; other details unclear', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-heena-laptop', '93964b2f-eb4c-4845-9cf9-e4bc34fc033d', 'hrasset-laptop', 'Dell laptop', NULL, 'Model/specifications not clearly legible', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-anand-mobile', '3fcfa119-76c8-4140-bf4e-7f2d09125cae', 'hrasset-mobile', 'Redmi 9i', '7303543429', '64 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-anand-laptop', '3fcfa119-76c8-4140-bf4e-7f2d09125cae', 'hrasset-laptop', 'Dell laptop', NULL, 'Intel Core i3-2328M (approx. 2.50 GHz); 8 GB RAM; 466 GB storage (as visible)', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-raja-mobile', '8d46b602-44b3-430c-8170-e356a2536106', 'hrasset-mobile', 'realme C3', '8448493405, 9667453694', '3 GB RAM; 32 GB storage; G70 processor', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-raja-laptop', '8d46b602-44b3-430c-8170-e356a2536106', 'hrasset-laptop', 'Dell laptop', NULL, '8 GB RAM; Intel Core i3 (model unclear); 238 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-kamal-mobile', 'e2604f33-f787-423c-98d1-8135b820fa87', 'hrasset-mobile', 'Samsung Galaxy M11', '8448493409', '3 GB RAM; 32 GB storage; model SM-M115F/DS', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-kamal-laptop', 'e2604f33-f787-423c-98d1-8135b820fa87', 'hrasset-laptop', 'Laptop', NULL, 'Intel Core i5-6200U; 8 GB RAM; 238 GB storage; Intel HD Graphics', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-rani-mobile', 'b474e140-53e4-4e3d-92e3-95903a9c861a', 'hrasset-mobile', 'Lava LZX409', '8448493403, 9354220446', '2 GB RAM; 128 GB ROM (as visible)', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-rani-laptop', 'b474e140-53e4-4e3d-92e3-95903a9c861a', 'hrasset-laptop', 'Laptop', NULL, '8 GB RAM; AMD Radeon R5 graphics; 238 GB SSD (other details unclear)', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-lata-mobile', 'fc800052-08c1-4b22-9480-b403335a7968', 'hrasset-mobile', 'POCO C50', '8287377093, 8448493408', '64 GB storage; Android 12 (Go edition)', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-lata-laptop', 'fc800052-08c1-4b22-9480-b403335a7968', 'hrasset-laptop', 'Laptop', NULL, '8 GB RAM; AMD A8-7410 APU; AMD Radeon R5 graphics; 238 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-samarjeet-mobile', '517463f6-3b88-4efd-b212-b106bd8138f9', 'hrasset-mobile', 'realme 10 Pro 5G', '9810430643, 8448493407', '8 GB RAM; 128 GB storage; Snapdragon 695 5G', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-samarjeet-laptop', '517463f6-3b88-4efd-b212-b106bd8138f9', 'hrasset-laptop', 'Laptop', NULL, 'Intel Core i5-6200U; 8 GB RAM; 238 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-muskan-mobile', 'a0cea870-88dc-4592-bf0c-3c000f94af8c', 'hrasset-mobile', 'OPPO A3x 5G', '9810431386', '4 GB RAM (+ virtual RAM); 64 GB storage; MediaTek Dimensity 6300', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-muskan-laptop', 'a0cea870-88dc-4592-bf0c-3c000f94af8c', 'hrasset-laptop', 'HP Chromebook', NULL, 'ChromeOS (model/specifications not legible)', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-deepanshu-mobile', 'a79502a0-890c-4fb0-96d1-aecd829ce47d', 'hrasset-mobile', 'POCO C3', '8796383140, 8448493406', '32 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-deepanshu-laptop', 'a79502a0-890c-4fb0-96d1-aecd829ce47d', 'hrasset-laptop', 'Laptop', 'DESKTOP-OEKDCQK', 'Intel Core i5-6200U @ 2.30 GHz; 8 GB DDR3; Intel HD Graphics 520 (128 MB); 238 GB SSD (EVM25/256GB); Windows 10 Pro 22H2', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-neer-mobile', '1f9ec1bf-72f0-4d44-a3ec-f9b825e49334', 'hrasset-mobile', 'POCO M2p', '8860611837', '64 GB storage; Android 11', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-neer-desktop', '1f9ec1bf-72f0-4d44-a3ec-f9b825e49334', 'hrasset-desktop', 'Desktop', NULL, 'Intel Core i5-7500; 8 GB RAM; 238 GB storage; Intel HD Graphics', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-kishan-mobile', 'cf322264-3f8c-4824-ad30-5079475c4d4f', 'hrasset-mobile', 'POCO M2p', '8860611837', '64 GB storage; Android 11', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-kishan-desktop', 'cf322264-3f8c-4824-ad30-5079475c4d4f', 'hrasset-desktop', 'Desktop', NULL, 'H81 motherboard/system; Intel Core i3 (processor unclear); 8 GB RAM', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-rahul-mobile', '6ee2c59b-a136-401e-b2eb-288c92e46ad6', 'hrasset-mobile', 'Nokia 5.3', '7303818509', 'Other details unclear', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-rahul-laptop', '6ee2c59b-a136-401e-b2eb-288c92e46ad6', 'hrasset-laptop', 'Laptop', NULL, 'Intel Core i5-6200U; 8 GB RAM; 238 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-shaily-mobile', 'e3a3cb10-f5a3-4d72-820c-c708f91f5e0a', 'hrasset-mobile', 'Samsung Galaxy A05', '9211266984', 'Model SM-A055F/DS', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-shaily-laptop', 'e3a3cb10-f5a3-4d72-820c-c708f91f5e0a', 'hrasset-laptop', 'Laptop', 'DESKTOP-02A6JUE', 'Intel Core i5-6200U; 8 GB RAM; 238 GB SSD; Intel HD Graphics 520; Windows 10 Pro Education', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-prakash-desktop', 'c724254a-40aa-4f13-92f6-b74efebaca1d', 'hrasset-desktop', 'Desktop', 'DESKTOP-O97TSF3', 'AMD Ryzen 5 PRO 3500U; 8 GB RAM; AMD Radeon Vega 8 Graphics; 238 GB drive (121 GB used); Windows 11 Pro', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-rajat-mobile', 'd93c117f-a51c-493e-9866-82d903f74e42', 'hrasset-mobile', '', '9555849888, 9217214209, 9211504139', 'Model/specifications not legible', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-rajat-desktop', 'd93c117f-a51c-493e-9866-82d903f74e42', 'hrasset-desktop', 'Desktop BUI', NULL, 'Intel Core i5-6500; 8 GB RAM; Windows 11 Pro', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.'),
  ('hra-omkar-mobile', '5eb8fb8e-00b3-4a4b-a188-9e536ece6b29', 'hrasset-mobile', 'Samsung Galaxy M11', '8448493402', 'model SM-M115F/DS; 3 GB RAM; 32 GB storage', 'assigned', '2026-12-02', 'Backfilled from the mobile & computer asset sheet; original hand-over date not recorded.');
