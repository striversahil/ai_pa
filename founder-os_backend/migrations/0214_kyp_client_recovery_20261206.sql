-- 0214_kyp_client_recovery_20261206.sql — create KYP clients that have no live
-- Customer Master account after Zoho-id + name reconciliation, and attach their remarks.
--
-- Scope: the 16 KYP clients with remarks whose Zoho id is absent from the live book.
-- Zoho-id duplicates: 0. Created: 3. Existing under another id / name variant: 13.
-- Created: Akshat Roller Flour Mills (P) Ltd, Eatage Agro Private Limited,
-- Kuber Roller Flour Mill (CH).
-- Existing: Agarwal…UDAIPUR, Dhema ji…, Ganga…DL, HR…, KPS…, MV…, Manak Chand…,
-- Rani Sati…, SHIVTARA…, Sanghvi Food…(MP), Shri Raman Bihari…, Tirupati…Kanpur, Vidya overseas.
--
-- No duplicate Zoho id and no exact company name is inserted. Existing rows are never
-- overwritten; remarks append once and empty histories are filled from KYP. Re-runnable.

INSERT OR IGNORE INTO "core_customer" ("id","zohoCustomerId","companyName","notes","business_history")
SELECT '1584229000000525057','1584229000000525057','Akshat Roller Flour Mills (P) Ltd','Plant Details :
 1) 26 Roll Body Make Imas, GBS , Bhular Size 40"& 50" 
2) 15 Chakki 
3) 10 Plansifter Make Mukul 
4) Truck Loaded by Labour 
5) Mill Spout Cleaner Not use 
6) Stretching Device Not use 
7) Chemical Not use 

