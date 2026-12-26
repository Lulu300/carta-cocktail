/** A bottle as an export file or a row of the bottles page tells it. */
export interface ListedBottle {
  name: string;
  remainingPercent: number;
}

interface FileRow extends ListedBottle {
  categoryName: string;
  quantity: number;
}

/**
 * The records of a CSV file, by column name. Read here and not with the import of the app, which
 * could share a mistake with its export.
 */
function readCsv(text: string): Record<string, string>[] {
  const records: string[][] = [[]];
  // A cell, quoted or not, then what ends it
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\n]*))(,|\n|$)/g)) {
    records.at(-1)!.push(quoted?.replaceAll('""', '"') ?? plain ?? '');
    if (end === '\n') records.push([]);
    if (end === '') break;
  }
  const [columns = [], ...rows] = records.filter((record) => record.some((cell) => cell !== ''));
  return rows.map((row) => Object.fromEntries(columns.map((name, i) => [name, row[i] ?? ''])));
}

function readRows(file: Buffer, format: 'JSON' | 'CSV'): FileRow[] {
  const text = file.toString('utf8');
  if (format === 'JSON') return (JSON.parse(text) as { bottles: FileRow[] }).bottles;
  return readCsv(text.replace(/^\uFEFF/, '')).map((row) => ({
    name: row.name!,
    categoryName: row.categoryName!,
    remainingPercent: Number(row.remainingPercent),
    quantity: Number(row.quantity),
  }));
}

/** Every bottle of an export, one by one in the order of the file, and the categories it names. */
export function readBottleFile(file: Buffer, format: 'JSON' | 'CSV') {
  const rows = readRows(file, format);
  return {
    categories: [...new Set(rows.map(({ categoryName }) => categoryName))],
    bottles: rows.flatMap(({ name, remainingPercent, quantity }) =>
      Array.from({ length: quantity }, (): ListedBottle => ({ name, remainingPercent })),
    ),
  };
}
