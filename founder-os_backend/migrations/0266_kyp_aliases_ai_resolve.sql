-- 0266_kyp_aliases_ai_resolve.sql
-- Move deleted intake grade/family trade terms into Product Line aliases
-- (aliases are prompt hints for the shared AI catalogue resolver only) and
-- drop single-letter aliases that poisoned the old substring matcher.
-- Idempotent: re-running writes the same JSON payloads.

UPDATE ProductItem SET aliases = '["nylon mesh","Nytal bolting cloth","Swiss jali","Resham ki jali","bolting silk","sifter cloth","maida jali","suji jali","filtration cloth","bolting cloth","Sefar Nytal","GG","XXX","MF","mesh","bolting","boulting","boalting","boating","sifar","grit gauze","milling forte","PA-GG","PA-XXX","heavy-duty XXX","cloth grade","grade GG","grade XXX","grade MF"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'milling_fabric' OR id = 'pi_milling_fabric';
UPDATE ProductItem SET aliases = '["industrial bearing","DGBB","spherical roller bearing","taper roller bearing","cylindrical bearing","needle bearing","thrust bearing","numbered bearing","bearing code","bearing","deep groove ball bearing","6215K","6305ZZ","6204","8215","22226","22216"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'ball_roller_bearing' OR id = 'pi_ball_roller_bearing';
UPDATE ProductItem SET aliases = '["plummer block","pillow block","pedestal bearing","UCP/UCF/SN/S housing","bearing unit","housed bearing unit","P209","P211","P305","F211","F208","P/F code bearing unit"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'bearing_block' OR id = 'pi_bearing_block';
UPDATE ProductItem SET aliases = '["adapter sleeve","withdrawal sleeve","H/HE taper sleeve","lock sleeve","bearing socket","H-code sleeve","H315","H2316"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'bearing_sleeve' OR id = 'pi_bearing_sleeve';
UPDATE ProductItem SET aliases = '["T-junction","equal/reducing tee spout","branch tee"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'pipe_tee' OR id = 'pi_pipe_tee';
UPDATE ProductItem SET aliases = '["Y-junction","pants piece","breeches spout","wye branch"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'y_piece' OR id = 'pi_y_piece';