Plant Details : 1) 26 Roll Body Make Imas, GBS , Bhular Size 40"& 50" 
2) 15 Chakki 
3) 10 Plansifter Make Mukul 
4) Truck Loaded by Labour 
5) Mill Spout Cleaner Not use 
6) Stretching Device Not use 
7) Chemical Not use 
Others Details Not Provided because I am no Idea Technically','{"v":1,"years":{"2015":{"accepted":{"plansifter_accessories":{"valuePaise":5426400,"items":["SEFAR NYTAL MILLING FABRICS 10XXX 13+3.70","SEFAR NYTAL MILLING FABRICS 11XXX 118 MICRON","SEFAR NYTAL MILLING FABRICS 30GG","SEFAR NYTAL MILLING FABRICS 32GG"]}},"declined":{}},"2016":{"accepted":{"conveying_accessories":{"valuePaise":2626500,"items":["LIFT RUBBER \"88MM\"","LIFT RUBBER \"75MM\"","LIFT RUBBER \"113MM\"","Plastic Bucket White (Size-10 X 6 X 5)","Plastic Bucket 8''''X5''''X4''''"]},"jet_filter_accessories":{"valuePaise":5865000,"items":["FILTER BAG 10.6'''' Lenght 6''''Q","FILTER BAG 10.7'''' LENGHT 5'''' Q"]},"miscellaneous":{"valuePaise":2241960,"items":["STAPLE GUN","AIR LOCK RUBBER 6''''","HANGER BUSH 2.5''''","HANGER BUSH 3''''"]},"miscellaneous_mill_spares":{"valuePaise":1764600,"items":["SEWIING MACHINE BAG CLOSER MACHINE REVO SINGLE THREAD","WORM HANGER 2\" Gun Metal","AIRLOCK GLASS 150 MM"]},"pipe_and_duct_accessories":{"valuePaise":76500,"items":["Pipe R","PIPE RUBBER 4\""]},"plansifter_accessories":{"valuePaise":30404160,"items":["Plan Shifter Ring Small","Plan Shifter Ring Big","Plan Shifter Bag Small 9\" x 13\"Plain","Plan Shifter Bag Big 15\" x 17\" Plain","Cotton Pad 6 ply","9 XXX - 150 Width 110 cm Milling Fabric","WIRE ROPE CEILING ROPE 12MM","Staple Pin","SEFAR NYTAL MILLING FABRICS 10XXX 7 X 1.50","PLASTIC BALL Damru Type","RUBBER BALL 1.25\" Round","RUBBER BALL 1.50\"","Plan Shifter Bag Small 6\" x 13 \"","Plan Shifter Frame Plain","SEFAR NYTAL MILLING FABRICS 11XXX","GUM TAPE 1''''","GUM TAPE 1.5"]},"roller_mill_accessories":{"valuePaise":397800,"items":["ROLLER MILL BRUSH 1250MM, LENGTH ROLL BODY HAIR BRUSH NYLON","ROLLER MILL BRUSH 1250MM, LENGTH ROLL COCONUT BRUSH JUTE"]}},"declined":{}},"2017":{"accepted":{"conveying_accessories":{"valuePaise":4850460,"items":["Acrylic Lift Glass 113 MM X 300MM","Lift Glass 113mm","Acrylic Lift Glass 75 MMX 300MM","Acrylic Lift Glass 120 MM X 300 MM","Plastic Bucket 10\"X6\"X5\"","Acrylic Pipe Lift Glass 113MM X 300MM"]},"jet_filter_accessories":{"valuePaise":6767500,"items":["Filter Cage Jet","Filter Bag Air Z Filter Cotton Sleeve Dia 5\" X 108\" Length","Venturi"]},"miscellaneous":{"valuePaise":3913261,"items":["Air Lock Glass 200 MM X 200 MM","Flour Mill Machinery Parts Roller Body Key","Steel Flate EN-9 40MM X 10MM","Flour Mill Machinery Parts Spring As Per Sample","Flour Mill Machinery Parts Safety Lock Nutbolt As Per Sample"]},"pipe_and_duct_accessories":{"valuePaise":801850,"items":["Rubber Cap Food Grade","Flour Mill Machinery Parts Pipe Rubber Cap-100MM","Pipe Ring 120MM","Pipe Ring 150MM"]},"plansifter_accessories":{"valuePaise":45548080,"items":["Rubber Ball 32mm","Rubber Ball 35mm","Plan Shifter Plastic","Plan Shifter Bag (BIG) 9\" X 17\"","Plan Shifter Bag (SMALL) 6\" X 13\"","Plan Shifter BIG","Plan Shifter Ring Small","Sefar Nytal Milling Fabrics 10XXX","Flour Mill Machinery Parts Plan Shifter Plastic Ball","Namda Sheet Size 5MM","Sefar Nytal Milling Fabrics 9XXX","Sefar Nytal Milling Fabrics 10.5XXX","Sefar Nytal Milling Fabrics 11XXX","Sefar Nytal Milling Fabrics 12XXX","Flour Mill Machinery Parts Cotton Pad","Flour Mill Machinery Parts Planshifter Frame","S.S. Wire Mesh SS Jali 4''X50'' SQ/H 15MMX15MM Width Of Wire 1.5MM =1 Roll","Paper Gum Tape 1.5\"","Namda Tape 16 MM X 3 MM"]},"roller_mill_accessories":{"valuePaise":1817200,"items":["Brush Roller Mill Brush Nylon 1250 MM","Brush Roller Mill Brush Nylon 1000 MM","Brush Roller Mill Brush Coconut 1250 MM","Brush Roller Mill Brush Coconut 1000 MM"]}},"declined":{}},"2018":{"accepted":{"conveying_accessories":{"valuePaise":2232000,"items":["Flour Mill Machinery Parts Lift Rubber 88MM","Acrylic Pipe Lift Glass 75MM Dia","Flour Mill Machinery Parts Lift Glass 113MM Dia","Flour Mill Machinery Parts Lift Rubber 75MM","Acrylic Pipe Lift Glass 88MM Dia"]},"miscellaneous":{"valuePaise":735000,"items":["Flour Mill Machinery Parts Dholak Plastic Ball","Flour Mill Machinery Parts T-Inspection Door 120MM"]},"miscellaneous_mill_spares":{"valuePaise":136500,"items":["Flour Mill Machinery Parts Airlock Rubber 150MM"]},"pipe_and_duct_accessories":{"valuePaise":1927500,"items":["Acrylic Pipe Airlock Glass 150MM","Flour Mill Machinery Parts Rubber Cap 4\"","Pipe Ring 5\""]},"plansifter_accessories":{"valuePaise":1400000,"items":["Cotton Tape 1.5\""]}},"declined":{}},"2020":{"accepted":{},"declined":{"roller_mill_accessories":{"items":["Chilled Cast Iron Rolls - Polish : Size: 250mm X 1000mm Shaft - Fully Finished Shaft Make - Turkey Body Qty - 1 Pair","Chilled Cast Iron Rolls - Polish : Size: 250mm X 1250mm Shaft - Fully Finished Shaft Make - Turkey Body Qty - 1 Pair","Chilled Cast Iron Rolls - Break : Size: 250mm X 1000mm Shaft - Fully Finished Shaft Make - Turkey Body Qty - 1 Pair","Chilled Cast Iron Rolls - Break : Size: 250mm X 1250mm Shaft - Fully Finished Shaft Make - Turkey Body Qty - 2 Pair","Chilled Cast Iron Rolls - Break : Size: 250mm X 1250mm Shaft - Fully Finished Shaft Make - GBS Body Qty - 1 Pair","Chilled Cast Iron Rolls - Break : Size: 250mm X 1000mm Shaft - Fully Finished Shaft Make - GBS Body Qty - 3 Pair","Chilled Cast Iron Rolls - Polish : Size: 300mm X 1000mm Shaft - Fully Finished Shaft Make - GBS Body Qty - 1 Pair","Chilled Cast Iron Rolls - Polish : Size: 250mm X 1250mm Shaft - Fully Finished Shaft Make - GBS Body Qty - 1 Pair","Chilled Cast Iron Rolls - Size: 250mm X 1000mm Qty - 3 Pair"]}}},"2023":{"accepted":{},"declined":{"miscellaneous_mill_spares":{"items":["Airlock 6\" Complete Set"]}}},"2024":{"accepted":{"plansifter_accessories":{"valuePaise":8842400,"items":["Planshifter Bag Imported Dia 9\" X Length 15\" With Double Ring Stich on Center Namda","Planshifter Bag Imported Dia 19\" X Length 19\" With Double Ring Stich On Center Namda"]}},"declined":{"plansifter_accessories":{"items":["7 XXX - 200 Width 158 cm Milling Fabrics","8 XXX - 180 Width 158 cm Milling Fabrics","74 GG - 212 Width 158 cm Milling Fabrics","72 GG - 224 Width 158 cm Milling Fabrics","70 GG - 236 Width 158 cm Milling Fabrics","68 GG - 243 Width 158 cm Milling Fabrics","66 GG - 250 Width 158 cm Milling Fabrics","64 GG - 265 Width 158 cm Milling Fabrics","62 GG - 275 Width 115 cm Milling Fabrics","60 GG - 280 Width 158 cm Milling Fabrics","50 GG - 355 Width 158 cm Milling Fabrics","11 XXX - 118 Width 158 cm Milling Fabrics","10 XXX - 132 Width 158 cm Milling Fabrics","10.5 XXX - 125 Width 158 cm Milling Fabrics","12 XXX - 112 Width 158 cm Milling Fabrics","30 GG - 670 Width 158 cm Milling Fabrics","36 GG - 530 Width 158 cm Milling Fabrics","54 GG - 315 Width 158 cm Milling Fabrics","38 GG - 500 Width 158 cm Milling Fabrics"]}}},"2025":{"accepted":{"conveying_accessories":{"valuePaise":896800,"items":["Elevator Bucket 8 X 5 1/4 X 4 1/2 X PP X AA Shape"]},"jet_filter_accessories":{"valuePaise":5192000,"items":["JET FILTER VALVE 1 1/2\""]},"miscellaneous":{"valuePaise":3186000,"items":["Inspection Door 120 mm X 22 gz thick"]},"miscellaneous_mill_spares":{"valuePaise":5428000,"items":["ROTAMETER-2000 LPH","AIRLOCK 200 MM Complete set"]},"plansifter_accessories":{"valuePaise":30753050,"items":["PLANSIFTER FRAME LP","10 XXX - 132 Width 158 cm Milling Fabrics","11 XXX - 118 Width 158 cm Milling Fabrics","12 XXX - 112 Width 158 cm Milling Fabrics","10.5 XXX - 125 Width 115 cm Milling Fabrics","TRIANGLE BRUSH ( IMPORTED )"]},"purifier_accessories":{"valuePaise":896800,"items":["PURIFIER VIBRO PAD-DEHLA 80mm Dia X 4\" length X with bolt and nut"]},"roller_mill_accessories":{"valuePaise":4130000,"items":["Roller Mill BRUSH 1000X40X40MM Peacock As per picture"]}},"declined":{}},"2026":{"accepted":{"conveying_accessories":{"valuePaise":30676696,"items":["AA Type Plastic Elevator Bucket 7\" x 4 3/4\" x 3 1/2\"","Elevator Bucket 7 X 4 3/4 X 3 1/2 X PP X AA Shape","Elevator Bucket 8 X 5 1/4 X 4 1/2 X PP X AA Shape","Elevator Bucket 9 X 6 X 5 X PP X AA Shape","Elevator Bucket 10 X 6 X 5 X PP X AA Shape","Belt 11\" Rubber 4 ply","Belt 10\" Rubber 4 ply","Belt 9\" Rubber 4 ply"]},"miscellaneous":{"valuePaise":5044500,"items":["Scraper 1000 mm"]},"miscellaneous_mill_spares":{"valuePaise":19493600,"items":["Rota meter 200- 2000 LPH","Airlock 6\" Complete Set","Airlock 6\" Complete Set 150 mm","Airlock 6\" Complete Set 150 mm Heavy"]},"pipe_and_duct_accessories":{"valuePaise":26278600,"items":["Pneumatic Kali 6 inch X GI x 0.6 mm x 2\"","PIPE RING 5\"","Pipe - 3 ft length 6\" GI x 0.6 mm (22Gz)","MS Divider 150mm Dia X 16 Gz Thick"]},"plansifter_accessories":{"valuePaise":39669444,"items":["TRIANGLE BRUSH ( IMPORTED )","18 GG - 1180 Width 158 cm Milling Fabrics","62 GG - 275 Width 115 cm Milling Fabrics","66 GG - 250 Width 158 cm Milling Fabrics","58 GG - 300 Width 158 cm Milling Fabrics","Cotton Tape 1.5\" x 50Mtr Roll","30 GG - 670 Width 115 cm Milling Fabrics","42 GG - 450 Width 115 cmMilling Fabrics","38 GG - 500 Width 115 cm Milling Fabrics","40 GG - 475 Width 115 cm Milling Fabrics","52 GG - 335 Width 115 cm Milling Fabrics","58 GG - 300 Width 115 cm Milling Fabrics","64 GG - 265 Width 115 cm Milling Fabrics","34 GG - 560 Width 115 cm Milling Fabrics","36 GG - 530 Width 115 cm Milling Fabrics","11 XXX - 118 Width 115 cm Milling Fabrics","10 XXX - 132 Width 115 cm Milling Fabrics"]},"purifier_accessories":{"valuePaise":0,"items":["Purifier Brush 18\""]},"roller_mill_accessories":{"valuePaise":6785000,"items":["Roller Mill BRUSH 1000X40X40MM Peacock","Roller Mill Brush Jute 1\" x 40 Inches","Roller Mill Brush Jute 1\" x 50 Inches"]}},"declined":{"miscellaneous":{"items":["Tensocheck 200"]},"perforated_sheets":{"items":["JOHN FLOUR JALI 12 MM ROUND HOLE 1500 x 1000 MM WITH WOODEN FRAME"]},"plansifter_accessories":{"items":["JOHN FLOUR JALI 1.5 x 20 MM HOLE 1500 x 1000 MM WITH WOODEN FRAME","JOHN FLOUR JALI 2 x 20 MM HOLE 1500 x 1000 MM WITH WOODEN FRAME","JOHN FLOUR JALI 4 x 20 MM / 3.75 x 20 MM HOLE 1500 x 1000 MM WITH WOODEN FRAME"]},"purifier_accessories":{"items":["Purifier brush 18\""]},"roller_mill_accessories":{"items":["ROLL BODY POLISH GEAR 250MM DIA 60MM BOR GEAR SET FOR DEHLA BODY","ROLL BODY POLISH GEAR 248MM DIA 60MM BOR GEAR SET FOR DEHLA BODY","ROLL BODY BREAK GEAR 250MM DIA 60MM BOR GEAR SET FOR DEHLA BODY","ROLL BODY BREAK GEAR 245MM DIA 60MM BOR GEAR SET FOR DEHLA BODY","ROLL BODY GEAR 18 TEETH 60MM BORE FOR DEHLA BODY","ROLL BODY GEAR 19 TEETH 60MM BORE FOR DEHLA BODY","ROLL BODY POLISH GEAR 250MM DIA 70MM BOR GEAR SET","ROLL BODY POLISH GEAR 248MM DIA 70MM BOR GEAR SET FOR TURKEY BODY","ROLL BODY BREAK GEAR 250MM DIA 70MM BOR GEAR SET FOR TURKEY BODY","ROLL BODY BREAK GEAR 245MM DIA 70MM BOR GEAR SET FOR TURKEY BODY","ROLL BODY GEAR 18 TEETH 70MM BOR FOR TURKEY BODY","ROLL BODY GEAR 19 TEETH 70MM BOR FOR TURKEY BODY"]}}}},"remarks":"Plant Details : 1) 26 Roll Body Make Imas, GBS , Bhular Size 40\"& 50\" 2) 15 Chakki 3) 10 Plansifter Make Mukul 4) Truck Loaded by Labour 5) Mill Spout Cleaner Not use 6) Stretching Device Not use 7) Chemical Not use Plant Details : 1) 26 Roll Body Make Imas, GBS , Bhular Size 40\"& 50\" 2) 15 Chakki 3) 10 Plansifter Make Mukul 4) Truck Loaded by Labour 5) Mill Spout Cleaner Not use 6) Stretching Device Not use 7) Chemical Not use Others Details Not Provided because I am no Idea Technically"}'
WHERE NOT EXISTS (SELECT 1 FROM "core_customer" WHERE "id" = '1584229000000525057' OR lower(trim("companyName")) = lower(trim('Akshat Roller Flour Mills (P) Ltd')));

