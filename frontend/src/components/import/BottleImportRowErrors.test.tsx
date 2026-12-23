import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import i18n from '../../i18n';
import '../../i18n/admin';
import type { BottleImportRowError, BottleImportRowWarning } from '../../types';
import BottleImportRowErrors, { BottleImportRowWarnings } from './BottleImportRowErrors';

function rowError(
  overrides: Partial<Record<keyof BottleImportRowError, unknown>>,
): BottleImportRowError {
  return {
    source: 'bottles',
    line: 3,
    field: 'capacityMl',
    code: 'required',
    ...overrides,
  } as BottleImportRowError;
}

describe('BottleImportRowErrors', () => {
  it('names the source, the line, the column and the reason', () => {
    render(<BottleImportRowErrors errors={[rowError({})]} />);

    expect(screen.getByText('Bottles, line 3:')).toBeInTheDocument();
    expect(screen.getByText('Capacity (ml) is missing')).toBeInTheDocument();
  });

  it('names a misplaced quote', () => {
    render(
      <BottleImportRowErrors errors={[rowError({ field: 'name', code: 'malformedQuotes' })]} />,
    );

    expect(screen.getByText('Name has a misplaced quotation mark')).toBeInTheDocument();
  });

  it('names a cell past the last named column by its number', () => {
    render(
      <BottleImportRowErrors
        errors={[rowError({ field: '', column: 13, code: 'malformedQuotes' })]}
      />,
    );

    expect(screen.getByText('column 13 has a misplaced quotation mark')).toBeInTheDocument();
  });

  it('falls back on a generic reason and the raw source when the backend sends unknown values', () => {
    render(
      <BottleImportRowErrors
        errors={[rowError({ source: 'menus', code: 'tooLong', field: 'name' })]}
      />,
    );

    expect(screen.getByText('menus, line 3:')).toBeInTheDocument();
    expect(screen.getByText('Name is invalid')).toBeInTheDocument();
  });

  it('names the date formats of the app language for an invalid date', () => {
    render(
      <BottleImportRowErrors errors={[rowError({ field: 'openedAt', code: 'invalidDate' })]} />,
    );

    expect(
      screen.getByText('Opened on is not a valid date (expected mm/dd/yyyy or yyyy-mm-dd)'),
    ).toBeInTheDocument();
  });

  it('names the column the file gives when this version has no label for it', () => {
    render(<BottleImportRowErrors errors={[rowError({ field: 'brand', code: 'required' })]} />);

    expect(screen.getByText('brand is missing')).toBeInTheDocument();
  });

  it('names the row and quotes the value read in the file', () => {
    render(
      <BottleImportRowErrors
        errors={[
          rowError({ line: 4, code: 'invalidNumber', rowName: 'Hendricks', value: 'seven' }),
        ]}
      />,
    );

    expect(screen.getByText('Bottles, line 4 (Hendricks):')).toBeInTheDocument();
    expect(
      screen.getByText('Capacity (ml) is not a valid number (file: “seven”)'),
    ).toBeInTheDocument();
  });

  it.each([
    [{ min: 1 }, 'Capacity (ml) must be at least 1 (file: “0”)'],
    [{ max: 100 }, 'Capacity (ml) must be at most 100 (file: “0”)'],
    [{}, 'Capacity (ml) is out of range (file: “0”)'],
  ])('gives the bound a value went past, %j', (bound, text) => {
    render(
      <BottleImportRowErrors errors={[rowError({ code: 'outOfRange', value: '0', ...bound })]} />,
    );

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('lists every error of a row but counts the row once', () => {
    render(
      <BottleImportRowErrors
        errors={[
          rowError({ field: 'capacityMl', code: 'invalidNumber' }),
          rowError({ field: 'openedAt', code: 'invalidDate' }),
        ]}
      />,
    );

    expect(screen.getByText('1 row left out of the import')).toBeInTheDocument();
    expect(screen.getAllByText('Bottles, line 3:')).toHaveLength(2);
  });

  it('tells the admin to fix the file and import it again', () => {
    render(<BottleImportRowErrors errors={[rowError({})]} />);

    expect(
      screen.getByText(
        'Fix these rows in the file and import it again. The other rows are imported.',
      ),
    ).toBeInTheDocument();
  });

  it('says in French what is wrong with a value', async () => {
    await i18n.changeLanguage('fr');
    render(
      <BottleImportRowErrors
        errors={[
          rowError({
            code: 'outOfRange',
            field: 'remainingPercent',
            rowName: 'Hendricks',
            value: '150',
            max: 100,
          }),
        ]}
      />,
    );

    expect(screen.getByText('Bouteilles, ligne 3 (Hendricks) :')).toBeInTheDocument();
    expect(
      screen.getByText('Restant (%) doit valoir au plus 100 (dans le fichier : « 150 »)'),
    ).toBeInTheDocument();
  });

  it('renders nothing without errors', () => {
    const { container } = render(<BottleImportRowErrors errors={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('BottleImportRowWarnings', () => {
  it('names the source, the line and the field of each value on several lines, as a status', () => {
    render(
      <BottleImportRowWarnings
        warnings={[
          { source: 'bottles', line: 2, field: 'name', code: 'lineBreak' },
          { source: 'bottles', line: 2, field: 'location', code: 'lineBreak' },
          { source: 'categories', line: 3, field: 'name', code: 'lineBreak' },
        ]}
      />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('3 values to check, imported as they are')).toBeInTheDocument();
    expect(
      screen.getByText(
        'A misplaced quotation mark in the file can merge several lines into one value.',
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Bottles, line 2:')).toHaveLength(2);
    expect(screen.getByText('Categories, line 3:')).toBeInTheDocument();
    expect(screen.getByText('Location spans several lines')).toBeInTheDocument();
  });

  describe('translations the import cannot read', () => {
    const warnings: BottleImportRowWarning[] = [
      { source: 'categories', line: 3, field: 'nameTranslations', code: 'lineBreak' },
      {
        source: 'categories',
        line: 3,
        field: 'nameTranslations',
        code: 'unreadableTranslations',
        rowName: 'Rum',
        languages: ['fr', 'de'],
      },
      {
        source: 'categories',
        line: 5,
        field: 'nameTranslations',
        code: 'unreadableTranslations',
        rowName: 'Gin',
      },
    ];

    it('names each category and language left out, apart from the values imported as they are', () => {
      render(<BottleImportRowWarnings warnings={warnings} />);

      const [unreadable, keptAsIs] = screen.getAllByRole('status') as [HTMLElement, HTMLElement];
      expect(unreadable).toHaveTextContent('2 categories with translations the import cannot read');
      expect(unreadable).toHaveTextContent(
        'These translations are left out. The categories can still be imported.',
      );
      expect(
        within(unreadable)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual([
        'Categories, line 3 (Rum): Unreadable translations: fr, de',
        'Categories, line 5 (Gin): No translation could be read',
      ]);
      expect(keptAsIs).toHaveTextContent('1 value to check, imported as it is');
      expect(within(keptAsIs).getAllByRole('listitem')).toHaveLength(1);
    });

    // bottles.json and categories.csv of the same archive both have a category on line 2
    it('lists two categories that share a line, each with its own key', () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const sameLine = ['Rum', 'Vodka'].map((rowName): BottleImportRowWarning => ({
        source: 'categories',
        line: 2,
        field: 'nameTranslations',
        code: 'unreadableTranslations',
        rowName,
      }));

      render(<BottleImportRowWarnings warnings={sameLine} />);

      expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        'Categories, line 2 (Rum): No translation could be read',
        'Categories, line 2 (Vodka): No translation could be read',
      ]);
      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it('wraps a long name or language without a space, and shows it whole', () => {
      const rowName = 'Rum'.repeat(40);
      const language = 'de'.repeat(40);
      render(
        <BottleImportRowWarnings
          warnings={[
            {
              source: 'categories',
              line: 2,
              field: 'nameTranslations',
              code: 'unreadableTranslations',
              rowName,
              languages: [language],
            },
          ]}
        />,
      );

      expect(screen.getByRole('listitem')).toHaveTextContent(
        `Categories, line 2 (${rowName}): Unreadable translation: ${language}`,
      );
      expect(screen.getByRole('list')).toHaveClass('wrap-anywhere');
    });

    it('says it in French', async () => {
      await i18n.changeLanguage('fr');
      render(<BottleImportRowWarnings warnings={warnings} />);

      const [unreadable] = screen.getAllByRole('status');
      expect(unreadable).toHaveTextContent('2 catégories avec des traductions illisibles');
      expect(unreadable).toHaveTextContent(
        'Catégories, ligne 3 (Rum) : Traductions illisibles : fr, de',
      );
      expect(unreadable).toHaveTextContent(
        "Catégories, ligne 5 (Gin) : Aucune traduction n'a pu être lue",
      );
    });
  });

  it('falls back on a generic reason for a code this version cannot name', () => {
    const warning = {
      source: 'bottles',
      line: 2,
      field: 'name',
      code: 'tooLong',
    } as unknown as BottleImportRowWarning;
    render(<BottleImportRowWarnings warnings={[warning]} />);

    expect(screen.getByText('Name to check')).toBeInTheDocument();
  });

  it('renders nothing without warnings', () => {
    const { container } = render(<BottleImportRowWarnings warnings={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});
