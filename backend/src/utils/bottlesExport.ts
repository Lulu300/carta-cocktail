import { MAX_BOTTLE_QUANTITY } from '../validation/bottles';
import { parseTranslations } from './translations';

/**
 * Serialization helpers for bottle export (JSON + CSV).
 * Identical bottles (same attributes) share an entry with a `quantity` field, matching the
 * import schema: all of them (`aggregateBottles`), or the neighbours only, to keep the order
 * of a selection (`groupNeighbours`). No entry goes over `MAX_BOTTLE_QUANTITY`.
 */

export const BOTTLE_EXPORT_VERSION = 1;

export interface BottleExportRecord {
  name: string;
  categoryName: string;
  capacityMl: number;
  remainingPercent: number;
  alcoholPercentage: number | null;
  purchasePrice: number | null;
  location: string | null;
  openedAt: string | null;
  isApero: boolean;
  isDigestif: boolean;
  quantity: number;
}

export interface CategoryExportRecord {
  name: string;
  type: string;
  desiredStock: number;
  minimumPercent: number;
  nameTranslations: Record<string, string> | null;
}

export interface BottlesExportPayload {
  version: number;
  exportedAt: string;
  categories: CategoryExportRecord[];
  bottles: BottleExportRecord[];
}

export type BottleWithCategory = {
  name: string;
  capacityMl: number;
  remainingPercent: number;
  alcoholPercentage: number | null;
  purchasePrice: number | null;
  location: string | null;
  openedAt: Date | null;
  isApero: boolean;
  isDigestif: boolean;
  category: {
    name: string;
    type: string;
    desiredStock: number;
    minimumPercent: number;
    nameTranslations: string | null;
  };
};

function toRecord(b: BottleWithCategory): BottleExportRecord {
  return {
    name: b.name,
    categoryName: b.category.name,
    capacityMl: b.capacityMl,
    remainingPercent: b.remainingPercent,
    alcoholPercentage: b.alcoholPercentage,
    purchasePrice: b.purchasePrice,
    location: b.location,
    openedAt: b.openedAt ? b.openedAt.toISOString() : null,
    isApero: b.isApero,
    isDigestif: b.isDigestif,
    quantity: 1,
  };
}

/** Same key, same attributes: a missing location and an empty one count as equal. */
function recordKey(record: BottleExportRecord): string {
  return JSON.stringify({ ...record, location: record.location ?? '' });
}

/**
 * The row cut into rows of `MAX_BOTTLE_QUANTITY` bottles at most, to put in its place: 60 bottles
 * give 50 then 10. Bound the quantity first: the number of rows follows it.
 */
export function splitRow<Row extends { quantity: number }>(row: Row): Row[] {
  const rows: Row[] = [];
  for (let left = row.quantity; left > 0; left -= MAX_BOTTLE_QUANTITY) {
    rows.push({ ...row, quantity: Math.min(left, MAX_BOTTLE_QUANTITY) });
  }
  return rows;
}

/**
 * Bytes of the JSON list of the rows `splitRow` makes of `rows` (one at least), without making
 * them. Exact, escapes and digits of the quantities included: a row is weighed as it is written,
 * once for its full rows and once for the last one. Bound the quantities first, as for `splitRow`.
 */
export function splitRowsBytes(rows: { quantity: number }[]): number {
  let bytes = '['.length;
  for (const row of rows) {
    // A comma or the closing bracket follows each row
    const bytesOf = (quantity: number) =>
      Buffer.byteLength(JSON.stringify({ ...row, quantity })) + ','.length;
    const fullRows = Math.floor(row.quantity / MAX_BOTTLE_QUANTITY);
    const rest = row.quantity % MAX_BOTTLE_QUANTITY;
    if (fullRows > 0) bytes += fullRows * bytesOf(MAX_BOTTLE_QUANTITY);
    if (rest > 0) bytes += bytesOf(rest);
  }
  return bytes;
}

/** Turns the bottles of an export into its rows. */
export type ToRows = (bottles: BottleWithCategory[]) => BottleExportRecord[];

/**
 * The rows of each set of identical bottles, wherever they are in the list, one after the other
 * where the set starts.
 */
