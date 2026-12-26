import { describe, it, expect } from 'vitest';
import AdmZip from 'adm-zip';
import {
  decodeCsvBytes,
  ImportParseError,
  type ImportRowError,
  MAX_ZIP_ENTRY_BYTES,
  parseCsvBottles,
  parseImportFile,
  parseJsonBottles,
  parseZipBottles,
  stripBom,
} from './bottlesImport';
import {
  MAX_IMPORT_BOTTLES,
  MAX_IMPORT_CONFIRM_BYTES,
  MAX_IMPORT_ROWS,
} from '../validation/bottleImport';
import { PayloadTooLargeError } from '../errors';
import { windows1252Bytes } from '../test/windows1252';

const BOM = '\uFEFF';
const HEADER =
  'name,categoryName,categoryType,capacityMl,quantity,remainingPercent,alcoholPercentage,purchasePrice,location,openedAt,isApero,isDigestif';

function csvOf(...rows: string[]): string {
  return [HEADER, ...rows].join('\n');
}

function jsonBottle(fields: Record<string, unknown> = {}) {
  return { name: 'Havana', categoryName: 'Rhum', capacityMl: 700, ...fields };
}

/** The errors without what they say about the value (rowName, value, bounds): tested on their own. */
function located(errors: ImportRowError[]) {
  return errors.map((error) => {
    const { source, line, field, column, code } = error;
    return { source, line, field, code, ...(column === undefined ? {} : { column }) };
  });
}

function parseError(parse: () => unknown): ImportParseError {
  try {
    parse();
  } catch (err) {
    if (err instanceof ImportParseError) return err;
    throw err;
  }
  throw new Error('expected an ImportParseError');
}

describe('decodeCsvBytes', () => {
  const ACCENTS = 'é è à œ €';

  it('reads a Windows-1252 file, whose accents are not valid UTF-8', () => {
    expect(decodeCsvBytes(windows1252Bytes(ACCENTS))).toBe(ACCENTS);
  });

  it('reads a UTF-8 file as UTF-8, although its bytes are also valid Windows-1252', () => {
    // As Windows-1252, the UTF-8 bytes of "é" (C3 A9) would read "Ã©"
    expect(decodeCsvBytes(Buffer.from(ACCENTS))).toBe(ACCENTS);
    expect(decodeCsvBytes(Buffer.from(BOM + ACCENTS))).toBe(BOM + ACCENTS);
  });

  it('keeps reading a file with a UTF-8 BOM as UTF-8, even with a byte that is not UTF-8', () => {
    const file = Buffer.concat([Buffer.from(`${BOM}Caf`), windows1252Bytes('é')]);
    expect(decodeCsvBytes(file)).toBe(`${BOM}Caf\uFFFD`);
  });
});

describe('stripBom', () => {
  it('removes a leading byte order mark only', () => {
    expect(stripBom(`${BOM}name`)).toBe('name');
    expect(stripBom('name')).toBe('name');
  });
});