INSERT OR IGNORE INTO "core_customer" ("id","zohoCustomerId","companyName","notes","business_history")
SELECT '1584229000007540005','1584229000007540005','Eatage Agro Private Limited','Plants Details:-1) 2 Roll Body Make Dahala & Uger
2)24 Chakki 30 "
3) 1 Plansifter 8x20 Uger
4) De Stoner Bhullar
5) Vibro Separator Bhullar','{"v":1,"years":{"2022":{"accepted":{"miscellaneous_mill_spares":{"valuePaise":354000,"items":["Rota Meter - 0-1000 LPH"]},"plansifter_accessories":{"valuePaise":11648000,"items":["34 GG - 560 Width 110 cm Milling Fabrics","7 XXX - 200 Width 110 cm Milling Fabrics","6 XXX - 212 Width 110 cm Milling Fabrics","66 GG - 250 Width 110 cm Milling Fabrics"]}},"declined":{"miscellaneous":{"items":["Grey Hair Hand Brush"]},"plansifter_accessories":{"items":["18 GG - 1180 Width 136 cm Milling Fabrics","20 GG - 1000 Width 136 cm Milling Fabrics","24 GG - 850 Width 136 cm Milling Fabrics","34 GG - 850 Width 136 cm Milling Fabrics","47 GG - 375 Width 136 cm Milling Fabrics","50 GG - 355 Width 136 cm Milling Fabrics","54 GG - 315 Width 136 cm Milling Fabrics","60 GG - 280 Width 136 cm Milling Fabrics","68 GG - 243 Width 136 cm Milling Fabrics","70 GG - 236 Width 136 cm Milling Fabrics","72 GG - 224 Width 136 cm Milling Fabrics","6 XXX - 212 Width 136 cm Milling Fabrics","7 XXX - 200 Width 136 cm Milling Fabrics","Quicktal Metal Glue","Quicktal D-Bonder (500ml)","Quicktal Accalerator Spray (200ml)","Imported Sifter Sock with 2 HDPE Rings Top with Elastic Stitched 200mm dia X 400mm","Imported Sifter Sock with 2 HDPE Rings bottom with Elastic Stitched 160mm Dia X 400mm"]}}},"2023":{"accepted":{"miscellaneous":{"valuePaise":1799500,"items":["Top socks (long - 400 mm , dia - 200 mm ) both side open rings with elastic both sides (Imported)","Bottom socks ( Long - 400 mm , Dia - 160 mm ) Both side open rings with elastic both sides (Imported)","Top socks (long - 400 mm , dia - 200 mm ) both side open rings with elastic both sides (Buhler Type)","Bottom socks ( Long - 400 mm , Dia - 160 mm ) Both side open rings with elastic both sides (Buhler Type)"]},"plansifter_accessories":{"valuePaise":22067880,"items":["44 GG - 425 Width 110 cm Milling Fabrics","Triangle Brush","7 XXX - 200 Width 110 cm Milling Fabrics","6 XXX - 212 Width 110 cm Milling Fabrics","50 GG - 355 Width 110 cm Milling Fabrics","47 GG - 375 Width 110 cm Milling Fabrics","34 GG - 560 Width 110 cm Milling Fabrics","Triangle Cleaner Big With Studs","20 GG - 1000 Width 110 cm Milling Fabrics","24 GG - 850 Width 110 cm Milling Fabrics","60 GG - 280 Width 110 cm Milling Fabrics","72 GG - 224 Width 110 cm Milling Fabrics","Triangle Cleaner Big With Brush"]}},"declined":{"miscellaneous":{"items":["PACKING SUPERVISIOR @ 12,000"]},"plansifter_accessories":{"items":["Rubber Ball 32 MM Imported","Rubber Ball 32MM","18 GG - 1180 Width 115 cm Milling Fabrics","20 GG - 1000 Width 115 cm Milling Fabrics","6 XXX - 212 Width 115 cm Milling Fabrics","7 XXX - 200 Width 115 cm Milling Fabrics"]}}},"2024":{"accepted":{},"declined":{"plansifter_accessories":{"items":["Plansifter Bag (Long -400 mm ,Dia -200mm Both side open rings with elastic both sides ) INDIAN","Plansifter Bag (Long -400 mm ,Dia -160mm Both side open rings with elastic both sides ) INDIAN"]}}},"2025":{"accepted":{"jet_filter_accessories":{"valuePaise":1732500,"items":["Jet Filter Bag 5\" x 3 Meter"]},"plansifter_accessories":{"valuePaise":18329204,"items":["24 GG - 850 Width 115 cm Milling Fabrics","20 GG - 1000 Width 115 cm Milling Fabrics","18 GG - 1180 Width 115 cm Milling Fabrics","7 XXX - 200 Width 115 cm Milling Fabrics","6 XXX - 212 Width 115 cm Milling Fabrics","47 GG - 375 Width 115 cm Milling Fabrics","50 GG - 355 Width 115 cm Milling Fabrics","TRIANGLE BRUSH ( IMPORTED )","Triangle Cleaner Big With Brush"]}},"declined":{}},"2026":{"accepted":{"conveying_accessories":{"valuePaise":808300,"items":["Lift Glass 75 mm x 300 mm","Lift glass rubber 75 mm","Lift Glass 113 mm x 300 mm","Lift glass rubber 113 mm"]},"miscellaneous":{"valuePaise":457250,"items":["Air lock Glass 250 mm x 150 mm x 4mm thick Acrylic","Air lock Glass Rubber 250 mm"]},"plansifter_accessories":{"valuePaise":13804500,"items":["7 XXX - 200 Width 115 cm Milling Fabrics","6 XXX - 212 Width 115 cm Milling Fabrics","Triangle Brush (Imported)"]},"power_transmission_elements":{"valuePaise":4790800,"items":["HRC coupling 110 mm (SET)","HRC coupling 100 mm (SET)"]}},"declined":{"roller_mill_accessories":{"items":["Timing belt ( Use for feed roll) Machine - Ugur Make Roll body Width - 95 mm Length - 1325 mm Teeth- 207","Timing belt Machine - Ugur Make Roll body Width - 120 mm Length - 1810 mm Groove - 27"]}}}},"remarks":"Plants Details:-1) 2 Roll Body Make Dahala & Uger 2)24 Chakki 30 \" 3) 1 Plansifter 8x20 Uger 4) De Stoner Bhullar 5) Vibro Separator Bhullar"}'
WHERE NOT EXISTS (SELECT 1 FROM "core_customer" WHERE "id" = '1584229000007540005' OR lower(trim("companyName")) = lower(trim('Eatage Agro Private Limited')));

