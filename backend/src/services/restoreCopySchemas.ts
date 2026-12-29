import fs from 'node:fs';
import path from 'node:path';
import { constants, DatabaseSync } from 'node:sqlite';
import { listLocalMigrations } from '../bootstrap/migrationState';
import { PRISMA_DIR } from '../lib/databasePath';

const MIGRATIONS = path.join(PRISMA_DIR, 'migrations');

// Compare the entire key, including collations. Index names and column order
// do not affect uniqueness. An expression must never disappear from a key.
function uniqueGroups(db: DatabaseSync, tables: string[]): Set<string> {
  const indexes = db.prepare(`SELECT name FROM temp.pragma_index_list(?, 'main')
    WHERE "unique" = 1 AND partial = 0 AND origin <> 'pk'`);
  const keys = db.prepare(`SELECT name, coll FROM temp.pragma_index_xinfo(?, 'main')
    WHERE "key" = 1 ORDER BY name, coll`);
  const groups = new Set<string>();
  for (const table of tables) {
    for (const index of indexes.all(table)) {
      const columns = keys.all(index.name);
      if (columns.length && columns.every((column) => column.name !== null))
        groups.add(JSON.stringify([table, columns]));
    }
  }
  return groups;
}

// A pending CREATE or ADD COLUMN can conflict even if the existing object
// has a different type, definition or case. Compare SQLite names separately.
function schemaNames(db: DatabaseSync, includeIndexes = false): Set<string> {
  const rows = db
    .prepare(
      `SELECT lower(name) AS object, NULL AS field FROM main.sqlite_schema
    WHERE (type IN ('table','view') OR (? AND type='index')) AND name NOT GLOB 'sqlite_*'
    UNION ALL SELECT lower(t.name), lower(c.name) FROM temp.pragma_table_list AS t
    JOIN temp.pragma_table_xinfo(t.name, 'main') AS c
    WHERE t.schema='main' AND t.type='table' AND t.name NOT GLOB 'sqlite_*'`,
    )
    .all(Number(includeIndexes));
  return new Set(rows.map(({ object, field }) => JSON.stringify([object, field])));
}

// A rebuild can fail before the final RENAME. SQLite reports the original
// table name to the authorizer even though it vanishes from the final schema.
// Observe ALTER TABLE only on our bundled scripts. Conditional index creation
// does not reserve a table name.
function applyReference(db: DatabaseSync, sql: string): Set<string> {
  const altered = new Set<string>();
  db.setAuthorizer((action, schema, table) => {
    if (action === constants.SQLITE_ALTER_TABLE && schema === 'main' && table)
      altered.add(JSON.stringify([table.toLowerCase(), null]));
    return constants.SQLITE_OK;
  });
  try {
    db.exec(sql);
  } finally {
    db.setAuthorizer(null);
  }
  return altered;
}

function schemaParts(db: DatabaseSync, baseline = false): Set<string> {
  const tables = db
    .prepare(
      `SELECT name FROM temp.pragma_table_list
    WHERE schema = 'main' AND type = 'table' AND name NOT GLOB 'sqlite_*'`,
    )
    .all()
    .map(({ name }) => String(name));
  const parts = uniqueGroups(db, tables);
  // A truncated 0_init can contain every table but none of its unique indexes.
  if (baseline && (tables.length !== 15 || parts.size !== 6))
    throw new Error('Incomplete restoration baseline.');
  const columns = db.prepare(
    `SELECT name, type, "notnull", pk FROM temp.pragma_table_info(?, 'main')`,
  );
  const references = db.prepare(
    `SELECT "from", "table", "to" FROM temp.pragma_foreign_key_list(?, 'main')`,
  );
  for (const name of tables) {
    for (const row of columns.all(name)) parts.add(JSON.stringify([name, row]));
    for (const row of references.all(name)) parts.add(JSON.stringify([name, row]));
  }
  return parts;
}