describe('parseCsvBottles', () => {
  it('reads a CSV saved by Excel: BOM, semicolons and decimal commas', () => {
    const csv =
      `${BOM}name;categoryName;capacityMl;alcoholPercentage;purchasePrice;isApero\r\n` +
      'Havana 7;Rhum;700;40,5;25,90;VRAI\r\n';

    const payload = parseCsvBottles(csv, 'en');

    expect(located(payload.errors)).toEqual([]);
    expect(payload.bottles).toEqual([
      expect.objectContaining({
        name: 'Havana 7',
        capacityMl: 700,
        alcoholPercentage: 40.5,
        purchasePrice: 25.9,
        isApero: true,
      }),
    ]);
  });

  describe('numbers displayed with their unit', () => {
    const NBSP = ' ';
    const NARROW_NBSP = ' ';
    const UNIT_HEADER = 'name;capacityMl;remainingPercent;alcoholPercentage;purchasePrice';

    function unitRow(cells: string): ReturnType<typeof parseCsvBottles> {
      return parseCsvBottles(`${UNIT_HEADER}\nHavana;${cells}`, 'fr');
    }

    it('reads the cells Excel in French writes for currency, percent and ml formats', () => {
      const payload = unitRow(
        `700${NBSP}ml;75${NBSP}%;40,5${NARROW_NBSP}%;1${NARROW_NBSP}234,50${NBSP}€`,
      );

      expect(located(payload.errors)).toEqual([]);
      expect(payload.bottles[0]).toMatchObject({
        capacityMl: 700,
        remainingPercent: 75,
        alcoholPercentage: 40.5,
        purchasePrice: 1234.5,
      });
    });

    it('reads a unit without a space, in any case, and plain spaces', () => {
      const payload = unitRow('1 000 ML;75%;40 %;25.90€');

      expect(located(payload.errors)).toEqual([]);
      expect(payload.bottles[0]).toMatchObject({
        capacityMl: 1000,
        remainingPercent: 75,
        alcoholPercentage: 40,
        purchasePrice: 25.9,
      });
    });

    it.each(['€25.00', '€ 25.00', `€${NBSP}25,00`])(
      'reads the euro sign Excel in English writes first: %s',
      (price) => {
        const payload = unitRow(`700;;;${price}`);

        expect(located(payload.errors)).toEqual([]);
        expect(payload.bottles[0].purchasePrice).toBe(25);
      },
    );

    it.each([
      ['another unit of volume', '70 cl;;;', 'capacityMl'],
      [
        'English thousands separators after a leading euro sign',
        '700;;;€1,234.50',
        'purchasePrice',
      ],
      ['a euro sign on both sides', '700;;;€25 €', 'purchasePrice'],
      ['a leading percent sign', '700;;%40;', 'alcoholPercentage'],
      ['a percent in the price column', '700;;;40 %', 'purchasePrice'],
      ['a currency in a percent column', '700;;25 €;', 'alcoholPercentage'],
      ['a unit without a number', '700;;;€', 'purchasePrice'],
      ['spaces that do not group thousands', '7 00;;;', 'capacityMl'],
      ['a space inside a decimal', '700;;;25, 90', 'purchasePrice'],
    ])('leaves out a row with %s', (_label, cells, field) => {
      const payload = unitRow(cells);

      expect(payload.bottles).toEqual([]);
      expect(located(payload.errors)).toEqual([
        { source: 'bottles', line: 2, field, code: 'invalidNumber' },
      ]);
    });
  });

  it('keeps a semicolon inside a quoted field', () => {
    const payload = parseCsvBottles(
      'name;capacityMl;location\n"Gin; London Dry";700;"Bar; top shelf"',
      'en',
    );
    expect(payload.bottles[0]).toMatchObject({
      name: 'Gin; London Dry',
      location: 'Bar; top shelf',
    });
  });

  it('keeps the comma separator when the header has more commas than semicolons', () => {
    const payload = parseCsvBottles('name,capacityMl,location\nGin,700,Bar; top shelf', 'en');
    expect(payload.bottles[0]).toMatchObject({ name: 'Gin', location: 'Bar; top shelf' });
  });

  it('removes the apostrophe the export puts before a formula', () => {
    const payload = parseCsvBottles(
      csvOf("'=1+1,Rhum,SPIRIT,700,1,100,,,'@cellar,,false,false"),
      'en',
    );
    expect(payload.bottles[0]).toMatchObject({ name: '=1+1', location: '@cellar' });
  });

  it('derives the categories of the kept rows, with their type', () => {
    const payload = parseCsvBottles(
      csvOf(
        'Havana,Rhum,SPIRIT,700,1,,,,,,,',
        'Monin,Sirop,SYRUP,700,1,,,,,,,',
        'Bad,Ignored,SPIRIT,,1,,,,,,,',
      ),
      'en',
    );
    expect(payload.categories.map((c) => [c.name, c.type])).toEqual([
      ['Rhum', 'SPIRIT'],
      ['Sirop', 'SYRUP'],
    ]);
  });

  it('skips the rows a spreadsheet leaves with empty cells only', () => {
    const payload = parseCsvBottles(
      csvOf('Havana,Rhum,SPIRIT,700,1,,,,,,,', ',,,,,,,,,,,', ' , ,'),
      'en',
    );
    expect(payload.bottles).toHaveLength(1);
    expect(located(payload.errors)).toEqual([]);
  });

  it('reads at least one bottle per row, and whole bottles only', () => {
    const rows = ['0', '-3', '0.5', '2.9', ''].map((n) => `A,Rhum,,700,${n},,,,,,,`);
    const payload = parseCsvBottles(csvOf(...rows), 'en');
    expect(payload.bottles.map((b) => b.quantity)).toEqual([1, 1, 1, 2, 1]);
  });

  it('reads a row of more than 50 bottles as rows of 50 at most, in its place', () => {
    const payload = parseCsvBottles(
      csvOf(
        'A,Rhum,,700,50,,,,,,,',
        'B,Rhum,,700,60,,,,,,,',
        'C,Rhum,,700,100.9,,,,,,,',
        'D,Rhum,,700,1,,,,,,,',
      ),
      'en',
    );
    expect(payload.bottles.map((b) => [b.name, b.quantity])).toEqual([
      ['A', 50],
      ['B', 50],
      ['B', 10],
      ['C', 50],
      ['C', 50],
      ['D', 1],
    ]);
  });

  it.each([
    ['name', ',Rhum,SPIRIT,700,1,,,,,,,', 'required'],
    ['capacityMl', 'Havana,Rhum,SPIRIT,,1,,,,,,,', 'required'],
    ['capacityMl', 'Havana,Rhum,SPIRIT,0,1,,,,,,,', 'outOfRange'],
    ['capacityMl', 'Havana,Rhum,SPIRIT,70cl,1,,,,,,,', 'invalidNumber'],
    ['capacityMl', 'Havana,Rhum,SPIRIT,700.5,1,,,,,,,', 'invalidNumber'],
    ['quantity', 'Havana,Rhum,SPIRIT,700,many,,,,,,,', 'invalidNumber'],
    ['remainingPercent', 'Havana,Rhum,SPIRIT,700,1,150,,,,,,', 'outOfRange'],
    ['remainingPercent', 'Havana,Rhum,SPIRIT,700,1,-1,,,,,,', 'outOfRange'],
    ['alcoholPercentage', 'Havana,Rhum,SPIRIT,700,1,,101,,,,,', 'outOfRange'],
    ['purchasePrice', 'Havana,Rhum,SPIRIT,700,1,,,-3,,,,', 'outOfRange'],
    ['openedAt', 'Havana,Rhum,SPIRIT,700,1,,,,,abc,,', 'invalidDate'],
  ])('leaves out a row whose %s is invalid (%s)', (field, row, code) => {
    const payload = parseCsvBottles(csvOf('Valid,Rhum,SPIRIT,700,1,,,,,,,', row), 'en');

    expect(payload.bottles.map((b) => b.name)).toEqual(['Valid']);
    expect(located(payload.errors)).toEqual([{ source: 'bottles', line: 3, field, code }]);
  });

  it('keeps a Windows line break inside a quoted field', () => {
    const payload = parseCsvBottles(
      'name,capacityMl,location\r\nGin,700,"Shelf\r\nleft"\r\nRum,700,\r\n',
      'en',
    );
    expect(payload.bottles.map((b) => b.location)).toEqual(['Shelf\r\nleft', null]);
  });

  it('reports the file line of a row after a multi-line quoted field', () => {
    const payload = parseCsvBottles(
      csvOf('"Two\nlines",Rhum,,700,1,,,,,,,', '', 'Bad,Rhum,,,1,,,,,,,'),
      'en',
    );
    expect(located(payload.errors)).toEqual([
      { source: 'bottles', line: 5, field: 'capacityMl', code: 'required' },
    ]);
  });

  describe('line breaks in single-line columns', () => {
    const lineBreak = (line: number, field: string) => ({
      source: 'bottles',
      line,
      field,
      code: 'lineBreak',
    });

    it('keeps the values and warns on the line each record starts on', () => {
      const payload = parseCsvBottles(
        csvOf(
          'Plain,Rhum,,700,1,,,,,,,',
          '"Gin\nOld Tom","Gin\r\nLondon","SPIRIT\nX",700,1,,,,"Shelf\r\nleft",,,',
          'Vodka,Vodka,,700,1,,,,"Bar\rtop",,,',
        ),
        'en',
      );

      expect(payload.bottles.map((b) => [b.name, b.categoryName, b.location])).toEqual([
        ['Plain', 'Rhum', null],
        ['Gin\nOld Tom', 'Gin\r\nLondon', 'Shelf\r\nleft'],
        ['Vodka', 'Vodka', 'Bar\rtop'],
      ]);
      expect(payload.categories.map((c) => c.type)).toEqual(['SPIRIT', 'SPIRIT\nX', 'SPIRIT']);
      expect(located(payload.errors)).toEqual([]);
      expect(payload.warnings).toEqual([
        lineBreak(3, 'name'),
        lineBreak(3, 'categoryName'),
        lineBreak(3, 'location'),
        lineBreak(3, 'categoryType'),
        lineBreak(8, 'location'),
      ]);
    });

    // The last case of lines swallowed by a quote (C-36): valid CSV, read as one quoted cell
    it('warns about a quote closed lines later, which merges the lines between into one name', () => {
      const payload = parseCsvBottles(
        'name,capacityMl\n"Bourbon,700\nB,700\nC 3",700\nD,700',
        'en',
      );

      expect(payload.bottles.map((b) => b.name)).toEqual(['Bourbon,700\nB,700\nC 3', 'D']);
      expect(payload.warnings).toEqual([lineBreak(2, 'name')]);
    });

    it('does not warn about a line break the cell trims, nor about the columns that are not text', () => {
      const payload = parseCsvBottles(
        'name,capacityMl,isApero,location\n"Gin\n",700,"true\n","\r\nBar"',
        'en',
      );

      expect(payload.bottles.map((b) => [b.name, b.location])).toEqual([['Gin', 'Bar']]);
      expect(payload.warnings).toEqual([]);
    });

    it('does not warn about a row left out of the import', () => {
      const payload = parseCsvBottles('name,capacityMl\n"Gin\nOld Tom",\nRum,700', 'en');

      expect(located(payload.errors)).toEqual([
        { source: 'bottles', line: 2, field: 'capacityMl', code: 'required' },
      ]);
      expect(payload.warnings).toEqual([]);
    });
  });

  describe('quotes a hand-written file misplaces', () => {
    const malformed = (line: number, field: string) => ({
      source: 'bottles',
      line,
      field,
      code: 'malformedQuotes',
    });

    it.each([
      [',', '\n', ''],
      [';', '\r\n', BOM],
    ])(
      'reads a quote inside a cell as text, with "%s" and the next lines too',
      (separator, newline, bom) => {
        const csv =
          bom +
          [
            ['name', 'capacityMl', 'location'],
            ['Bourbon 12" edition', '700', 'Cellar'],
            ['Gin', '700', 'Bar'],
            ['Rum', '70cl', 'Bar'],
            ['Vodka', '500', 'Shelf 3"'],
            ['Tequila', '700', ''],
          ]
            .map((cells) => cells.join(separator))
            .join(newline);

        const payload = parseCsvBottles(csv, 'en');

        expect(payload.bottles.map((b) => [b.name, b.location])).toEqual([
          ['Bourbon 12" edition', 'Cellar'],
          ['Gin', 'Bar'],
          ['Vodka', 'Shelf 3"'],
          ['Tequila', null],
        ]);
        expect(located(payload.errors)).toEqual([
          { source: 'bottles', line: 4, field: 'capacityMl', code: 'invalidNumber' },
        ]);
      },
    );

    it('reads every line between two quotes inside cells', () => {
      const payload = parseCsvBottles(
        'name,capacityMl\nA 1" x,700\nB,700\nC,700\nD 2" y,700\nE,700',
        'en',
      );
      expect(payload.bottles.map((b) => b.name)).toEqual(['A 1" x', 'B', 'C', 'D 2" y', 'E']);
    });

    it.each([
      ['at the start of a line', '"Bourbon,700,Bar', 'name'],
      ['at the end of a line', 'Bourbon,700,"', 'location'],
    ])('reports a quote %s never closed, and reads the lines after it', (_label, row, field) => {
      const payload = parseCsvBottles(`name,capacityMl,location\n${row}\nBad,,\nRum,700,Bar`, 'en');

      expect(payload.bottles.map((b) => b.name)).toEqual(['Rum']);
      expect(located(payload.errors)).toEqual([
        malformed(2, field),
        { source: 'bottles', line: 3, field: 'capacityMl', code: 'required' },
      ]);
    });

    it('reports text after a closing quote, and reads the lines it would swallow', () => {
      const payload = parseCsvBottles(
        'name,capacityMl\n"Special" Reserve,700\n"Bourbon,700\nGin,700\nRum 3" x,700',
        'en',
      );

      expect(payload.bottles.map((b) => b.name)).toEqual(['Gin', 'Rum 3" x']);
      expect(located(payload.errors)).toEqual([malformed(2, 'name'), malformed(3, 'name')]);
    });

    it('accepts spaces between a closing quote and the separator', () => {
      const payload = parseCsvBottles('name,capacityMl\n"Gin" \t,"700"  \n"Rum",700', 'en');
      expect(payload.bottles.map((b) => [b.name, b.capacityMl])).toEqual([
        ['Gin', 700],
        ['Rum', 700],
      ]);
    });

    it('locates a malformed cell past the last named column by its number', () => {
      const payload = parseCsvBottles(
        'name,capacityMl,\nGin,700,"note\nRum,700,,"x\nVodka,700',
        'en',
      );

      expect(payload.bottles.map((b) => b.name)).toEqual(['Vodka']);
      expect(located(payload.errors)).toEqual([
        { ...malformed(2, ''), column: 3 },
        { ...malformed(3, ''), column: 4 },
      ]);
    });

    it('lists the errors in the order of the file lines', () => {
      const payload = parseCsvBottles('name,capacityMl\nBad,\n"Gin" x,700', 'en');
      expect(payload.errors.map((e) => e.line)).toEqual([2, 3]);
    });

    it('finds the semicolons of a header after a quote inside a column name', () => {
      const payload = parseCsvBottles('owner"s note;name;capacityMl\nmine;Gin;700', 'en');
      expect(payload.bottles.map((b) => b.name)).toEqual(['Gin']);
    });

    it('counts no separator inside a quoted column name, escaped quotes included', () => {
      const payload = parseCsvBottles(
        '"note ""a, b, c, d""";name;"capacityMl"\nmine;Gin;700',
        'en',
      );
      expect(payload.bottles.map((b) => b.name)).toEqual(['Gin']);
    });

    it('finds the separator on the first line that is not blank', () => {
      const payload = parseCsvBottles('\n \r\nname;capacityMl\nGin;700', 'en');
      expect(payload.bottles.map((b) => [b.name, b.capacityMl])).toEqual([['Gin', 700]]);
    });

    it('refuses a file whose header has a misplaced quote', () => {
      expect(parseError(() => parseCsvBottles('\n"name,capacityMl\nGin,700', 'en'))).toMatchObject({
        code: 'malformedHeader',
        params: { file: 'bottles.csv' },
      });
    });
  });

  it('refuses a file without a capacityMl column', () => {
    expect(parseError(() => parseCsvBottles('name\nHavana', 'en'))).toMatchObject({
      code: 'missingColumn',
      params: { column: 'capacityMl' },
    });
  });

  it('reads an empty file as an empty import', () => {
    expect(parseCsvBottles(BOM, 'en')).toEqual({
      version: 1,
      categories: [],
      bottles: [],
      errors: [],
      warnings: [],
    });
  });

  it(`accepts ${MAX_IMPORT_ROWS} rows and refuses one more`, () => {
    const rows = Array.from(
      { length: MAX_IMPORT_ROWS },
      (_, i) => `Bottle ${i},Rhum,,700,1,,,,,,,`,
    );
    expect(parseCsvBottles(csvOf(...rows), 'en').bottles).toHaveLength(MAX_IMPORT_ROWS);

    const error = parseError(() =>
      parseCsvBottles(csvOf(...rows, 'One more,Rhum,,700,1,,,,,,,'), 'en'),
    );
    expect(error).toMatchObject({ code: 'tooManyRows', params: { max: MAX_IMPORT_ROWS } });
  });

  it('refuses rows that would create more than 2,000 bottles', () => {
    const rows = Array.from({ length: 41 }, (_, i) => `Bottle ${i},Rhum,,700,50,,,,,,,`);
    expect(parseError(() => parseCsvBottles(csvOf(...rows), 'en')).code).toBe('tooManyBottles');
  });

  it('counts the bottles of the rows kept as the file gives them, not those of a row left out', () => {
    const full = 'A,Rhum,,700,2000,,,,,,,';
    const parse = (row: string) => parseCsvBottles(csvOf(full, row), 'en');

    expect(parseError(() => parse('B,Rhum,,700,1,,,,,,,'))).toMatchObject({
      code: 'tooManyBottles',
      params: { max: MAX_IMPORT_BOTTLES },
    });
    // Read as 50, the 60 of each row would pass: 34 rows hold 2,040 bottles
    const groups = Array.from({ length: 34 }, () => 'A,Rhum,,700,60,,,,,,,');
    expect(parseError(() => parseCsvBottles(csvOf(...groups), 'en')).code).toBe('tooManyBottles');
    // No capacity: the row creates nothing
    const { bottles, errors } = parse('B,Rhum,,,3000,,,,,,,');
    expect(bottles).toHaveLength(40);
    expect(located(errors)).toEqual([
      { source: 'bottles', line: 3, field: 'capacityMl', code: 'required' },
    ]);
  });
});

