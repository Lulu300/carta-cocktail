import { downloadBlob } from './downloadBlob';

/** Columns the bottle import reads. `name` and `capacityMl` are the only ones a CSV must have. */
export const BOTTLE_IMPORT_COLUMNS = [
  { name: 'name', required: true },
  { name: 'capacityMl', required: true },
  { name: 'categoryName', required: false },
  { name: 'categoryType', required: false },
  { name: 'quantity', required: false },
  { name: 'remainingPercent', required: false },
  { name: 'alcoholPercentage', required: false },
  { name: 'purchasePrice', required: false },
  { name: 'location', required: false },
  { name: 'openedAt', required: false },
  { name: 'isApero', required: false },
  { name: 'isDigestif', required: false },
] as const;

// One example row, with a date in the ISO format that every language reads
const EXAMPLE_ROW: Record<(typeof BOTTLE_IMPORT_COLUMNS)[number]['name'], string> = {
  name: 'Gin Example',
  capacityMl: '700',
  categoryName: 'Gin',
  categoryType: 'SPIRIT',
  quantity: '1',
  remainingPercent: '100',
  alcoholPercentage: '40',
  purchasePrice: '25.90',
  location: 'Back bar',
  openedAt: '2026-01-15',
  isApero: 'no',
  isDigestif: 'no',
};

export const BOTTLE_IMPORT_TEMPLATE_FILENAME = 'carta-bottles-template.csv';

/** A CSV the import reads as it is: the header and one example row to replace. */
export function bottleImportTemplate(): string {
  const names = BOTTLE_IMPORT_COLUMNS.map(({ name }) => name);
  return `${names.join(',')}\n${names.map((name) => EXAMPLE_ROW[name]).join(',')}\n`;
}

export function downloadBottleImportTemplate(): void {
  downloadBlob(
    new Blob([bottleImportTemplate()], { type: 'text/csv;charset=utf-8' }),
    BOTTLE_IMPORT_TEMPLATE_FILENAME,
  );
}