/** Match migrationState's completed, non-rolled-back attempts. Only a
 * contiguous prefix of local migrations can identify a known schema. */
function migrationCount(db: DatabaseSync, local: string[]): number | undefined {
  const history = db
    .prepare(
      `SELECT name, type FROM temp.pragma_table_list
    WHERE schema = 'main' AND name = '_prisma_migrations' COLLATE NOCASE`,
    )
    .get();
  if (!history) return 0; // No claims about applied migrations. Require only 0_init.
  if (history.type !== 'table' || history.name !== '_prisma_migrations') return;
  const rows = db
    .prepare(
      `SELECT migration_name, finished_at IS NOT NULL AS finished
    FROM main._prisma_migrations WHERE rolled_back_at IS NULL LIMIT ?`,
    )
    .all(local.length + 1);
  if (!rows.length || rows.length > local.length || rows.some((row) => !row.finished)) return;
  const applied = new Set(rows.map((row) => row.migration_name));
  if (local.slice(0, rows.length).every((name) => applied.has(name))) return rows.length;
}

function inspectDuplicate(file: string, size: bigint, local: string[]) {
  // On Node 26 a readOnly SQLite handle can report "ok" for a failed CHECK.
  // Use query_only on a private duplicate so SQLite can also create WAL files
  // without touching the original or replaying an unrelated journal.
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF');
    const pageSize = db.prepare('PRAGMA page_size').get()!.page_size;
    const pages = db.prepare('PRAGMA page_count').get()!.page_count;
    if (BigInt(Number(pageSize) * Number(pages)) !== size) return;
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') return;
    if (db.prepare('PRAGMA foreign_key_check').get()) return;
    const count = migrationCount(db, local);
    if (count !== undefined)
      return { count, parts: schemaParts(db), names: count ? schemaNames(db, true) : undefined };
  } catch {
    // SQLite errors may contain private data. An unreadable file never counts.
  } finally {
    db?.close();
  }
}

/** One empty reference database per rotation. Only bundled names select
 * scripts. Never run SQL from a copy or use its history to construct a path. */
export class RestoreCopySchemas {
  private readonly local = listLocalMigrations(MIGRATIONS);
  private readonly reference = new DatabaseSync(':memory:');
  private readonly versions: { parts: string[]; names: Set<string>; altered: Set<string> }[] = [];

  accepts(file: string, size: bigint): boolean {
    const copy = inspectDuplicate(file, size, this.local);
    if (!copy) return false;
    // Keep reference failures outside the candidate error handler. If a
    // script fails, abort the entire rotation before removing any files.
    if (this.local[0] !== '0_init') throw new Error('Missing restoration baseline.');
    // A ledger also makes claims about pending migrations. Materialize
    // those versions once so a surviving addition cannot pass as pending.
    const required = copy.count ? this.local.length : 1;
    while (this.versions.length < required) {
      const name = this.local[this.versions.length];
      const script = path.join(MIGRATIONS, name, 'migration.sql');
      if (!fs.lstatSync(script).isFile()) throw new Error('Invalid restoration reference.');
      const sql = fs.readFileSync(script, 'utf8');
      if (!sql.trim()) throw new Error('Empty restoration reference.');
      const altered = applyReference(this.reference, sql);
      this.versions.push({
        altered,
        parts: [...schemaParts(this.reference, name === '0_init')],
        names: schemaNames(this.reference),
      });
    }
    const expected = this.versions[Math.max(0, copy.count - 1)];
    if (!expected.parts.every((part) => copy.parts.has(part))) return false;
    return !copy.names || !this.pendingConflict(copy.count, copy.names);
  }

  private pendingConflict(count: number, names: Set<string>): boolean {
    const applied = this.versions[count - 1].names;
    for (const future of this.versions.slice(count)) {
      for (const name of [...future.names, ...future.altered]) {
        if (!applied.has(name) && names.has(name)) return true;
      }
    }
    return false;
  }

  close(): void {
    this.reference.close();
  }
}