describe('the weight of the rows the confirmation gets back', () => {
  const parse = (bottles: object[]) => parseJsonBottles({ version: 1, bottles }, 'en');

  // 51 and 101 end with a row whose quantity has fewer digits than the row of the file
  it.each([50, 51, 60, 101])(
    'accepts rows that weigh the limit, cut from %i bottles, and refuses one byte more',
    (quantity) => {
      const rowCount = Math.ceil(quantity / 50);
      const location = 'x'.repeat(Math.floor(MAX_IMPORT_CONFIRM_BYTES / rowCount) - 1000);
      // The second row takes up what the copies of the first text cannot
      const cut = (padding: number) =>
        parse([jsonBottle({ location, quantity }), jsonBottle({ location: 'x'.repeat(padding) })])
          .bottles;
      const weightOf = (bottles: object[]) => Buffer.byteLength(JSON.stringify(bottles));
      const padding = 1 + MAX_IMPORT_CONFIRM_BYTES - weightOf(cut(1));

      expect(weightOf(cut(padding))).toBe(MAX_IMPORT_CONFIRM_BYTES);
      expect(() => cut(padding + 1)).toThrow(PayloadTooLargeError);
    },
  );

  it('weighs every row of the group, not the row of the file', () => {
    const location = 'x'.repeat(MAX_IMPORT_CONFIRM_BYTES / 2);

    expect(parse([jsonBottle({ location, quantity: 50 })]).bottles).toHaveLength(1);
    expect(() => parse([jsonBottle({ location, quantity: 51 })])).toThrow(PayloadTooLargeError);
    expect(parse([jsonBottle({ location: 'Bar', quantity: 2000 })]).bottles).toHaveLength(40);
  });

  it('checks the number of bottles first, and leaves out the invalid rows', () => {
    const location = 'x'.repeat(MAX_IMPORT_CONFIRM_BYTES);

    expect(parseError(() => parse([jsonBottle({ location, quantity: 2001 })])).code).toBe(
      'tooManyBottles',
    );
    expect(parse([jsonBottle({ location, capacityMl: 0 }), jsonBottle()]).bottles).toHaveLength(1);
  });
});

