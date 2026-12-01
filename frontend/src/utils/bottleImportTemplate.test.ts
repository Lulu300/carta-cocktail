import { describe, it, expect, vi } from 'vitest';
import {
  BOTTLE_IMPORT_COLUMNS,
  BOTTLE_IMPORT_TEMPLATE_FILENAME,
  bottleImportTemplate,
  downloadBottleImportTemplate,
} from './bottleImportTemplate';
import { downloadBlob } from './downloadBlob';

vi.mock('./downloadBlob', () => ({ downloadBlob: vi.fn() }));

describe('bottleImportTemplate', () => {
  it('has a header with every column and one example row of the same width', () => {
    const [header = '', example = '', end] = bottleImportTemplate().split('\n');

    expect(header.split(',')).toEqual(BOTTLE_IMPORT_COLUMNS.map(({ name }) => name));
    expect(example.split(',')).toHaveLength(BOTTLE_IMPORT_COLUMNS.length);
    expect(end).toBe('');
  });

  it('marks the two columns a CSV must have as required', () => {
    const required = BOTTLE_IMPORT_COLUMNS.filter((column) => column.required);

    expect(required.map(({ name }) => name)).toEqual(['name', 'capacityMl']);
  });

  it('downloads the template as a CSV file', async () => {
    downloadBottleImportTemplate();

    const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0]!;
    expect(filename).toBe(BOTTLE_IMPORT_TEMPLATE_FILENAME);
    expect(blob.type).toBe('text/csv;charset=utf-8');
    expect(await blob.text()).toBe(bottleImportTemplate());
  });
});
