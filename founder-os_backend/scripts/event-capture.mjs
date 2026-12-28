// Database enforcement for the CRM event ledger. Applies to raw SQL, D1 batches,
// Prisma shim, cascades and new business tables regardless of the calling client.

const internal = new Set([
  'core_log', 'hlp_log_delivery', 'hlp_log_consumer', 'hlp_log_failure', 'hlp_log_archive',
  'hlp_resolution_queue', 'cachegen', 'enquirydatarev', 'enquiryrowrev', 'd1_migrations',
]);

export const schemaQuery = `SELECT m.name, m.sql, (SELECT json_group_array(name) FROM pragma_table_info(m.name)) AS cols FROM sqlite_master m WHERE type='table'
  AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name`;
export const triggerQuery = `SELECT name, sql FROM sqlite_master WHERE type='trigger'
  AND name GLOB 'fos_capture_*' ORDER BY name`;

export function businessTable({ name, sql }) {
  if (/^(?:_cf_|_backup_|_legacy_|_prisma_|_applied_migrations$|sqlite_)/i.test(name) || internal.has(name.toLowerCase())) return false;
  if (/CREATE\s+VIRTUAL\s+TABLE|WITHOUT\s+ROWID/i.test(sql)) {
    throw new Error('Capture needs an explicit identity policy for ' + name);
  }
  // Fail visibly on unsupported identifiers instead of interpolating arbitrary DDL.
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error('Unsupported CRM table ' + name);
  return true;
}

// Never copy column contents or credentials out of a source row. Rowid is a
// local locator, not a permanent customer ID. Only approved domains expose id.
const publicIds = new Set(['Enquiry', 'CrmSalesOrder', 'CrmSoItem', 'core_quote', 'core_customer',
  'EnquiryThread', 'ProductItem', 'VendorRate', 'SellingRate', 'Estimate', 'CrmDispatchProof']);
const operations = { INSERT: 'database.created', UPDATE: 'database.updated', DELETE: 'database.deleted' };

// Compare only column names on edits. No before/after values are copied.
// Each object key means the stored value changed (including NULL transitions).
function changedKeys(table) {
  const fields = JSON.parse(table.cols || '[]').filter(k => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k));
  if (!fields.length) return "'{}'";
  const parts = fields.map(k =>
    `CASE WHEN OLD."${k}" IS NOT NEW."${k}" THEN '"${k}":true,' ELSE '' END`);
  return `'{' || rtrim(${parts.join(' || ')}, ',') || '}'`;
}

export function triggersFor(table) {
  if (!businessTable(table)) return [];
  const { name, sql } = table;
  const hasId = publicIds.has(name) && /[(,]\s*["`\[]?id["`\]]?\s+/i.test(sql);
  return Object.entries(operations).map(([op, eventType]) => {
    const verb = eventType.slice('database.'.length);
    const ref = op === 'DELETE' ? 'OLD' : 'NEW';
    const locator = `'row:' || ${ref}._rowid_`;
    const id = hasId ? `COALESCE(CAST(${ref}."id" AS TEXT), ${locator})` : locator;
    const trigger = 'fos_capture_' + name + '_' + verb;
    const statement = `CREATE TRIGGER "${trigger}" AFTER ${op} ON "${name}"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', '${eventType}', '${name}', ${id},
    '${verb}', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    ${op === 'UPDATE' ? changedKeys(table) : "'{}'"});
END`;
    return { name: trigger, sql: statement };
  });
}

function normalize(sql) {
  return sql.trim().replace(/;$/, '').replace(/\s+/g, ' ');
}

export function planCapture(tables, current) {
  if (!tables.some(t => t.name === 'core_log')) throw new Error('Missing core_log');
  const desired = tables.flatMap(triggersFor);
  const existing = new Map(current.map(t => [t.name, normalize(t.sql)]));
  const changes = [];
  for (const t of desired) {
    const previous = existing.get(t.name);
    if (previous && previous !== normalize(t.sql)) {
      // An additive column migration changes the generated update comparison.
      // Replace only a trigger from our own namespace with an identical prologue.
      const prefix = normalize(t.sql).split("'{' || rtrim(")[0];
      if (!t.name.endsWith('_updated') || !previous.startsWith(prefix + "'{' || rtrim(")) {
        throw new Error('Review capture definition drift before replacing ' + t.name);
      }
      changes.push('DROP TRIGGER "' + t.name + '";\n' + t.sql + ';');
    }
    if (!previous) changes.push(t.sql + ';');
    existing.delete(t.name);
  }
  if (existing.size) throw new Error('Unexpected capture triggers: ' + [...existing.keys()].join(', '));
  return { changes, total: desired.length };
}

// Called after every migration run, including a release with no pending SQL.
// Re-running safely resumes an interrupted installation.
export function syncCapture(query, applyFile, dryRun, log) {
  const tables = query(schemaQuery);
  const plan = planCapture(tables, query(triggerQuery));
  log('Event capture: ' + plan.total / 3 + ' tables, ' + plan.changes.length + ' triggers pending');
  if (dryRun || !plan.changes.length) return;
  for (let i = 0; i < plan.changes.length; i += 90) {
    applyFile(plan.changes.slice(i, i + 90).join('\n'));
  }
  if (planCapture(tables, query(triggerQuery)).changes.length) throw new Error('Incomplete CRM event coverage');
}