describe('opening dates', () => {
  const datedRow = (openedAt: string) => csvOf(`Havana,Rhum,SPIRIT,700,1,,,,,${openedAt},,`);

  it.each([
    ['fr', '2024-03-12'],
    ['en', '2024-12-03'],
  ])('reads 12/03/2024 in the order of %s and sends it on as %s', (language, expected) => {
    const payload = parseCsvBottles(datedRow('12/03/2024'), language);
    expect(located(payload.errors)).toEqual([]);
    expect(payload.bottles[0].openedAt).toBe(expected);
  });

  it.each(['fr', 'en'])('keeps the ISO timestamp of an export as written in %s', (language) => {
    const payload = parseCsvBottles(datedRow('2024-03-12T00:00:00.000Z'), language);
    expect(payload.bottles[0].openedAt).toBe('2024-03-12T00:00:00.000Z');
  });

  it.each(['fr', 'en'])(
    'leaves out the rows with an unreadable date in %s and lists them',
    (language) => {
      const csv = csvOf(
        'Havana,Rhum,SPIRIT,700,1,,,,,31/02/2024,,',
        'Diplomatico,Rhum,SPIRIT,700,1,,,,,2024,,',
        'Bumbu,Rhum,SPIRIT,700,1,,,,,March 2024,,',
        'Plantation,Rhum,SPIRIT,700,1,,,,,12-03-24,,',
        'Kept,Rhum,SPIRIT,700,1,,,,,2024-03-12,,',
      );
      const payload = parseCsvBottles(csv, language);
      expect(payload.bottles.map((b) => b.name)).toEqual(['Kept']);
      expect(located(payload.errors)).toEqual(
        [2, 3, 4, 5].map((line) => ({
          source: 'bottles',
          line,
          field: 'openedAt',
          code: 'invalidDate',
        })),
      );
    },
  );

  it('reads a JSON date in the language too', () => {
    const payload = parseJsonBottles(
      { version: 1, bottles: [jsonBottle({ openedAt: '25/03/2024' })] },
      'fr',
    );
    expect(payload.bottles[0].openedAt).toBe('2024-03-25');
  });
});