INSERT OR IGNORE INTO "core_customer" ("id","zohoCustomerId","companyName","notes","business_history")
SELECT '1584229000000566270','1584229000000566270','Kuber Roller Flour Mill (CH)','Plants Details:-1) 7 Roll Body Make Dahla
2) 6 Chakki 30"
3) 3 Plansifter (2) 8x20 Mukul 1)8x16
4) De Stoner Brimco eng
5) Vibro Separator Bansal','{"v":1,"years":{"2022":{"accepted":{},"declined":{"perforated_sheets":{"items":["Perforated Sheet MS 8''x4'' Round Hole 1.5mm x 16GZ"]},"plansifter_accessories":{"items":["Mukul Plansifter Housing without bearing (As per Picture)"]}}},"2024":{"accepted":{},"declined":{"conveying_accessories":{"items":["Black Rubber Belt 7''''X 4Ply x 100mtr"]},"miscellaneous":{"items":["Roll Man","Fitter"]},"plansifter_accessories":{"items":["PLANSIFTER BAG SMALL"]}}}},"remarks":"Plants Details:-1) 7 Roll Body Make Dahla 2) 6 Chakki 30\" 3) 3 Plansifter (2) 8x20 Mukul 1)8x16 4) De Stoner Brimco eng 5) Vibro Separator Bansal"}'
WHERE NOT EXISTS (SELECT 1 FROM "core_customer" WHERE "id" = '1584229000000566270' OR lower(trim("companyName")) = lower(trim('Kuber Roller Flour Mill (CH)')));

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details : 1) 8 Roll Body Make Imas Size 40"& 50" 
2) 4 Chakki Make Local 
3) 7 Plansifter Make Bansal 8x20 & 4×16 
4) Truck Loaded by Labour 
5) Mill Spout Cleaner Not Use 
6) Chemical Not Use 
7) Stretching Device Not Use 

