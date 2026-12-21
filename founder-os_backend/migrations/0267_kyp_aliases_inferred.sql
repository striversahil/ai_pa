-- 0267_kyp_aliases_inferred.sql
-- Add generic family / trade alias hints for the AI catalogue resolver
-- (aliases are prompt hints only, never code matching). Idempotent.

UPDATE ProductItem SET aliases = '["rubber patta","elevator rubber belt","EP conveyor belt","rough-top rubber belt","chevron belt","general conveyor belt","conveyor belt","black conveyor belt","rubber conveyor belt","2 ply conveyor belt","3 ply conveyor belt"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'black_rubber_conveyor_belt' OR id = 'pi_black_rubber_conveyor_belt';
UPDATE ProductItem SET aliases = '["white rubber belt","hygienic belt","PVC food belt","PU food belt","FDA/FSSAI belt","sandwich belt","PVC belt","PU belt","food grade conveyor belt","white conveyor belt"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'food_grade_conveyor_belt' OR id = 'pi_food_grade_conveyor_belt';
UPDATE ProductItem SET aliases = '[]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'nylon_conveyor_belt' OR id = 'pi_nylon_conveyor_belt';
UPDATE ProductItem SET aliases = '[]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'pvc_conveyor_belt' OR id = 'pi_pvc_conveyor_belt';
UPDATE ProductItem SET aliases = '["dolag ball","dumbru ball","penny ball","capsule sieve cleaner","oval pan cleaner","damru ball","dholak ball","transparent ball","water ball","pvc oval ball","plastic oval ball"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'oval_ball' OR id = 'pi_oval_ball';
UPDATE ProductItem SET aliases = '["pulse jet controller","bag filter timer card","sequential relay controller","jet filter timer","filter timer"]', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE key = 'sequential_timer' OR id = 'pi_sequential_timer';