describe('parseJsonBottles', () => {
  it('reads typed values, numbers given as text and booleans given as text', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        bottles: [
          jsonBottle({
            capacityMl: '750',
            isApero: 'false',
            isDigestif: 1,
            location: '',
            quantity: 3,
          }),
        ],
      },
      'en',
    );
    expect(payload.bottles[0]).toEqual({
      name: 'Havana',
      categoryName: 'Rhum',
      capacityMl: 750,
      remainingPercent: 100,
      alcoholPercentage: null,
      purchasePrice: null,
      location: null,
      openedAt: null,
      isApero: false,
      isDigestif: true,
      quantity: 3,
    });
  });

  it('reads numbers given as text with their unit as a CSV cell, and refuses another unit', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        categories: [{ name: 'Rhum', minimumPercent: '25 %' }],
        bottles: [
          jsonBottle({ capacityMl: '700 ml', alcoholPercentage: '40 %', purchasePrice: '25,90 €' }),
          jsonBottle({ capacityMl: '70 cl' }),
        ],
      },
      'en',
    );

    expect(payload.categories[0].minimumPercent).toBe(25);
    expect(payload.bottles).toEqual([
      expect.objectContaining({
        capacityMl: 700,
        alcoholPercentage: 40,
        purchasePrice: 25.9,
      }),
    ]);
    expect(located(payload.errors)).toEqual([
      { source: 'bottles', line: 2, field: 'capacityMl', code: 'invalidNumber' },
    ]);
  });

  it('numbers the rows from 1 in errors', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        bottles: [
          jsonBottle(),
          jsonBottle({ remainingPercent: 150 }),
          jsonBottle({ openedAt: 12 }),
          'not a bottle',
        ],
      },
      'en',
    );
    expect(payload.bottles).toHaveLength(1);
    expect(located(payload.errors)).toEqual([
      { source: 'bottles', line: 2, field: 'remainingPercent', code: 'outOfRange' },
      { source: 'bottles', line: 3, field: 'openedAt', code: 'invalidDate' },
      { source: 'bottles', line: 4, field: 'name', code: 'required' },
      { source: 'bottles', line: 4, field: 'capacityMl', code: 'required' },
    ]);
  });

  describe('what an error says about the value', () => {
    it('reports every error of a row, with the row name, the value read and the bound passed', () => {
      const payload = parseCsvBottles(
        csvOf('Hendricks,Gin,SPIRIT,sept-cents,1,150,,,,not a date,,'),
        'en',
      );

      expect(payload.bottles).toEqual([]);
      expect(payload.errors).toEqual([
        {
          source: 'bottles',
          line: 2,
          field: 'capacityMl',
          code: 'invalidNumber',
          rowName: 'Hendricks',
          value: 'sept-cents',
        },
        {
          source: 'bottles',
          line: 2,
          field: 'remainingPercent',
          code: 'outOfRange',
          rowName: 'Hendricks',
          value: '150',
          max: 100,
        },
        {
          source: 'bottles',
          line: 2,
          field: 'openedAt',
          code: 'invalidDate',
          rowName: 'Hendricks',
          value: 'not a date',
        },
      ]);
    });

    it('gives the lowest accepted whole number for a capacity of zero', () => {
      const payload = parseCsvBottles(csvOf('Havana,Rhum,SPIRIT,0,1,,,,,,,'), 'en');

      expect(payload.errors[0]).toMatchObject({ field: 'capacityMl', min: 1, value: '0' });
      expect(payload.errors[0]).not.toHaveProperty('max');
    });

    it('leaves out the row name and the value when the file has none', () => {
      const [error] = parseCsvBottles(csvOf(',Rhum,SPIRIT,,1,,,,,,,'), 'en').errors;

      expect(error).toEqual({ source: 'bottles', line: 2, field: 'name', code: 'required' });
    });
  });

  it('adds the categories the rows name that the list leaves out, with the defaults, as a CSV does', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        categories: [{ name: 'Rhum', type: 'SPIRIT', desiredStock: 3 }],
        bottles: [
          jsonBottle({ categoryName: 'RHUM' }),
          jsonBottle({ categoryName: 'Gin' }),
          jsonBottle({ categoryName: 'gin' }),
          jsonBottle({ categoryName: '' }),
        ],
      },
      'en',
    );

    expect(payload.categories).toEqual([
      { name: 'Rhum', type: 'SPIRIT', desiredStock: 3, minimumPercent: 30, nameTranslations: null },
      { name: 'Gin', type: 'SPIRIT', desiredStock: 1, minimumPercent: 30, nameTranslations: null },
    ]);
  });

  it('keeps a valid opening date as written', () => {
    const payload = parseJsonBottles(
      { version: 1, bottles: [jsonBottle({ openedAt: '2026-10-11' })] },
      'en',
    );
    expect(payload.bottles[0].openedAt).toBe('2026-10-11');
  });

  it('leaves out categories with a negative desired stock or a minimum above 100', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        categories: [
          {
            name: 'Rhum',
            type: 'SPIRIT',
            desiredStock: 2,
            minimumPercent: 30,
            nameTranslations: { fr: 'Rhum' },
          },
          { name: 'Gin', desiredStock: -1 },
          { name: 'Vodka', minimumPercent: 150 },
          { name: '' },
        ],
        bottles: [],
      },
      'en',
    );
    expect(payload.categories).toEqual([
      {
        name: 'Rhum',
        type: 'SPIRIT',
        desiredStock: 2,
        minimumPercent: 30,
        nameTranslations: { fr: 'Rhum' },
      },
    ]);
    expect(located(payload.errors)).toEqual([
      { source: 'categories', line: 2, field: 'desiredStock', code: 'outOfRange' },
      { source: 'categories', line: 3, field: 'minimumPercent', code: 'outOfRange' },
    ]);
  });

  it('reads every language of the translations, those the forms do not offer included', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        categories: [
          { name: 'Rum', nameTranslations: { fr: ' Rhum ', de: 'Rum', 'pt-BR': 'Rum' } },
          { name: 'Gin', nameTranslations: null },
          { name: 'Vodka', nameTranslations: '  ' },
          { name: 'Mezcal' },
        ],
        bottles: [],
      },
      'en',
    );
    expect(payload.categories.map((c) => c.nameTranslations)).toEqual([
      { fr: 'Rhum', de: 'Rum', 'pt-BR': 'Rum' },
      null,
      null,
      null,
    ]);
    expect(payload.errors).toEqual([]);
    expect(payload.warnings).toEqual([]);
  });

  describe('translations that cannot be read', () => {
    const unreadable = (languages?: string[]) => ({
      source: 'categories',
      line: 2,
      field: 'nameTranslations',
      code: 'unreadableTranslations',
      rowName: 'Rum',
      ...(languages && { languages }),
    });

    it.each([
      ['a number', { en: 'Rum', fr: 42 }, { en: 'Rum' }, ['fr']],
      ['null', { de: 'Rum', fr: null }, { de: 'Rum' }, ['fr']],
      ['an object and a list', { fr: { a: 'b' }, de: ['Rum'] }, null, ['fr', 'de']],
      ['a list instead of the languages', ['Rhum'], null, undefined],
      ['a number instead of the languages', 42, null, undefined],
      ['a text that is not JSON', 'Rhum', null, undefined],
    ])(
      'leaves out %s with a warning on its line, and keeps the category',
      (_label, nameTranslations, kept, languages) => {
        const payload = parseJsonBottles(
          {
            version: 1,
            categories: [{ name: 'Gin' }, { name: 'Rum', nameTranslations }],
            bottles: [],
          },
          'en',
        );
        expect(payload.categories.map((c) => c.name)).toEqual(['Gin', 'Rum']);
        expect(payload.categories[1].nameTranslations).toEqual(kept);
        expect(payload.errors).toEqual([]);
        expect(payload.warnings).toEqual([unreadable(languages)]);
      },
    );

    it('says nothing of the translations of a row left out for another reason', () => {
      const payload = parseJsonBottles(
        {
          version: 1,
          categories: [{ name: 'Rum', desiredStock: -1, nameTranslations: 42 }],
          bottles: [],
        },
        'en',
      );
      expect(payload.categories).toEqual([]);
      expect(located(payload.errors)).toEqual([
        { source: 'categories', line: 1, field: 'desiredStock', code: 'outOfRange' },
      ]);
      expect(payload.warnings).toEqual([]);
    });
  });

  it('tells which list a reported line belongs to', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        categories: [{ name: 'Rhum' }, { name: 'Gin', desiredStock: -1 }],
        bottles: [jsonBottle(), jsonBottle({ capacityMl: 0 })],
      },
      'en',
    );
    expect(located(payload.errors)).toEqual([
      { source: 'categories', line: 2, field: 'desiredStock', code: 'outOfRange' },
      { source: 'bottles', line: 2, field: 'capacityMl', code: 'outOfRange' },
    ]);
  });

  it('warns about the line breaks of the single-line fields of both lists, and keeps the values', () => {
    const payload = parseJsonBottles(
      {
        version: 1,
        categories: [
          { name: 'Rhum' },
          {
            name: 'Rhum\nagricole',
            type: 'SPIRIT\r\nX',
            nameTranslations: { fr: 'Rhum', en: 'Agricole\nrum' },
          },
          { name: '', type: 'Ignored\nrow' },
          { name: 'Bad\nrow', desiredStock: -1 },
        ],
        bottles: [
          jsonBottle(),
          jsonBottle({
            name: 'Havana\n7',
            categoryName: 'Rhum\nagricole',
            location: 'Shelf\r\nleft',
            categoryType: 'A\nB',
          }),
          jsonBottle({ name: 'Left\nout', capacityMl: 0 }),
        ],
      },
      'en',
    );

    expect(payload.bottles.map((b) => b.name)).toEqual(['Havana', 'Havana\n7']);
    expect(payload.categories.map((c) => c.name)).toEqual(['Rhum', 'Rhum\nagricole']);
    expect(payload.categories[1].nameTranslations).toEqual({ fr: 'Rhum', en: 'Agricole\nrum' });
    expect(payload.warnings).toEqual([
      { source: 'categories', line: 2, field: 'name', code: 'lineBreak' },
      { source: 'categories', line: 2, field: 'type', code: 'lineBreak' },
      { source: 'categories', line: 2, field: 'nameTranslations', code: 'lineBreak' },
      { source: 'bottles', line: 2, field: 'name', code: 'lineBreak' },
      { source: 'bottles', line: 2, field: 'categoryName', code: 'lineBreak' },
      { source: 'bottles', line: 2, field: 'location', code: 'lineBreak' },
      { source: 'bottles', line: 2, field: 'categoryType', code: 'lineBreak' },
    ]);
  });

  it.each([
    ['no version', { bottles: [] }, 'unsupportedVersion'],
    ['an array', [], 'unsupportedVersion'],
    ['no bottles array', { version: 1, bottles: {} }, 'bottlesRequired'],
  ])('refuses a file with %s', (_label, json, code) => {
    expect(parseError(() => parseJsonBottles(json, 'en')).code).toBe(code);
  });

  it(`refuses more than ${MAX_IMPORT_ROWS} rows`, () => {
    const bottles = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => jsonBottle());
    expect(parseError(() => parseJsonBottles({ version: 1, bottles }, 'en')).code).toBe(
      'tooManyRows',
    );
  });
});

