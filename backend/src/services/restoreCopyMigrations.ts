import { constants, type DatabaseSync } from 'node:sqlite';

// A table or view occupies its own name. An index may disappear when
// its owning table is rebuilt, even without an explicit DROP INDEX.
type Objects = Map<string, string | null>;
type Change = { action: number; name: string; conditional: boolean };

export function copyObjects(db: DatabaseSync): Objects {
  const rows = db
    .prepare(
      `SELECT lower(name) AS name,
    CASE WHEN type='index' THEN lower(tbl_name) END AS owner
    FROM main.sqlite_schema WHERE type IN ('table','view','index')
      AND name NOT GLOB 'sqlite_*'`,
    )
    .all();
  return new Map(rows.map((row) => [String(row.name), row.owner as string | null]));
}

const changes = new Set([
  constants.SQLITE_CREATE_TABLE,
  constants.SQLITE_CREATE_INDEX,
  constants.SQLITE_DROP_TABLE,
  constants.SQLITE_DROP_INDEX,
]);

// SQLite identifies objects, including intermediate rebuild names, in
// execution order. Only the optional IF NOT EXISTS modifier needs the
// statement text. Match the leading clause of trusted bundled SQL only.
const conditionalCreate = /^CREATE\s+(?:UNIQUE\s+)?(?:INDEX|TABLE)\s+IF\s+NOT\s+EXISTS\b/i;

export function applyReference(db: DatabaseSync, sql: string): Change[] {
  const events: Change[] = [];
  db.setAuthorizer((action, name) => {
    if (changes.has(action) && name && !name.startsWith('sqlite_'))
      events.push({ action, name: name.toLowerCase(), conditional: conditionalCreate.test(sql) });
    return constants.SQLITE_OK;
  });
  try {
    while (sql) {
      // Trailing comments and empty statements have no prepared statement.
      sql = sql.replace(/^(?:\s|;|--[^\n]*|\/\*[\s\S]*?\*\/)+/, '');
      if (!sql) break;
      // Let SQLite delimit statements, including any quoted semicolons.
      const statement = db.prepare(sql);
      statement.run();
      sql = sql.slice(statement.sourceSQL.length);
    }
  } finally {
    db.setAuthorizer(null);
  }
  return events;
}

// Track only names supplied by the duplicate. Any collisions among the
// bundled statements themselves would already have failed applyReference.
export function conflicts(objects: Objects, events: Change[]): boolean {
  for (const { action, name, conditional } of events) {
    if (action === constants.SQLITE_DROP_TABLE) {
      for (const [index, owner] of objects) if (owner === name) objects.delete(index);
      objects.delete(name);
    } else if (action === constants.SQLITE_DROP_INDEX) objects.delete(name);
    else if (objects.has(name)) {
      // IF NOT EXISTS cannot turn a table into an index or vice versa.
      const existingIndex = objects.get(name) !== null;
      if (!conditional || existingIndex !== (action === constants.SQLITE_CREATE_INDEX)) return true;
    }
  }
  return false;
}