const aggregateBottles: ToRows = (bottles) => {
  const rows = new Map<string, BottleExportRecord>();
  for (const record of bottles.map(toRecord)) {
    const key = recordKey(record);
    const existing = rows.get(key);
    if (existing) existing.quantity += 1;
    else rows.set(key, record);
  }
  return Array.from(rows.values()).flatMap(splitRow);
};

/**
 * One row per run of identical bottles: read row by row, the file gives the bottles in their
 * order. A run past the quantity of one row goes on in another.
 */
export const groupNeighbours: ToRows = (bottles) => {
  const rows: BottleExportRecord[] = [];
  let last: { key: string; row: BottleExportRecord } | undefined;
  for (const record of bottles.map(toRecord)) {
    const key = recordKey(record);
    if (last?.key === key && last.row.quantity < MAX_BOTTLE_QUANTITY) {
      last.row.quantity += 1;
    } else {
      rows.push(record);
      last = { key, row: record };
    }
  }
  return rows;
};

function collectCategories(bottles: BottleWithCategory[]): CategoryExportRecord[] {
  const seen = new Map<string, CategoryExportRecord>();
  for (const b of bottles) {
    if (seen.has(b.category.name)) continue;
    seen.set(b.category.name, {
      name: b.category.name,
      type: b.category.type,
      desiredStock: b.category.desiredStock,
      minimumPercent: b.category.minimumPercent,
      nameTranslations: parseTranslations(b.category.nameTranslations),
    });
  }
  return Array.from(seen.values());
}

export function buildExportPayload(
  bottles: BottleWithCategory[],
  toRows: ToRows = aggregateBottles,
): BottlesExportPayload {
  return {
    version: BOTTLE_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    categories: collectCategories(bottles),
    bottles: toRows(bottles),
  };
}

const CSV_COLUMNS = [
  'name',
  'categoryName',
  'categoryType',
  'capacityMl',
  'quantity',
  'remainingPercent',
  'alcoholPercentage',
  'purchasePrice',
  'location',
  'openedAt',
  'isApero',
  'isDigestif',
] as const;

/** Byte order mark: without it, Excel reads a UTF-8 file as Windows-1252 and breaks the accents. */
export const UTF8_BOM = '\uFEFF';

const FORMULA_GUARD = "'";
// A spreadsheet runs a cell that starts with =, +, -, @, a tab or a carriage return as a
// formula (CSV injection). Text that already starts with guards before such a character is
// guarded too: otherwise the import would take its own apostrophe for the export's guard.
const NEEDS_GUARD = /^'*[=+\-@\t\r]/;

/** Prefixes text that a spreadsheet would run as a formula, so that it shows as text. */
export function protectFormula(text: string): string {
  return NEEDS_GUARD.test(text) ? FORMULA_GUARD + text : text;
}

/** Undoes `protectFormula`, so that an exported CSV imports back unchanged. */
export function unprotectFormula(text: string): string {
  const isGuarded = text.startsWith(FORMULA_GUARD) && NEEDS_GUARD.test(text.slice(1));
  return isGuarded ? text.slice(1) : text;
}

function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  // A negative number is a number, not a formula: only text is guarded
  const str = typeof value === 'number' ? String(value) : protectFormula(String(value));
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvPayload(
  bottles: BottleWithCategory[],
  toRows: ToRows = aggregateBottles,
): string {
  const records = toRows(bottles);
  // Build a lookup of categoryName -> type
  const typeByCategoryName = new Map<string, string>();
  for (const b of bottles) {
    if (!typeByCategoryName.has(b.category.name)) {
      typeByCategoryName.set(b.category.name, b.category.type);
    }
  }

  const rows: string[] = [CSV_COLUMNS.join(',')];
  for (const r of records) {
    rows.push(
      [
        escapeCsvField(r.name),
        escapeCsvField(r.categoryName),
        escapeCsvField(typeByCategoryName.get(r.categoryName) ?? ''),
        escapeCsvField(r.capacityMl),
        escapeCsvField(r.quantity),
        escapeCsvField(r.remainingPercent),
        escapeCsvField(r.alcoholPercentage),
        escapeCsvField(r.purchasePrice),
        escapeCsvField(r.location),
        escapeCsvField(r.openedAt),
        escapeCsvField(r.isApero),
        escapeCsvField(r.isDigestif),
      ].join(','),
    );
  }
  return UTF8_BOM + rows.join('\n') + '\n';
}