describe('parseImportFile', () => {
  it('reads a JSON file that starts with a BOM', () => {
    const file = Buffer.from(BOM + JSON.stringify({ version: 1, bottles: [jsonBottle()] }));
    expect(parseImportFile('bottles.JSON', file, 'en').bottles).toHaveLength(1);
  });

  it('reads a CSV file that starts with a BOM', () => {
    const file = Buffer.from(BOM + csvOf('Havana,Rhum,SPIRIT,700,1,,,,,,,'));
    expect(parseImportFile('bottles.csv', file, 'en').bottles).toHaveLength(1);
  });

  it('reads a CSV saved by Excel in Windows-1252, without losing its accents', () => {
    const file = windows1252Bytes(
      'name;categoryName;capacityMl;location;purchasePrice\r\n' +
        "Crème de cassis;Liqueur à l'œuf;700;Cellier 20 €;12,5\r\n",
    );

    const payload = parseImportFile('bottles.csv', file, 'en');

    expect(located(payload.errors)).toEqual([]);
    expect(payload.bottles).toMatchObject([
      {
        name: 'Crème de cassis',
        categoryName: "Liqueur à l'œuf",
        location: 'Cellier 20 €',
        purchasePrice: 12.5,
      },
    ]);
  });

  it('reads a Windows-1252 price displayed with a no-break space and a euro sign', () => {
    const file = windows1252Bytes('name;capacityMl;purchasePrice\r\nHavana;700;25,90\u00A0€\r\n');
    expect(file.subarray(-4)).toEqual(Buffer.from([0xa0, 0x80, 0x0d, 0x0a]));

    const payload = parseImportFile('bottles.csv', file, 'fr');

    expect(located(payload.errors)).toEqual([]);
    expect(payload.bottles[0].purchasePrice).toBe(25.9);
  });

  it('refuses a JSON file that does not parse', () => {
    expect(
      parseError(() => parseImportFile('bottles.json', Buffer.from('{ nope'), 'en')).code,
    ).toBe('invalidJson');
  });

  it('refuses another extension', () => {
    expect(parseError(() => parseImportFile('bottles.txt', Buffer.from(''), 'en')).code).toBe(
      'unsupportedFormat',
    );
  });
});