Other Details Not Provided'
  WHEN INSTR("notes", 'Plant Details : 1) 8 Roll Body Make Imas Size 40"& 50" 
2) 4 Chakki Make Local 
3) 7 Plansifter Make Bansal 8x20 & 4×16 
4) Truck Loaded by Labour 
5) Mill Spout Cleaner Not Use 
6) Chemical Not Use 
7) Stretching Device Not Use 

Other Details Not Provided') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details : 1) 8 Roll Body Make Imas Size 40"& 50" 
2) 4 Chakki Make Local 
3) 7 Plansifter Make Bansal 8x20 & 4×16 
4) Truck Loaded by Labour 
5) Mill Spout Cleaner Not Use 
6) Chemical Not Use 
7) Stretching Device Not Use 

Other Details Not Provided'
END WHERE "id" = '1584229000000185636';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details: 1) 4 Roll Body 40" Make Bhular
2) Plansifter Make Bhular Qty 2
3) Chemical Not Use
4) Mill Spout Cleaner Not use
5) Truck Loaded By Labour'
  WHEN INSTR("notes", 'Plant Details: 1) 4 Roll Body 40" Make Bhular
2) Plansifter Make Bhular Qty 2
3) Chemical Not Use
4) Mill Spout Cleaner Not use
5) Truck Loaded By Labour') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details: 1) 4 Roll Body 40" Make Bhular
2) Plansifter Make Bhular Qty 2
3) Chemical Not Use
4) Mill Spout Cleaner Not use
5) Truck Loaded By Labour'
END WHERE "id" = '1584229000000591076';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN '1)13 Roll body make Bhular (size mix)
2)Plansifter 2 (8x16) Bhular
3)All plants set to Bhular'
  WHEN INSTR("notes", '1)13 Roll body make Bhular (size mix)
2)Plansifter 2 (8x16) Bhular
3)All plants set to Bhular') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || '1)13 Roll body make Bhular (size mix)
2)Plansifter 2 (8x16) Bhular
3)All plants set to Bhular'
END WHERE "id" = '1584229000000631192';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details
1). Flour & Rice Mill
2). 12 Roll Body - Dehala
3). 3 Plansifter 
4). Bolting Cloth_ SEFAR ( Made In Switzerland)
5) Spout Cleaning Machine not Use'
  WHEN INSTR("notes", 'Plant Details
1). Flour & Rice Mill
2). 12 Roll Body - Dehala
3). 3 Plansifter 
4). Bolting Cloth_ SEFAR ( Made In Switzerland)
5) Spout Cleaning Machine not Use') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details
1). Flour & Rice Mill
2). 12 Roll Body - Dehala
3). 3 Plansifter 
4). Bolting Cloth_ SEFAR ( Made In Switzerland)
5) Spout Cleaning Machine not Use'
END WHERE "id" = '1584229000000589121';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details:1) 8 Roll Body Make Henry Simon 
2) Chakki 30" Make Local Qty 10 
3) Plansifter 6x26,6x28 Make Henry Simon Qty 2 
4) Mill Spout Cleaner Not use
5) Chemical Used
6) Truck Loaded By Labour'
  WHEN INSTR("notes", 'Plant Details:1) 8 Roll Body Make Henry Simon 
2) Chakki 30" Make Local Qty 10 
3) Plansifter 6x26,6x28 Make Henry Simon Qty 2 
4) Mill Spout Cleaner Not use
5) Chemical Used
6) Truck Loaded By Labour') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details:1) 8 Roll Body Make Henry Simon 
2) Chakki 30" Make Local Qty 10 
3) Plansifter 6x26,6x28 Make Henry Simon Qty 2 
4) Mill Spout Cleaner Not use
5) Chemical Used
6) Truck Loaded By Labour'
END WHERE "id" = '1584229000011523009';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN '18 Roll Body Imported Make For Turkey 24 Chakki & Plansifter Make For Mukul ,

