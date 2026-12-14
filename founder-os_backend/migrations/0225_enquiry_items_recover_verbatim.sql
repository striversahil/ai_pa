-- 0225 - recover the client's own wording on enquiry items that lost it.
--
-- The AI split stored `name` from the ROUTER's short product name and built
-- `verbatim` from the line itself instead of the client's text, so a line whose
-- description was already fully captured by its name landed with an EMPTY
-- `spec` and an EMPTY `verbatim` (Enquiry No 13 - 11 DEC TL: 13 rows, every
-- one blank - no desk showed a description at all). The description is the
-- source of truth, so `verbatim` is rebuilt for the affected rows only: it is
-- the description line the row's name points at (the LOWEST matching line).
-- `qty` / `spec` stay untouched - a wrong guess reads worse than a blank - and
-- `name` keeps the short label the desks already read.
--
-- A row whose name does not occur in the description keeps its empty fields:
-- nothing is invented. Only rows whose `verbatim` AND `spec` are both empty
-- TODAY are candidates, so a re-run changes nothing.
--
-- Careful with the SQLite details this depends on: the description is plain
-- multi-line TEXT, so json_each would abort on it; SQLite's lower() is ASCII-only,
-- which is fine because it lands on BOTH sides of the comparison (the name side
-- is already normalised in JS); and an INSERT..SELECT over an outer-joined
-- subquery silently resolves that subquery's columns to the OUTER table, so the
-- line's text is read from the recursive CTE itself.

DROP TABLE IF EXISTS _enquiry_items_0225;
DROP TABLE IF EXISTS _enquiry_desc_0225;
DROP TABLE IF EXISTS _enquiry_lines_0225;
DROP TABLE IF EXISTS _enquiry_pick_0225;

-- Candidate rows: enquiry id, item ordinal and the normalised stored name.
CREATE TABLE _enquiry_items_0225 (eid TEXT, rid INTEGER, akey TEXT);
INSERT INTO _enquiry_items_0225
  SELECT e.id, j.key, lower(trim(CAST(json_extract(j.value, '$.name') AS TEXT)))
  FROM Enquiry e, json_each(e.items) j
  WHERE json_extract(j.value, '$.verbatim') IS NULL
    AND COALESCE(json_extract(j.value, '$.spec'), '') = ''
    AND trim(COALESCE(json_extract(j.value, '$.name'), '')) <> '';

-- The description lines of those enquiries (blank entries marked not-a-line).
-- The column is plain multi-line TEXT (not JSON), so a recursive pass walks the
-- newlines once and keeps the remainder of each line; the line then ends at the
-- next newline (or the end of the text).
CREATE TABLE _enquiry_desc_0225 (eid TEXT, key INTEGER, value TEXT, raw TEXT, is_line INTEGER);
WITH RECURSIVE ln(eid, key, rest) AS (
  SELECT e.id, 0, e.description FROM Enquiry e
   WHERE e.description IS NOT NULL
     AND e.id IN (SELECT eid FROM _enquiry_items_0225)
  UNION ALL
  SELECT eid, key + 1, substr(rest, instr(rest, char(10)) + 1)
    FROM ln WHERE instr(rest, char(10)) > 0
)
INSERT INTO _enquiry_desc_0225
  SELECT eid, key,
         lower(trim(substr(rest, 1,
                         CASE instr(rest, char(10)) WHEN 0 THEN LENGTH(rest)
                              ELSE instr(rest, char(10)) - 1 END))),
         trim(substr(rest, 1,
                         CASE instr(rest, char(10)) WHEN 0 THEN LENGTH(rest)
                              ELSE instr(rest, char(10)) - 1 END)),
         CASE WHEN trim(substr(rest, 1,
                                CASE instr(rest, char(10)) WHEN 0 THEN LENGTH(rest)
                              ELSE instr(rest, char(10)) - 1 END)) <> ''
              THEN 1 ELSE 0 END
  FROM ln;

-- Every (candidate row x its enquiry's line) pair. The comparison column is
-- named `key` here (never `dline`/`nrm`): in an ON clause the engine resolves an
-- unqualified column to ONE table and drops the comparison, so only a name this
-- table does not share with the description table is reliably per-row.
CREATE TABLE _enquiry_lines_0225 (eid TEXT, rid INTEGER, akey TEXT, key INTEGER, nrm TEXT);
INSERT INTO _enquiry_lines_0225
  SELECT l.eid, l.rid, l.akey, d.key, d.value
    FROM _enquiry_items_0225 l
    JOIN _enquiry_desc_0225 d ON d.eid = l.eid AND d.is_line = 1;

DROP TABLE _enquiry_items_0225;

-- The name must occur in the line as written, so a name that only appears
-- after stripping an alert label matches too ("1. Patta ..." -> "patta ...").
CREATE INDEX _enquiry_lines_0225_ix ON _enquiry_lines_0225 (eid, akey);

-- One line per candidate row: the LOWEST description line the row's name occurs
-- in, then the LONGEST name on that line (a short name that merely sits inside
-- another row's line must not take it), then the lowest ordinal. `line` stays
-- exactly as the client wrote it, and twin rows share the line they describe.
-- The row is staged first: a grouped subquery flattened into an outer WHERE/ON
-- loses its per-row MIN() (`key` lives in both tables, so ON cannot compare it).
CREATE TABLE _enquiry_best_0225 (eid TEXT, rid INTEGER, key INTEGER);
INSERT INTO _enquiry_best_0225
  SELECT l.eid, l.rid, l.key
    FROM _enquiry_lines_0225 l
    JOIN _enquiry_desc_0225 d ON d.eid = l.eid AND d.key = l.key
   WHERE d.value = l.akey OR instr(d.value, l.akey) > 0
   GROUP BY l.eid, l.rid
  HAVING l.key = MIN(l.key)
     AND LENGTH(l.akey) = MAX(LENGTH(l.akey));

CREATE TABLE _enquiry_pick_0225 (eid TEXT, rid INTEGER, line TEXT);
INSERT INTO _enquiry_pick_0225
  SELECT b.eid, b.rid, d.raw
    FROM _enquiry_best_0225 b
    JOIN _enquiry_desc_0225 d ON d.eid = b.eid AND d.key = b.`key`;

DROP TABLE _enquiry_best_0225;
DROP TABLE _enquiry_lines_0225;

-- Rebuild the items JSON: only `verbatim` changes, and only where a line was
-- found (json_set keeps every other key and the array order). The pick is
-- correlated to THIS row: an ON clause is resolved left-to-right, so naming
-- Enquiry in it is what keeps one enquiry's item from taking another's line.
UPDATE Enquiry
SET items = (
  SELECT json_group_array(
    CASE WHEN p.line IS NULL THEN j.value
      ELSE json_set(j.value, '$.verbatim', p.line)
    END)
  FROM json_each(Enquiry.items) j
  LEFT JOIN _enquiry_pick_0225 p ON p.rid = j.key AND p.eid = Enquiry.id
)
WHERE items IS NOT NULL;

DROP TABLE IF EXISTS _enquiry_pick_0225;
DROP TABLE IF EXISTS _enquiry_desc_0225;

-- The management queue payload is cached; drop it so the floor re-reads.
DELETE FROM Setting WHERE key = 'kvx:enquiries:queues:v2';