describe('parseZipBottles', () => {
  function zipOf(files: Record<string, string | Buffer>): Buffer {
    const zip = new AdmZip();
    for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content));
    return zip.toBuffer();
  }

  it('reads bottles.json and categories.csv with a BOM, and reports their invalid rows', () => {
    const zip = zipOf({
      'bottles.json': BOM + JSON.stringify({ version: 1, bottles: [jsonBottle()] }),
      'categories.csv':
        `${BOM}name;type;desiredStock;minimumPercent;nameTranslations\n` +
        'Rhum;SPIRIT;3;25;"{""fr"":""Rhum""}"\nGin;SPIRIT;-2;30;',
    });

    const payload = parseZipBottles(zip, 'en');

    expect(payload.bottles).toHaveLength(1);
    expect(payload.categories).toEqual([
      {
        name: 'Rhum',
        type: 'SPIRIT',
        desiredStock: 3,
        minimumPercent: 25,
        nameTranslations: { fr: 'Rhum' },
      },
    ]);
    expect(located(payload.errors)).toEqual([
      { source: 'categories', line: 3, field: 'desiredStock', code: 'outOfRange' },
    ]);
  });

  it('reads every language of categories.csv, and warns about the cells it cannot read', () => {
    const zip = zipOf({
      'bottles.csv': 'name,capacityMl\nHavana,700',
      'categories.csv':
        'name,nameTranslations\n' +
        'Rum,"{""fr"":""Rhum"",""de"":""Rum""}"\n' +
        'Gin,"{""es"":""Ginebra"",""fr"":42}"\n' +
        'Vodka,Wodka\nMezcal,\n',
    });

    const payload = parseZipBottles(zip, 'en');

    expect(payload.categories.map((c) => [c.name, c.nameTranslations])).toEqual([
      ['Rum', { fr: 'Rhum', de: 'Rum' }],
      ['Gin', { es: 'Ginebra' }],
      ['Vodka', null],
      ['Mezcal', null],
    ]);
    const unreadable = {
      source: 'categories',
      field: 'nameTranslations',
      code: 'unreadableTranslations',
    };
    expect(payload.errors).toEqual([]);
    expect(payload.warnings).toEqual([
      { ...unreadable, line: 3, rowName: 'Gin', languages: ['fr'] },
      { ...unreadable, line: 4, rowName: 'Vodka' },
    ]);
  });

  it('refuses an archive whose categories.csv header has a misplaced quote, naming that file', () => {
    const zip = zipOf({
      'bottles.csv': 'name,capacityMl\nGin,700',
      'categories.csv': 'name,"type\nRhum,SPIRIT',
    });
    expect(parseError(() => parseZipBottles(zip, 'en'))).toMatchObject({
      code: 'malformedHeader',
      params: { file: 'categories.csv' },
    });
  });

  it('reports the misplaced quotes of categories.csv after the rows of bottles.csv, each in line order', () => {
    const zip = zipOf({
      'bottles.csv': 'name,capacityMl\nBad,\n"Gin" x,700\nRum,700',
      'categories.csv': 'name,desiredStock\nGin,-1\n"Rhum,2\nSirop 1" pur,1',
    });

    const payload = parseZipBottles(zip, 'en');

    expect(payload.bottles.map((b) => b.name)).toEqual(['Rum']);
    expect(payload.categories.map((c) => c.name)).toEqual(['Sirop 1" pur']);
    expect(located(payload.errors)).toEqual([
      { source: 'bottles', line: 2, field: 'capacityMl', code: 'required' },
      { source: 'bottles', line: 3, field: 'name', code: 'malformedQuotes' },
      { source: 'categories', line: 2, field: 'desiredStock', code: 'outOfRange' },
      { source: 'categories', line: 3, field: 'name', code: 'malformedQuotes' },
    ]);
  });

  it('warns about the line breaks of categories.csv after those of bottles.csv', () => {
    const zip = zipOf({
      'bottles.csv': 'name,capacityMl,categoryName\n"Gin\nOld Tom",700,Gin',
      'categories.csv':
        'name,type,nameTranslations\nGin,SPIRIT,\n"Rhum\nagricole",SPIRIT,"{""en"":""Agricole\\nrum""}"',
    });

    const payload = parseZipBottles(zip, 'en');

    expect(payload.categories.map((c) => c.name)).toEqual(['Gin', 'Rhum\nagricole']);
    expect(payload.warnings).toEqual([
      { source: 'bottles', line: 2, field: 'name', code: 'lineBreak' },
      { source: 'categories', line: 3, field: 'name', code: 'lineBreak' },
      { source: 'categories', line: 3, field: 'nameTranslations', code: 'lineBreak' },
    ]);
  });

  it('reads bottles.csv and categories.csv saved in Windows-1252', () => {
    const zip = zipOf({
      'bottles.csv': windows1252Bytes(csvOf("Crème,Liqueur à l'œuf,SPIRIT,700,1,,,,Cellier €,,,")),
      'categories.csv': windows1252Bytes(
        "name;type;desiredStock\nLiqueur à l'œuf;SPIRIT;2\nLiqueur de café;SPIRIT;1",
      ),
    });

    const payload = parseZipBottles(zip, 'en');

    expect(payload.bottles).toMatchObject([
      { name: 'Crème', categoryName: "Liqueur à l'œuf", location: 'Cellier €' },
    ]);
    expect(payload.categories.map((c) => c.name)).toEqual(["Liqueur à l'œuf", 'Liqueur de café']);
  });

  it('ignores a categories.csv without a name column', () => {
    const zip = zipOf({
      'bottles.csv': csvOf('Havana,Rhum,SPIRIT,700,1,,,,,,,'),
      'categories.csv': 'type\nSPIRIT',
    });
    expect(parseZipBottles(zip, 'en').categories.map((c) => c.name)).toEqual(['Rhum']);
  });

  it('refuses an entry over 20 MB once uncompressed, before reading it', () => {
    const zip = zipOf({ 'bottles.csv': Buffer.alloc(MAX_ZIP_ENTRY_BYTES + 1, ' ') });
    expect(parseError(() => parseZipBottles(zip, 'en'))).toMatchObject({
      code: 'zipEntryTooLarge',
      params: { maxMb: 20 },
    });
  });

  it('refuses an archive without bottles.csv or bottles.json', () => {
    expect(parseError(() => parseZipBottles(zipOf({ 'notes.txt': 'nope' }), 'en')).code).toBe(
      'zipMissingBottles',
    );
  });

  it('refuses a file that is not a ZIP archive', () => {
    expect(parseError(() => parseZipBottles(Buffer.from('not a zip'), 'en')).code).toBe(
      'invalidZip',
    );
  });

  it('refuses an archive whose entry does not decompress', () => {
    const zip = zipOf({ 'bottles.csv': csvOf('Havana,Rhum,SPIRIT,700,1,,,,,,,') });
    // Corrupts the compressed data that follows the 30-byte local header and the entry name
    const corrupted = Buffer.from(zip);
    corrupted.fill(0xff, 30 + 'bottles.csv'.length, 30 + 'bottles.csv'.length + 20);
    expect(parseError(() => parseZipBottles(corrupted, 'en')).code).toBe('invalidZip');
  });
});