Plant Details: 1) 10 Roll Body Chek & 8 Roll Body Make Dahla Size 40" 
2) 4 Chakki Make Local Stone use Choyal Size 30" 
3) 10 Plansifter Make Mukul Size 8x16 & 4x12 
4) Mill Spout Cleaner Not use 
5) Stretching Device Not use 
6) Truck Loaded by Labour 
7) Chemical Not use 
Other Details Not Provided'
  WHEN INSTR("notes", '18 Roll Body Imported Make For Turkey 24 Chakki & Plansifter Make For Mukul ,

Plant Details: 1) 10 Roll Body Chek & 8 Roll Body Make Dahla Size 40" 
2) 4 Chakki Make Local Stone use Choyal Size 30" 
3) 10 Plansifter Make Mukul Size 8x16 & 4x12 
4) Mill Spout Cleaner Not use 
5) Stretching Device Not use 
6) Truck Loaded by Labour 
7) Chemical Not use 
Other Details Not Provided') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || '18 Roll Body Imported Make For Turkey 24 Chakki & Plansifter Make For Mukul ,

Plant Details: 1) 10 Roll Body Chek & 8 Roll Body Make Dahla Size 40" 
2) 4 Chakki Make Local Stone use Choyal Size 30" 
3) 10 Plansifter Make Mukul Size 8x16 & 4x12 
4) Mill Spout Cleaner Not use 
5) Stretching Device Not use 
6) Truck Loaded by Labour 
7) Chemical Not use 
Other Details Not Provided'
END WHERE "id" = '1584229000000525595';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details-
"1) 8 Chaaki 24"" Make Local 
2) Plansifter 8x16  Make Mukul 1 
3) Chemical Use Some Time 
4) Mill Spout Cleaner Not Use'
  WHEN INSTR("notes", 'Plant Details-
"1) 8 Chaaki 24"" Make Local 
2) Plansifter 8x16  Make Mukul 1 
3) Chemical Use Some Time 
4) Mill Spout Cleaner Not Use') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details-
"1) 8 Chaaki 24"" Make Local 
2) Plansifter 8x16  Make Mukul 1 
3) Chemical Use Some Time 
4) Mill Spout Cleaner Not Use'
END WHERE "id" = '1584229000000345148';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details:1) 6 Roll Body Make Bhular
2) 24" Chakki Make Local Qty 18 
3) Plansifter Make Bhular & Mukul Qty 3
4) Mill Spout Cleaner Not use
5) Chemical Used
6) Truck Loaded By Labour'
  WHEN INSTR("notes", 'Plant Details:1) 6 Roll Body Make Bhular
2) 24" Chakki Make Local Qty 18 
3) Plansifter Make Bhular & Mukul Qty 3
4) Mill Spout Cleaner Not use
5) Chemical Used
6) Truck Loaded By Labour') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details:1) 6 Roll Body Make Bhular
2) 24" Chakki Make Local Qty 18 
3) Plansifter Make Bhular & Mukul Qty 3
4) Mill Spout Cleaner Not use
5) Chemical Used
6) Truck Loaded By Labour'
END WHERE "id" = '1584229000021377003';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plants Details:- 1) 8 Roll Body Make Pingle and Imas
2) 6 chakki 30"
3) 4 Plansifter 8x18 Mukul
4) De Stoner Bhullar
5) Vibro Separator Bhullar'
  WHEN INSTR("notes", 'Plants Details:- 1) 8 Roll Body Make Pingle and Imas
2) 6 chakki 30"
3) 4 Plansifter 8x18 Mukul
4) De Stoner Bhullar
5) Vibro Separator Bhullar') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plants Details:- 1) 8 Roll Body Make Pingle and Imas
2) 6 chakki 30"
3) 4 Plansifter 8x18 Mukul
4) De Stoner Bhullar
5) Vibro Separator Bhullar'
END WHERE "id" = '1584229000002677001';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant details roll body 2 and chakki 24 Plansifter 2'
  WHEN INSTR("notes", 'Plant details roll body 2 and chakki 24 Plansifter 2') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant details roll body 2 and chakki 24 Plansifter 2'
END WHERE "id" = '1584229000000261162';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Plant Details : 16 Roll Body Make Indopol & Bular 8 Chakki Make Choyal 10 Plansifter Make Bansal 
Mill Spout Cleaner Use 
Stretching Device not Use'
  WHEN INSTR("notes", 'Plant Details : 16 Roll Body Make Indopol & Bular 8 Chakki Make Choyal 10 Plansifter Make Bansal 
Mill Spout Cleaner Use 
Stretching Device not Use') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Plant Details : 16 Roll Body Make Indopol & Bular 8 Chakki Make Choyal 10 Plansifter Make Bansal 
Mill Spout Cleaner Use 
Stretching Device not Use'
END WHERE "id" = '1584229000000296341';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN '10 Roll Body Make Imas 4 Plansifter Make Bansal Size 20/16
Stretching Device Not Use Mill Spout Cleaner Not Use'
  WHEN INSTR("notes", '10 Roll Body Make Imas 4 Plansifter Make Bansal Size 20/16
Stretching Device Not Use Mill Spout Cleaner Not Use') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || '10 Roll Body Make Imas 4 Plansifter Make Bansal Size 20/16
Stretching Device Not Use Mill Spout Cleaner Not Use'
END WHERE "id" = '1584229000014164233';

UPDATE "core_customer" SET "notes" = CASE
  WHEN TRIM(COALESCE("notes", '')) = '' THEN 'Production Capacity 
50 Ton per day ( Atta ) 
25 Ton per day ( Maida & other material )'
  WHEN INSTR("notes", 'Production Capacity 
50 Ton per day ( Atta ) 
25 Ton per day ( Maida & other material )') > 0 THEN "notes"
  ELSE "notes" || char(10) || char(10) || 'Production Capacity 
50 Ton per day ( Atta ) 
25 Ton per day ( Maida & other material )'
END WHERE "id" = '1584229000002105085';

UPDATE "core_customer" SET "business_history" = '{"v":1,"years":{"2017":{"accepted":{"miscellaneous":{"valuePaise":147000,"items":["Staple Gun","Stapler Pin"]},"plansifter_accessories":{"valuePaise":543375,"items":["Sefar Nytal Milling Fabrics 54GG"]}},"declined":{}}},"remarks":"Plant Details- \"1) 8 Chaaki 24\"\" Make Local 2) Plansifter 8x16 Make Mukul 1 3) Chemical Use Some Time 4) Mill Spout Cleaner Not Use"}' WHERE "id" = '1584229000000345148' AND "business_history" = '{}';

UPDATE "core_customer" SET "business_history" = '{"v":1,"years":{"2019":{"accepted":{},"declined":{"jet_filter_accessories":{"items":["Jet Filter Bag 13.5'''' Length 5.5 '''' Dia"]},"miscellaneous_mill_spares":{"items":["Chakki Stone - 24\" Make - Duramill"]},"pipe_and_duct_accessories":{"items":["Pipe Cleaning Machine 12 Meter Pipe With Five Different Sizes of Brushes"]},"plansifter_accessories":{"items":["Planshifter Bag: Size: 15 x 22"]},"roller_mill_accessories":{"items":["Roller Mill Brush 40\" X 2'''' -Jute -Coconet","Chilled Cast Iron Rolls - Polish Rolls Size: 250 mm x 1000 mm FP Smomax ( Made In Poland )","Chilled Cast Iron Rolls - Break Rolls Size: 250 mm x 1000 mm FP Smomax ( Made In Poland )"]},"scourer_and_destoner_wire_mesh":{"items":["Scourer 8 MESH; 50 ft \"22\" GI","Scourer 8 MESH; 50 ft \"36\" GI"]}}},"2021":{"accepted":{},"declined":{"miscellaneous":{"items":["Compressor dryer"]}}},"2024":{"accepted":{},"declined":{"miscellaneous":{"items":["ACCOUNTANT Role 1: Financial Statement Preparation and Analysis. Role 2: Budgeting and Forecasting. Role 3: Tax Planning and Compliance. Role 4: Internal controls and risk management. Role 5: Financial advisory and decision support."]}}},"2026":{"accepted":{},"declined":{"magnets_and_separators":{"items":["Magnetic Stirrer"]},"miscellaneous":{"items":["PH Meter (Digital) – Range: 0–14","Falling Number Apparatus","Refractometer – 0–32 °Brix","AA Shaker Machine","SV Cylinder – 185 ml"]},"plansifter_accessories":{"items":["Lab Sifter Sieves","38 GG - 500 Width 115 cm Milling Fabrics","45 GG - 400 Width 115 cm Milling Fabrics","74 GG - 212 Width 115 cm Milling Fabrics","28 GG - 710 Width 115 cm Milling Fabrics","8 XXX - 180 Width 115 cm Milling Fabrics"]}}}},"remarks":"10 Roll Body Make Imas 4 Plansifter Make Bansal Size 20/16 Stretching Device Not Use Mill Spout Cleaner Not Use"}' WHERE "id" = '1584229000014164233' AND "business_history" = '{}';

