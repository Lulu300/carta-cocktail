import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act,
  createTestQueryClient,
  render,
  screen,
  waitFor,
  fireEvent,
  within,
} from '../../test/test-utils';
import { getFileInput as fileInput } from '../../test/fileInput';
import { openPage, uploadImport } from '../../test/unsavedChanges';
import { mockDownload } from '../../test/download';
import { qk } from '../../queries/keys';
import userEvent from '@testing-library/user-event';
import { useReducer, type ComponentProps } from 'react';
import { importBottlesReducer } from './importBottlesReducer';
import Wizard from './ImportBottlesWizard';
import BottleImportConfirmStep from './BottleImportConfirmStep';
import { buildAutoBottleImportResolutions } from './bottleImportResolutions';
import { server } from '../../test/msw/server';
import { http, HttpResponse } from 'msw';
import { axe } from '../../test/axe';
import BottlesPage from '../../pages/admin/BottlesPage';
import { renderWithFeedback } from '../../test/feedback';
import { buildBottle, buildCategory, buildCategoryType } from '../../test/factories';
import {
  captureRequest,
  captureUploads,
  holdApiResponse,
  readJsonObject,
  errorResponse,
  mockApiError,
  mockApiResponse,
  mockValidationError,
} from '../../test/msw/utils';
// The validation messages of a refused import are admin messages, as in the app
import i18n from '../../i18n';
import '../../i18n/admin';
import type {
  BottleCategoryPreview,
  BottleImportConfirmResponse,
  BottleImportPreviewResponse,
  BottleImportRowWarning,
  BottleRowPreview,
} from '../../types';

function ImportBottlesWizard(props: Omit<ComponentProps<typeof Wizard>, 'session'>) {
  const session = useReducer(importBottlesReducer, { step: 'upload' });
  return <Wizard session={session} {...props} />;
}

const samplePreview: BottleImportPreviewResponse = {
  payload: {
    version: 1,
    categories: [
      { name: 'Rhum', type: 'SPIRIT', desiredStock: 1, minimumPercent: 30, nameTranslations: null },
    ],
    bottles: [
      {
        name: 'Havana 7',
        categoryName: 'Rhum',
        capacityMl: 700,
        remainingPercent: 100,
        alcoholPercentage: 40,
        purchasePrice: 25,
        location: null,
        openedAt: null,
        isApero: false,
        isDigestif: false,
        quantity: 2,
      },
    ],
  },
  categories: [
    {
      ref: {
        name: 'Rhum',
        type: 'SPIRIT',
        desiredStock: 1,
        minimumPercent: 30,
        nameTranslations: null,
      },
      existingMatch: null,
      status: 'missing',
    },
  ],
  bottles: [
    {
      ref: {
        name: 'Havana 7',
        categoryName: 'Rhum',
        capacityMl: 700,
        remainingPercent: 100,
        alcoholPercentage: 40,
        purchasePrice: 25,
        location: null,
        openedAt: null,
        isApero: false,
        isDigestif: false,
        quantity: 2,
      },
      needsCategory: false,
      potentialDuplicates: [],
    },
  ],
  errors: [],
  warnings: [],
};

const importDone: BottleImportConfirmResponse = {
  created: { bottles: 2 },
  duplicatesCreated: 0,
  skippedNoCategory: 0,
};

function mockPreview(preview: BottleImportPreviewResponse) {
  mockApiResponse('post', '/api/bottles/import/preview', preview);
}

beforeEach(() => {
  mockApiResponse('get', '/api/categories', []);
  mockApiResponse('get', '/api/category-types', []);
  mockApiResponse('post', '/api/bottles/import/confirm', importDone);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function previewWith(
  preview: BottleImportPreviewResponse,
  labels = { next: 'Next', bottles: 'Bottles' },
) {
  const user = userEvent.setup();
  mockPreview(preview);
  await user.upload(fileInput(), new File(['x'], 'bottles.json'));
  await user.click(screen.getByText(labels.next));
  await within(screen.getByRole('dialog')).findByText(labels.bottles);
  return user;
}

describe('ImportBottlesWizard', () => {
  it('renders the upload step initially', async () => {
    const categoriesRead = captureRequest('get', '/api/categories');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    expect(screen.getByText('Import bottles')).toBeInTheDocument();
    expect(
      screen.getByText('Drop a CSV, JSON, or ZIP file here, or click to browse'),
    ).toBeInTheDocument();
    // The lists of the resolve step load in the background
    await waitFor(() => expect(categoriesRead.count()).toBe(1));
  });

  it('rejects an unsupported file extension', async () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const input = fileInput();
    const file = new File(['hello'], 'bottles.txt', { type: 'text/plain' });
    // fireEvent.change bypasses the input's `accept` attribute filter that
    // userEvent.upload honors, letting us assert the wizard's own validation.
    fireEvent.change(input, { target: { files: [file] } });
    expect(
      await screen.findByText('Unsupported file format. Use .csv, .json, or .zip'),
    ).toBeInTheDocument();
  });

  it('focuses a rejected drop when it removes Next but leaves ordinary selections alone', async () => {
    const user = openPage('bottles', { bottles: <BottlesPage /> });
    await uploadImport(user, new File(['x'], 'first.csv'));
    const drop = screen.getByRole('button', { name: /Drop a CSV/ });
    drop.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
    fireEvent.drop(drop, { dataTransfer: { files: [new File(['x'], 'bad.txt')] } });
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(screen.getByRole('region', { name: /Unsupported file format/ })).toHaveFocus();
    drop.focus();
    fireEvent.drop(drop, { dataTransfer: { files: [new File(['x'], 'second.csv')] } });
    expect(drop).toHaveTextContent('second.csv');
    expect(drop).toHaveFocus();
    await act(() => i18n.changeLanguage('fr'));
    expect(drop).toHaveFocus();
    await act(() => i18n.changeLanguage('en'));
  });

  describe('file size', () => {
    // MAX_BOTTLE_IMPORT_BYTES of backend/src/utils/bottlesImport.ts, the largest import file it accepts
    const BACKEND_LIMIT = 10 * 1024 * 1024;

    /** A file of `size` bytes: only its size is read, so no 10 MB buffer is allocated. */
    const fileOfSize = (size: number) => {
      const file = new File(['x'], 'bottles.json', { type: 'application/json' });
      Object.defineProperty(file, 'size', { value: size });
      return file;
    };

    it.each([
      ['one byte under the backend limit', BACKEND_LIMIT - 1],
      ['exactly the backend limit', BACKEND_LIMIT],
    ])('accepts a file of %s', async (_case, size) => {
      const user = userEvent.setup();
      render(<ImportBottlesWizard onClose={() => undefined} />);

      await user.upload(fileInput(), fileOfSize(size));

      expect(screen.getByText('Next')).toBeInTheDocument();
      expect(screen.queryByText('The file or request is too large')).not.toBeInTheDocument();
    });

    it('refuses a file one byte over the backend limit, without sending it', async () => {
      const user = userEvent.setup();
      const preview = captureRequest('post', '/api/bottles/import/preview');
      render(<ImportBottlesWizard onClose={() => undefined} />);

      await user.upload(fileInput(), fileOfSize(BACKEND_LIMIT + 1));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The file or request is too large',
      );
      expect(screen.queryByText('Next')).not.toBeInTheDocument();
      expect(preview.count()).toBe(0);
    });

    it('drops the file chosen before when a too large one replaces it', async () => {
      const user = userEvent.setup();
      render(<ImportBottlesWizard onClose={() => undefined} />);
      await user.upload(fileInput(), new File(['x'], 'first.json'));

      await user.upload(fileInput(), fileOfSize(BACKEND_LIMIT + 1));

      expect(await screen.findByText('The file or request is too large')).toBeInTheDocument();
      expect(screen.queryByText('first.json')).not.toBeInTheDocument();
      expect(screen.queryByText('Next')).not.toBeInTheDocument();
      const drop = screen.getByRole('button', { name: /Drop a CSV/ });
      drop.focus();
      fireEvent.drop(drop, { dataTransfer: { files: [fileOfSize(BACKEND_LIMIT + 1)] } });
      expect(
        screen.getByRole('region', { name: 'The file or request is too large' }),
      ).toHaveFocus();
    });
  });

  it('accepts a CSV file and shows the Next button', async () => {
    const user = userEvent.setup();
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const file = new File(['name,capacityMl\nHavana,700'], 'bottles.csv', { type: 'text/csv' });
    await user.upload(fileInput(), file);
    expect(screen.getByText('bottles.csv')).toBeInTheDocument();
    expect(screen.getByText('Next')).toBeInTheDocument();
  });

  it('sends a CSV export, byte order mark included, unchanged to the preview', async () => {
    const user = userEvent.setup();
    mockPreview(samplePreview);
    const path = '/api/bottles/import/preview';
    const preview = captureRequest('post', path);
    const uploads = captureUploads(path);
    const append = vi.spyOn(FormData.prototype, 'append');
    render(<ImportBottlesWizard onClose={() => undefined} />);

    const csv = '\uFEFFname;capacityMl\nHavana;700';
    const file = new File([csv], 'bottles-2026-10-12.csv', {
      type: 'text/csv',
    });
    await user.upload(fileInput(), file);
    await user.click(screen.getByText('Next'));

    await screen.findByText('Rhum');
    // Check the selection separately from the bytes that reached the preview endpoint.
    expect(append).toHaveBeenCalledWith('file', file);
    expect(append.mock.calls[0]?.[1]).toBe(file);
    expect(await preview.body).toContain('name="file"');
    expect(uploads()).toEqual([
      {
        field: 'file',
        name: file.name,
        type: file.type,
        bytes: Uint8Array.from(new TextEncoder().encode(csv)),
      },
    ]);
  });

  it('transitions to the resolve step after successful preview', async () => {
    const user = userEvent.setup();
    mockPreview(samplePreview);
    render(<ImportBottlesWizard onClose={() => undefined} />);

    const file = new File(['x'], 'bottles.json', { type: 'application/json' });
    await user.upload(fileInput(), file);
    await user.click(screen.getByText('Next'));

    await waitFor(() => {
      expect(screen.getByText('Categories')).toBeInTheDocument();
    });
    expect(screen.getByText('Rhum')).toBeInTheDocument();
    expect(screen.getByText('Havana 7')).toBeInTheDocument();
    expect(screen.getByText('×2')).toBeInTheDocument();
  });

  it('flags bottles missing a category with categoryRequired warning', async () => {
    const user = userEvent.setup();
    mockPreview({
      payload: {
        version: 1,
        categories: [],
        bottles: [{ ...samplePreview.payload.bottles[0]!, categoryName: '' }],
      },
      categories: [],
      bottles: [
        {
          ref: { ...samplePreview.bottles[0]!.ref, categoryName: '' },
          needsCategory: true,
          potentialDuplicates: [],
        },
      ],
      errors: [],
      warnings: [],
    });
    render(<ImportBottlesWizard onClose={() => undefined} />);
    await user.upload(fileInput(), new File(['x'], 'bottles.json'));
    await user.click(screen.getByText('Next'));

    await waitFor(() => {
      expect(screen.getByText('Category required for this bottle')).toBeInTheDocument();
    });
  });

  it('shows the duplicate flag when a row has potential duplicates', async () => {
    const user = userEvent.setup();
    mockPreview({
      ...samplePreview,
      bottles: [
        {
          ...samplePreview.bottles[0]!,
          potentialDuplicates: [
            {
              id: 99,
              name: 'Havana 7',
              capacityMl: 700,
              categoryName: 'Rhum',
              remainingPercent: 50,
            },
          ],
        },
      ],
    });
    render(<ImportBottlesWizard onClose={() => undefined} />);
    await user.upload(fileInput(), new File(['x'], 'bottles.json'));
    await user.click(screen.getByText('Next'));

    await waitFor(() => {
      expect(screen.getByText('1 existing duplicate')).toBeInTheDocument();
    });
  });

  it('shows preview error when API call fails', async () => {
    const user = userEvent.setup();
    mockApiError('post', '/api/bottles/import/preview', 400, 'Boom');
    render(<ImportBottlesWizard onClose={() => undefined} />);

    await user.upload(fileInput(), new File(['x'], 'bottles.json'));
    await user.click(screen.getByText('Next'));

    await waitFor(() => {
      expect(screen.getByText('Boom')).toBeInTheDocument();
    });
  });

  it('completes a full import flow and shows success counts', async () => {
    const user = userEvent.setup();
    const onImported = vi.fn();
    mockPreview(samplePreview);

    render(<ImportBottlesWizard onClose={() => undefined} onImported={onImported} />);

    await user.upload(fileInput(), new File(['x'], 'bottles.json'));
    await user.click(screen.getByText('Next'));

    // resolve step
    await waitFor(() => expect(screen.getByText('Rhum')).toBeInTheDocument());
    // The two Next buttons in the wizard share the same label; click the visible one in the footer
    const nextButtons = screen.getAllByText('Next');
    await user.click(nextButtons[nextButtons.length - 1]!);

    // confirm step
    await waitFor(() => expect(screen.getByText('Import summary')).toBeInTheDocument());
    await user.click(screen.getByText('Confirm import'));

    await waitFor(() => {
      expect(screen.getByText('2 bottles imported')).toBeInTheDocument();
    });
    expect(onImported).toHaveBeenCalled();
  });

  it('toggles a bottle to skip and back', async () => {
    const user = userEvent.setup();
    mockPreview(samplePreview);
    render(<ImportBottlesWizard onClose={() => undefined} />);

    await user.upload(fileInput(), new File(['x'], 'bottles.json'));
    await user.click(screen.getByText('Next'));

    await waitFor(() => expect(screen.getByText('Havana 7')).toBeInTheDocument());

    const skipButton = screen.getByRole('button', { name: /^Skip .+$/ });
    expect(skipButton).toHaveAttribute('aria-pressed', 'false');
    await user.click(skipButton);
    const restoreButton = screen.getByRole('button', { name: /^Restore .+$/ });
    expect(restoreButton).toHaveAttribute('aria-pressed', 'true');
    expect(restoreButton).toHaveTextContent('Restore');

    await user.click(restoreButton);
    expect(screen.getByText('Skip')).toBeInTheDocument();
  });

  it('says which columns and date formats the file can have, before a file is chosen', () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);

    const format = screen.getByRole('region', { name: 'Expected format' });
    expect(within(format).getByText('capacityMl')).toBeInTheDocument();
    expect(within(format).getAllByText('(required)')).toHaveLength(2);
    expect(within(format).getByText(/Dates: mm\/dd\/yyyy or yyyy-mm-dd/)).toBeInTheDocument();
  });

  it('downloads a CSV template from the upload step', async () => {
    const downloads = mockDownload();
    render(<ImportBottlesWizard onClose={() => undefined} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Download a CSV template' }));

    expect(downloads).toEqual(['carta-bottles-template.csv']);
  });

  it('names every step of the wizard, the current one in bold', () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);

    const steps = screen.getByText('Choose a file').closest('ol')!;
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((step) => step.textContent),
    ).toEqual(['1Choose a file', '2Check the rows', '3Confirm']);
    expect(screen.getByText('Choose a file')).toHaveClass('font-medium');
  });

  it('lists the rows the backend left out, with their line and reason', async () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);
    await previewWith({
      ...samplePreview,
      errors: [
        { source: 'bottles', line: 3, field: 'capacityMl', code: 'required' },
        { source: 'categories', line: 2, field: 'minimumPercent', code: 'outOfRange' },
      ],
    });

    expect(screen.getByText('2 rows left out of the import')).toBeInTheDocument();
    expect(screen.getAllByText(/^.+, line .+:$/)).toHaveLength(2);
    expect(screen.getByText(/^.+ is missing$/)).toBeInTheDocument();
    expect(screen.getByText(/^.+ is out of range$/)).toBeInTheDocument();
  });

  it('shows no error list when every row is valid', async () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);
    await previewWith(samplePreview);

    expect(screen.queryByText('2 rows left out of the import')).not.toBeInTheDocument();
    expect(screen.queryByText('2 values to check, imported as they are')).not.toBeInTheDocument();
  });

  it('lists the values on several lines without blocking the import, and sends the payload unchanged', async () => {
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...samplePreview,
      warnings: [
        { source: 'bottles', line: 2, field: 'name', code: 'lineBreak' },
        { source: 'bottles', line: 2, field: 'location', code: 'lineBreak' },
      ],
    });

    const warnings = screen.getByRole('status');
    expect(
      within(warnings).getByText('2 values to check, imported as they are'),
    ).toBeInTheDocument();
    expect(within(warnings).getAllByText(/^.+ spans several lines$/)).toHaveLength(2);
    await user.click(screen.getAllByText('Next').at(-1)!);
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({ payload: samplePreview.payload });
  });

  it('creates a category with every language of the file, and only warns about one it cannot read', async () => {
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    const nameTranslations = { en: 'Rum', de: 'Rum (de)' };
    const [category] = samplePreview.categories as [BottleCategoryPreview];
    const ref = { ...category.ref, nameTranslations };
    const payload = { ...samplePreview.payload, categories: [ref] };
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...samplePreview,
      payload,
      categories: [{ ...category, ref }],
      warnings: [
        {
          source: 'categories',
          line: 1,
          field: 'nameTranslations',
          code: 'unreadableTranslations',
          rowName: 'Rhum',
          languages: ['fr'],
        },
      ],
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Categories, line 1 (Rhum): Unreadable translation: fr',
    );
    // The languages follow the category under the name the admin gives it
    await user.type(screen.getByLabelText('Name'), ' blanc');
    await user.click(screen.getAllByText('Next').at(-1)!);
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({
      payload,
      resolutions: {
        categories: { rhum: { action: 'create', data: { name: 'Rhum blanc', nameTranslations } } },
      },
    });
  });

  it('edits a category to create, with the types in the interface language', async () => {
    mockApiResponse('get', '/api/category-types', [
      buildCategoryType({ name: 'SPIRIT', nameTranslations: { fr: 'Spiritueux', en: 'Spirits' } }),
      buildCategoryType({ name: 'LIQUEUR', nameTranslations: { fr: 'Liqueur', en: 'Liqueur' } }),
    ]);
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith(samplePreview);

    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Rum');
    expect(name).toHaveValue('Rum');

    expect(await screen.findByRole('option', { name: 'Spirits' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Type'), 'Liqueur');
    expect(screen.getByLabelText('Type')).toHaveValue('LIQUEUR');
  });

  it('blocks the import while a category to create has the type with an empty name', async () => {
    mockApiResponse('get', '/api/category-types', [
      buildCategoryType({ name: 'SPIRIT' }),
      buildCategoryType({ name: '' }),
      buildCategoryType({ name: '   ' }),
    ]);
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith(samplePreview);
    const next = screen.getAllByText('Next').at(-1)!.closest('button')!;
    const typeSelect = screen.getByLabelText('Type');
    await screen.findByRole('option', { name: '(no name)' });

    await user.selectOptions(typeSelect, '');
    expect(typeSelect).toHaveAttribute('aria-invalid', 'true');
    expect(typeSelect).toHaveAccessibleDescription('Choose or enter a type with a name.');
    expect(next).toBeDisabled();
    expect(
      screen.getByText('1 category to create has no type with a name: choose another type.'),
    ).toBeInTheDocument();

    // An existing type made only of spaces is kept as picked, as the backend does
    await user.selectOptions(typeSelect, '   ');
    expect(typeSelect).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText('Choose or enter a type with a name.')).not.toBeInTheDocument();
    expect(
      screen.queryByText('1 category to create has no type with a name: choose another type.'),
    ).not.toBeInTheDocument();
    await user.click(next);
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({
      resolutions: { categories: { rhum: { action: 'create', data: { type: '   ' } } } },
    });
  });

  it('flags a file type made only of invisible characters as soon as the step opens', async () => {
    // The file reader trims each cell, and trimming keeps a zero-width space
    const invisibleType = '​';
    mockApiResponse('get', '/api/category-types', [buildCategoryType({ name: 'SPIRIT' })]);
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...samplePreview,
      categories: [
        {
          ...samplePreview.categories[0]!,
          ref: { ...samplePreview.categories[0]!.ref, type: invisibleType },
        },
      ],
    });
    const next = screen.getAllByText('Next').at(-1)!.closest('button')!;
    const typeSelect = screen.getByLabelText('Type');
    await screen.findByRole('option', { name: 'SPIRIT' });

    expect(typeSelect).toHaveValue(invisibleType);
    expect(typeSelect).toHaveAccessibleDescription('Choose or enter a type with a name.');
    expect(
      screen.getByText('1 category to create has no type with a name: choose another type.'),
    ).toBeInTheDocument();
    expect(next).toBeDisabled();

    await user.selectOptions(typeSelect, 'SPIRIT');
    expect(
      screen.queryByText('1 category to create has no type with a name: choose another type.'),
    ).not.toBeInTheDocument();
    expect(next).toBeEnabled();
  });

  it('disables the import when the type picked disappears from the list before confirming', async () => {
    const invisibleType = '​';
    // An existing type is kept as picked, even one made only of invisible characters
    mockApiResponse('get', '/api/category-types', [buildCategoryType({ name: invisibleType })]);
    const queryClient = createTestQueryClient();
    render(<ImportBottlesWizard onClose={() => undefined} />, { queryClient });
    const user = await previewWith({
      ...samplePreview,
      categories: [
        {
          ...samplePreview.categories[0]!,
          ref: { ...samplePreview.categories[0]!.ref, type: invisibleType },
        },
      ],
    });
    await waitFor(() => expect(screen.getByLabelText('Type')).not.toHaveAttribute('aria-invalid'));
    await user.click(screen.getAllByText('Next').at(-1)!);
    const importButton = screen.getByText('Confirm import').closest('button')!;
    expect(importButton).toBeEnabled();

    // The type is deleted elsewhere: the import would now create a blank type, which the backend refuses
    mockApiResponse('get', '/api/category-types', [buildCategoryType({ name: 'SPIRIT' })]);
    await queryClient.invalidateQueries({ queryKey: qk.categoryTypes });

    await waitFor(() => expect(importButton).toBeDisabled());
    expect(
      screen.getByText('1 category to create has no type with a name: choose another type.'),
    ).toBeInTheDocument();
  });

  it('maps a category to the existing match and offers the existing categories for each row', async () => {
    mockApiResponse('get', '/api/categories', [buildCategory({ id: 5, name: 'Rhum ambré' })]);
    mockApiResponse('post', '/api/bottles/import/confirm', {
      created: { bottles: 2 },
      duplicatesCreated: 1,
      skippedNoCategory: 1,
    });
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...samplePreview,
      categories: [
        {
          ...samplePreview.categories[0]!,
          existingMatch: { id: 4, name: 'Rhum', type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
      ],
    });

    await user.click(screen.getByText('Create'));
    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    await user.click(screen.getByText('Use existing'));
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText('Category'),
      await screen.findByRole('option', { name: 'Rhum ambré' }),
    );
    await user.click(screen.getAllByText('Next').at(-1)!);
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toEqual({
      payload: samplePreview.payload,
      resolutions: {
        categories: { rhum: { action: 'use_existing', existingId: 4 } },
        bottles: { 0: { action: 'import', categoryId: 5 } },
      },
    });
    expect(
      screen.getByText('1 duplicate added in addition to existing bottles'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 row skipped due to missing category')).toBeInTheDocument();
  });

  it('blocks the next step while a row has no category, and warns about duplicates', async () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...samplePreview,
      payload: {
        ...samplePreview.payload,
        bottles: [
          { ...samplePreview.bottles[0]!.ref, categoryName: '' },
          samplePreview.bottles[0]!.ref,
        ],
      },
      bottles: [
        {
          ref: { ...samplePreview.bottles[0]!.ref, categoryName: '' },
          needsCategory: true,
          potentialDuplicates: [],
        },
        {
          ...samplePreview.bottles[0]!,
          potentialDuplicates: [
            {
              id: 99,
              name: 'Havana 7',
              capacityMl: 700,
              categoryName: 'Rhum',
              remainingPercent: 50,
            },
          ],
        },
      ],
    });

    const next = screen.getAllByText('Next').at(-1)!.closest('button')!;
    expect(next).toBeDisabled();

    // Skipping the row without a category unblocks the import
    await user.click(screen.getAllByText('Skip')[0]!);
    await user.click(next);

    expect(screen.getByText('Import summary')).toBeInTheDocument();
    expect(screen.getByText('Potential duplicates detected')).toBeInTheDocument();
    expect(
      screen.queryByText('1 bottle has no category. Go back and assign one, or skip it.'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByText('Back'));
    await user.click(screen.getByText('Back'));
    expect(
      screen.getByText('Drop a CSV, JSON, or ZIP file here, or click to browse'),
    ).toBeInTheDocument();
  });

  it('shows the error screen when the confirmation fails, then closes', async () => {
    const onClose = vi.fn();
    mockApiError('post', '/api/bottles/import/confirm', 400, 'Too many bottles');
    render(<ImportBottlesWizard onClose={onClose} />);
    const user = await previewWith(samplePreview);

    await user.click(screen.getAllByText('Next').at(-1)!);
    await user.click(screen.getByText('Confirm import'));

    expect(await screen.findByText('Too many bottles')).toBeInTheDocument();
    expect(screen.getByText('Import error')).toBeInTheDocument();
    await user.click(screen.getByText('Close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('names the row and the field when the confirmation is refused by the validation', async () => {
    mockValidationError('post', '/api/bottles/import/confirm', [
      { path: 'body.payload.bottles.1.capacityMl', code: 'too_small' },
    ]);
    render(<ImportBottlesWizard onClose={vi.fn()} />);
    const user = await previewWith(samplePreview);

    await user.click(screen.getAllByText('Next').at(-1)!);
    await user.click(screen.getByText('Confirm import'));

    expect(await screen.findByText('Row 2, Capacity (ml): value too small')).toBeInTheDocument();
    expect(screen.queryByText('Validation error')).not.toBeInTheDocument();
  });
});

// Seen from the top of a list that scrolls: a long list of errors hid the translations lost
describe('ImportBottlesWizard - notices of the rows', () => {
  const errors: BottleImportPreviewResponse['errors'] = [
    { source: 'bottles', line: 1, field: 'capacityMl', code: 'required' },
    { source: 'bottles', line: 1, field: 'name', code: 'required' },
    { source: 'bottles', line: 4, field: 'openedAt', code: 'invalidDate' },
    { source: 'categories', line: 2, field: 'minimumPercent', code: 'outOfRange' },
  ];
  const lineBreak: BottleImportRowWarning = {
    source: 'bottles',
    line: 2,
    field: 'name',
    code: 'lineBreak',
  };
  const unreadable: BottleImportRowWarning = {
    source: 'categories',
    line: 1,
    field: 'nameTranslations',
    code: 'unreadableTranslations',
    rowName: 'Rhum',
    languages: ['fr'],
  };
  const TEXTS = {
    en: {
      labels: { next: 'Next', bottles: 'Bottles' },
      summary: '1 category referenced2 bottles to import',
      unreadable: '1 category with translations the import cannot read',
      languages: 'Categories, line 1 (Rhum): Unreadable translation: fr',
      leftOut: '3 rows left out of the import',
      reason: 'Capacity (ml) is missing',
      keptAsIs: '1 value to check, imported as it is',
      toResolve:
        '1 category matches several existing ones that differ only by case: use one of them, or create it under another name.',
    },
    fr: {
      labels: { next: 'Suivant', bottles: 'Bouteilles' },
      summary: '1 catégorie référencée2 bouteilles à importer',
      unreadable: '1 catégorie avec des traductions illisibles',
      languages: 'Catégories, ligne 1 (Rhum) : Traduction illisible : fr',
      leftOut: "3 lignes écartées de l'import",
      reason: 'Contenance (ml) manquant',
      keptAsIs: '1 valeur à vérifier, importée telle quelle',
      toResolve:
        "1 catégorie correspond à plusieurs existantes qui ne diffèrent que par la casse : utilisez l'une d'elles, ou créez-la sous un autre nom.",
    },
  };

  /** The live regions, in the order they are read. */
  const notices = () =>
    within(screen.getByRole('dialog'))
      .queryAllByText((_, element) => ['alert', 'status'].includes(element?.role ?? ''))
      .map((element) => [element.role, element.querySelector('p')?.textContent]);
  /** The first block of the list, above every notice. */
  const summary = () => screen.getByText(/^1 (category referenced|catégorie référencée)$/);

  describe.each(['en', 'fr'] as const)('in %s', (locale) => {
    const texts = TEXTS[locale];
    const open = async (preview: Partial<BottleImportPreviewResponse>) => {
      await i18n.changeLanguage(locale);
      render(<ImportBottlesWizard onClose={() => undefined} />);
      return previewWith({ ...samplePreview, ...preview }, texts.labels);
    };

    it('puts the translations left out before the errors, and counts the rows left out above them', async () => {
      await open({ errors, warnings: [lineBreak, unreadable] });

      expect(notices()).toEqual([
        ['status', texts.unreadable],
        ['alert', texts.leftOut],
        ['status', texts.keptAsIs],
      ]);
      // Every reason stays in the only alert
      const alert = screen.getByRole('alert');
      expect(within(alert).getAllByRole('listitem')).toHaveLength(4);
      expect(alert).toHaveTextContent(texts.reason);
      expect(screen.getByText(texts.unreadable).parentElement).toHaveTextContent(texts.languages);
      // Rows, not errors, and as plain text: the alert already announces them
      const [short, title] = screen.getAllByText(texts.leftOut) as [HTMLElement, HTMLElement];
      expect(alert).toContainElement(title);
      expect(short.closest('[role]')).toBeNull();
      expect(summary().compareDocumentPosition(short)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(short.compareDocumentPosition(screen.getByText(texts.unreadable))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });

    it('keeps the summary and the order of a file without unreadable translations', async () => {
      await open({ errors, warnings: [lineBreak] });

      expect(notices()).toEqual([
        ['alert', texts.leftOut],
        ['status', texts.keptAsIs],
      ]);
      expect(screen.getAllByText(texts.leftOut)).toHaveLength(1);
      expect(summary().parentElement).toHaveTextContent(new RegExp(`^${texts.summary}$`));
    });

    it('says nothing of rows left out when only translations are', async () => {
      await open({ warnings: [unreadable] });

      expect(notices()).toEqual([['status', texts.unreadable]]);
      expect(summary().parentElement).toHaveTextContent(new RegExp(`^${texts.summary}$`));
    });

    it('shows no notice for a file without any problem', async () => {
      await open({});

      expect(notices()).toEqual([]);
      expect(summary().parentElement).toHaveTextContent(new RegExp(`^${texts.summary}$`));
    });

    it('keeps what blocks the import first', async () => {
      const [category] = samplePreview.categories as [BottleCategoryPreview];
      const matches = [
        buildCategory({ id: 1, name: 'Rhum' }),
        buildCategory({ id: 2, name: 'RHUM' }),
      ];
      mockApiResponse('get', '/api/categories', matches);
      await open({
        errors,
        warnings: [unreadable],
        categories: [{ ...category, status: 'ambiguous', ambiguousMatches: matches }],
      });

      expect(notices()).toEqual([
        ['status', texts.toResolve],
        ['status', texts.unreadable],
        ['alert', texts.leftOut],
      ]);
    });
  });

  it('opens at the top of the dialog, whatever the click on Next had scrolled', async () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog');
    dialog.scrollTop = 9;
    await previewWith(samplePreview);

    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog.scrollTop).toBe(0);
  });

  it('opens at the top of the dialog again when going back from the confirmation', async () => {
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith(samplePreview);
    const dialog = screen.getByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Confirm import' })).toBeInTheDocument();
    dialog.scrollTop = 9;
    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog.scrollTop).toBe(0);
  });
});

// A row stands for up to 50 identical bottles: a line of 60 in the file gives two rows (E-124)
describe('ImportBottlesWizard - bottles and rows', () => {
  const [sampleRow] = samplePreview.bottles as [BottleRowPreview];
  const duplicate = {
    id: 99,
    name: 'Havana 7',
    capacityMl: 700,
    categoryName: 'Rhum',
    remainingPercent: 50,
  };
  const row = (quantity: number, changes: Partial<BottleRowPreview> = {}): BottleRowPreview => ({
    ...sampleRow,
    ref: { ...sampleRow.ref, quantity },
    ...changes,
  });
  const withoutCategory = (quantity: number) =>
    row(quantity, {
      ref: { ...sampleRow.ref, quantity, categoryName: '' },
      needsCategory: true,
    });
  const previewOf = (bottles: BottleRowPreview[]): BottleImportPreviewResponse => ({
    ...samplePreview,
    payload: { ...samplePreview.payload, bottles: bottles.map(({ ref }) => ref) },
    bottles,
  });
  const TEXTS = {
    en: {
      labels: { next: 'Next', bottles: 'Bottles' },
      back: 'Back',
      confirm: 'Confirm import',
      skip: 'Skip Havana 7',
      restore: 'Restore Havana 7',
      category: 'Category',
      newCategory: 'Rhum (will be created)',
      toImport: (count: number) => `${count} ${count === 1 ? 'bottle' : 'bottles'} to import`,
      toCreate: 'Bottles to create',
      skipped: 'Rows skipped',
      duplicates: /^The preview found matches for 2 rows /,
      oneRow: '1 row has no category. Go back and assign one, or skip it.',
      twoRows: '2 rows have no category. Go back and assign one, or skip them.',
      done: '10 bottles imported',
    },
    fr: {
      labels: { next: 'Suivant', bottles: 'Bouteilles' },
      back: 'Retour',
      confirm: "Confirmer l'import",
      skip: 'Ignorer Havana 7',
      restore: 'Réactiver Havana 7',
      category: 'Catégorie',
      newCategory: 'Rhum (à créer)',
      // French uses the singular for zero
      toImport: (count: number) => `${count} ${count < 2 ? 'bouteille' : 'bouteilles'} à importer`,
      toCreate: 'Bouteilles à créer',
      skipped: 'Lignes ignorées',
      duplicates: /^L’aperçu a repéré des correspondances pour 2 lignes /,
      oneRow: "1 ligne sans catégorie. Revenez à l'étape précédente pour l'assigner ou l'ignorer.",
      twoRows:
        "2 lignes sans catégorie. Revenez à l'étape précédente pour les assigner ou les ignorer.",
      done: '10 bouteilles importées',
    },
  };

  describe.each(['en', 'fr'] as const)('in %s', (locale) => {
    const texts = TEXTS[locale];
    const button = (name: string) => screen.getByRole('button', { name });
    const summaryLine = (label: string) => screen.getByText(label).closest('li');
    const open = async (bottles: BottleRowPreview[]) => {
      render(<ImportBottlesWizard onClose={() => undefined} />);
      return previewWith(previewOf(bottles), texts.labels);
    };

    beforeEach(async () => {
      await i18n.changeLanguage(locale);
    });

    it('announces the same bottles in the choices and the summary, skipped rows left out', async () => {
      mockApiResponse('post', '/api/bottles/import/confirm', {
        ...importDone,
        created: { bottles: 10 },
      });
      const confirmed = captureRequest('post', '/api/bottles/import/confirm');
      const user = await open([row(50), row(10)]);
      const expectBottles = async (bottles: number, skippedRows: number) => {
        expect(screen.getByText(texts.toImport(bottles))).toBeInTheDocument();
        await user.click(button(texts.labels.next));
        expect(summaryLine(texts.toCreate)).toHaveTextContent(`${texts.toCreate}${bottles}`);
        expect(summaryLine(texts.skipped)).toHaveTextContent(`${texts.skipped}${skippedRows}`);
      };

      await expectBottles(60, 0);

      await user.click(button(texts.back));
      await user.click(screen.getAllByRole('button', { name: texts.skip })[1]!);
      await expectBottles(50, 1);

      await user.click(button(texts.back));
      await user.click(button(texts.restore));
      await expectBottles(60, 0);

      await user.click(button(texts.back));
      await user.click(screen.getAllByRole('button', { name: texts.skip })[0]!);
      await expectBottles(10, 1);

      await user.click(button(texts.confirm));
      await screen.findByText(texts.done);
      expect(await confirmed.body).toEqual({
        payload: previewOf([row(50), row(10)]).payload,
        resolutions: {
          categories: { rhum: { action: 'create', data: samplePreview.categories[0]!.ref } },
          bottles: { 0: { action: 'skip' }, 1: { action: 'import', categoryName: 'Rhum' } },
        },
      });
    });

    it('follows the rows down to one bottle, then none', async () => {
      const user = await open([row(1), row(3)]);
      expect(screen.getByText(texts.toImport(4))).toBeInTheDocument();

      await user.click(screen.getAllByRole('button', { name: texts.skip })[1]!);
      expect(screen.getByText(texts.toImport(1))).toBeInTheDocument();

      await user.click(button(texts.skip));
      expect(screen.getByText(texts.toImport(0))).toBeInTheDocument();
      expect(button(texts.labels.next)).toBeEnabled();
    });

    it('counts the bottles of a row without a category, which still blocks the next step', async () => {
      const user = await open([row(50), withoutCategory(10)]);
      expect(screen.getByText(texts.toImport(60))).toBeInTheDocument();
      expect(button(texts.labels.next)).toBeDisabled();

      await user.selectOptions(
        screen.getAllByRole('combobox', { name: texts.category }).at(-1)!,
        texts.newCategory,
      );
      expect(screen.getByText(texts.toImport(60))).toBeInTheDocument();
      expect(button(texts.labels.next)).toBeEnabled();
    });

    it('keeps counting the duplicates in rows', async () => {
      const potentialDuplicates = [duplicate];
      const user = await open([row(50, { potentialDuplicates }), row(10, { potentialDuplicates })]);
      await user.click(button(texts.labels.next));

      expect(screen.getByText(texts.duplicates)).toBeInTheDocument();
    });

    // "Next" stays disabled while a row has no category: no action of the wizard shows this alert
    it.each([
      { rows: [row(50), withoutCategory(10)], alert: texts.oneRow },
      { rows: [withoutCategory(50), withoutCategory(10)], alert: texts.twoRows },
    ])('counts rows, not bottles, in the alert "$alert"', ({ rows, alert }) => {
      const preview = previewOf(rows);
      render(
        <BottleImportConfirmStep
          preview={preview}
          resolutions={buildAutoBottleImportResolutions(preview)}
          existingCategories={[]}
        />,
      );

      expect(screen.getByText(alert)).toBeInTheDocument();
      expect(summaryLine(texts.toCreate)).toHaveTextContent(`${texts.toCreate}60`);
    });
  });
});

// Data older than C-07 can hold two categories that differ only by case: the backend refuses to
// create a third one, or to guess which one a row means (C-19)
describe('ImportBottlesWizard - categories equal ignoring case', () => {
  const rhum = buildCategory({ id: 1, name: 'Rhum' });
  const upperRhum = buildCategory({ id: 2, name: 'RHUM' });
  const fileCategory = { ...samplePreview.categories[0]!.ref, name: 'rhum' };
  const ambiguousPreview: BottleImportPreviewResponse = {
    ...samplePreview,
    payload: { ...samplePreview.payload, categories: [fileCategory] },
    categories: [
      {
        ref: fileCategory,
        existingMatch: null,
        status: 'ambiguous',
        ambiguousMatches: [
          { id: 1, name: 'Rhum', type: 'SPIRIT', desiredStock: 1 },
          { id: 2, name: 'RHUM', type: 'SPIRIT', desiredStock: 1 },
        ],
      },
    ],
    bottles: [
      {
        ...samplePreview.bottles[0]!,
        ref: { ...samplePreview.bottles[0]!.ref, categoryName: 'rhum' },
      },
    ],
  };

  beforeEach(() => {
    mockApiResponse('get', '/api/categories', [rhum, upperRhum]);
  });

  function nextButton() {
    return screen.getAllByText('Next').at(-1)!.closest('button')!;
  }

  it('blocks the import until one of the matches is picked, then sends it', async () => {
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith(ambiguousPreview);

    expect(screen.getByText('Several matches')).toBeInTheDocument();
    expect(
      screen.getByText(
        /^Several existing ones differ only by case: .+\. Use one of them, or create it under another name\.$/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '1 category matches several existing ones that differ only by case: use one of them, or create it under another name.',
      ),
    ).toBeInTheDocument();
    expect(nextButton()).toBeDisabled();
    const matchSelect = screen.getByLabelText('Existing entry to use');
    expect(matchSelect).toHaveValue('');

    // The row's `rhum` holds no category yet
    expect(screen.getByLabelText('Category')).toHaveValue('');

    await user.selectOptions(matchSelect, 'RHUM');
    expect(
      screen.queryByText(
        '1 category matches several existing ones that differ only by case: use one of them, or create it under another name.',
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toHaveDisplayValue('RHUM');
    await user.click(nextButton());
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({
      resolutions: { categories: { rhum: { action: 'use_existing', existingId: 2 } } },
    });
  });

  // A row naming `Rhum` would go in `RHUM`, resolved for the file's `rhum`: the row sends the id (C-68)
  it('puts a row in the match the file category is not resolved to, by its id', async () => {
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith(ambiguousPreview);
    await user.selectOptions(screen.getByLabelText('Existing entry to use'), 'RHUM');

    const rowCategory = screen.getByLabelText('Category');
    expect(
      within(rowCategory)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['— Pick a category —', 'Rhum', 'RHUM']);
    await user.selectOptions(rowCategory, 'Rhum');
    expect(rowCategory).toHaveDisplayValue('Rhum');
    await user.click(nextButton());
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({
      resolutions: { bottles: { 0: { action: 'import', categoryId: 1 } } },
    });
  });

  it('creates it only under a name the matches do not hold', async () => {
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith(ambiguousPreview);

    await user.click(screen.getByText('Create'));
    const name = screen.getByLabelText('Name');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(
      /^Matches .+, which differ only by case: use one of them, or change this value\.$/,
    );
    expect(
      screen.getByText(
        '1 category matches several existing ones that differ only by case: use one of them, or create it under another name.',
      ),
    ).toBeInTheDocument();
    expect(nextButton()).toBeDisabled();

    // Back to "use existing": still no match picked
    await user.click(screen.getByText('Use existing'));
    expect(screen.getByLabelText('Existing entry to use')).toHaveValue('');
    expect(nextButton()).toBeDisabled();

    await user.click(screen.getByText('Create'));
    await user.type(screen.getByLabelText('Name'), ' blanc');
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('aria-invalid');
    await user.click(nextButton());
    expect(screen.getByText('Categories to create').nextSibling).toHaveTextContent('1');
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({
      resolutions: { categories: { rhum: { action: 'create', data: { name: 'rhum blanc' } } } },
    });
  });

  it('says that a category to create that exists ignoring case is used as it is, and not created', async () => {
    mockApiResponse('get', '/api/categories', [rhum]);
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...ambiguousPreview,
      categories: [
        {
          ref: fileCategory,
          existingMatch: { id: 1, name: 'Rhum', type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
      ],
    });

    await user.click(screen.getByText('Create'));
    const name = screen.getByLabelText('Name');
    expect(
      await screen.findByText(
        /^Already exists as ".+": it will be used as it is, and the other fields are ignored\.$/,
      ),
    ).toBeInTheDocument();
    expect(name).toHaveAccessibleDescription(
      /^Already exists as ".+": it will be used as it is, and the other fields are ignored\.$/,
    );
    expect(name).not.toHaveAttribute('aria-invalid');

    await user.click(nextButton());
    expect(screen.getByText('Categories to create').nextSibling).toHaveTextContent('0');
  });

  it('shows each row in the category the confirmation puts it in', async () => {
    mockApiResponse('get', '/api/categories', [rhum]);
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...ambiguousPreview,
      categories: [
        {
          ref: fileCategory,
          existingMatch: { id: 1, name: 'Rhum', type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
      ],
    });
    const rowCategory = screen.getByLabelText('Category');
    // The row sends the file's `rhum`, which the confirmation puts in `Rhum`
    expect(rowCategory).toHaveDisplayValue('Rhum');

    // Created under the name of the file, the category is the existing one: nothing to create
    await user.click(screen.getByText('Create'));
    expect(rowCategory).toHaveDisplayValue('Rhum');
    expect(
      within(rowCategory).queryByRole('option', { name: /will be created/ }),
    ).not.toBeInTheDocument();

    // Renamed, it is created, and the row goes in it
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Rhum agricole');
    expect(rowCategory).toHaveDisplayValue('Rhum agricole (will be created)');
    expect(
      within(rowCategory)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['— Pick a category —', 'Rhum', 'Rhum agricole (will be created)']);
  });

  it('puts a row in the existing category of the name the file category is created away from', async () => {
    mockApiResponse('get', '/api/categories', [rhum]);
    const confirmed = captureRequest('post', '/api/bottles/import/confirm');
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...ambiguousPreview,
      categories: [
        {
          ref: fileCategory,
          existingMatch: { id: 1, name: 'Rhum', type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
      ],
      payload: {
        ...ambiguousPreview.payload,
        bottles: [ambiguousPreview.bottles[0]!.ref, ambiguousPreview.bottles[0]!.ref],
      },
      bottles: [ambiguousPreview.bottles[0]!, ambiguousPreview.bottles[0]!],
    });
    await user.click(screen.getByText('Create'));
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Rhum agricole');

    const [movedRow, keptRow] = screen.getAllByLabelText('Category');
    await user.selectOptions(movedRow!, 'Rhum');
    expect(movedRow).toHaveDisplayValue('Rhum');
    expect(keptRow).toHaveDisplayValue('Rhum agricole (will be created)');
    await user.click(nextButton());
    await user.click(screen.getByText('Confirm import'));

    await screen.findByText('2 bottles imported');
    expect(await confirmed.body).toMatchObject({
      resolutions: {
        bottles: {
          0: { action: 'import', categoryId: 1 },
          1: { action: 'import', categoryName: 'rhum' },
        },
      },
    });
  });

  it('shows a row in the existing category its file category is created as, whose name another file category holds', async () => {
    const gin = buildCategory({ id: 3, name: 'Gin' });
    mockApiResponse('get', '/api/categories', [rhum, gin]);
    const ginCategory = { ...fileCategory, name: 'gin' };
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...ambiguousPreview,
      payload: { ...ambiguousPreview.payload, categories: [fileCategory, ginCategory] },
      categories: [
        {
          ref: fileCategory,
          existingMatch: { id: 1, name: 'Rhum', type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
        {
          ref: ginCategory,
          existingMatch: { id: 3, name: 'Gin', type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
      ],
      bottles: [
        {
          ...ambiguousPreview.bottles[0]!,
          ref: { ...ambiguousPreview.bottles[0]!.ref, categoryName: 'gin' },
        },
      ],
    });

    const [createRhum, createGin] = screen.getAllByText('Create');
    await user.click(createRhum!);
    await user.click(createGin!);
    const [rhumName, ginName] = screen.getAllByLabelText('Name');
    await user.clear(rhumName!);
    await user.type(rhumName!, 'Rhum agricole');
    await user.clear(ginName!);
    await user.type(ginName!, 'Rhum');

    // The confirmation finds `Rhum` for the `gin` category to create, and puts the row there
    expect(screen.getByLabelText('Category')).toHaveDisplayValue('Rhum');
  });
});

// A single 80-character word from the file must stay whole and usable inside its card (E-101)
describe('ImportBottlesWizard - long names without spaces', () => {
  const longName =
    'RhumAgricoleExtraVieuxCaskStrengthEditionSpecialeMillessimeDistillerieMartinique';
  const longMatched =
    'WhiskySingleMaltTourbeFutsDeSherryOlorosoEditionLimiteeDistillerieDesHighlands80';

  const buildLongPreview = (): BottleImportPreviewResponse => {
    const categoryRef = { ...samplePreview.categories[0]!.ref, name: longName };
    const bottleRef = {
      ...samplePreview.bottles[0]!.ref,
      name: longName,
      categoryName: longName,
    };
    return {
      payload: { version: 1, categories: [categoryRef], bottles: [bottleRef] },
      categories: [{ ref: categoryRef, existingMatch: null, status: 'missing' }],
      bottles: [
        {
          ref: bottleRef,
          needsCategory: false,
          potentialDuplicates: [
            {
              id: 99,
              name: longName,
              capacityMl: 700,
              categoryName: longName,
              remainingPercent: 50,
            },
          ],
        },
      ],
      errors: [],
      warnings: [],
    };
  };

  const LOCALE_LABELS = {
    en: {
      preview: { next: 'Next', bottles: 'Bottles' },
      categories: 'Categories',
      toCreate: 'To create',
      nameLabel: 'Name',
      categoryLabel: 'Category',
      willCreate: 'will be created',
      duplicate: '1 existing duplicate',
      skip: (name: string) => `Skip ${name}`,
      restore: (name: string) => `Restore ${name}`,
      confirmTitle: 'Import summary',
      confirmButton: 'Confirm import',
      imported: '2 bottles imported',
    },
    fr: {
      preview: { next: 'Suivant', bottles: 'Bouteilles' },
      categories: 'Catégories',
      toCreate: 'À créer',
      nameLabel: 'Nom',
      categoryLabel: 'Catégorie',
      willCreate: 'à créer',
      duplicate: '1 doublon existant',
      skip: (name: string) => `Ignorer ${name}`,
      restore: (name: string) => `Réactiver ${name}`,
      confirmTitle: "Résumé de l'import",
      confirmButton: "Confirmer l'import",
      imported: '2 bouteilles importées',
    },
  } as const;

  const expectWrapsWithoutClipping = (element: HTMLElement, wrapClass: string) => {
    expect(element).toHaveClass(wrapClass);
    expect(element).not.toHaveClass('overflow-hidden');
    expect(element).not.toHaveClass('truncate');
  };

  // Guards the intrinsic group contract (min-content basis, fit-content cap, priority grow > 1)
  // without pinning an arbitrary grow value or the surrounding markup.
  const expectPriorityBadgeGroup = (group: HTMLElement) => {
    expect(group).toHaveClass('basis-[min-content]', 'max-w-fit');
    const hasPriorityGrow = group.className.split(/\s+/).some((cls) => {
      const match = /^grow-(?:\[(\d+)\]|(\d+))$/.exec(cls);
      return match !== null && Number(match[1] ?? match[2]) > 1;
    });
    expect(hasPriorityGrow).toBe(true);
  };

  it.each(['en', 'fr'] as const)(
    'keeps the whole 80-character name, badges and controls usable through confirmation in %s',
    async (locale) => {
      await i18n.changeLanguage(locale);
      const labels = LOCALE_LABELS[locale];
      const confirmed = captureRequest('post', '/api/bottles/import/confirm');
      render(<ImportBottlesWizard onClose={() => undefined} />);
      const user = await previewWith(buildLongPreview(), labels.preview);

      const categoriesSection = screen
        .getByRole('heading', { name: labels.categories })
        .closest('section')!;
      const bottlesSection = screen
        .getByRole('heading', { name: labels.preview.bottles })
        .closest('section')!;

      const categoryName = within(categoriesSection).getByText(longName);
      expectWrapsWithoutClipping(categoryName, 'wrap-break-word');
      const categoryBadge = within(categoriesSection).getByText(labels.toCreate);
      expectPriorityBadgeGroup(categoryBadge.parentElement!);
      expect(within(categoriesSection).getByLabelText(labels.nameLabel)).toHaveValue(longName);

      const bottleName = within(bottlesSection).getByText(longName);
      expectWrapsWithoutClipping(bottleName, 'wrap-break-word');
      const capacity = within(bottlesSection).getByText('700 ml');
      const quantity = within(bottlesSection).getByText('×2');
      const duplicate = within(bottlesSection).getByText(labels.duplicate);
      const bottleMetaGroup = capacity.parentElement!;
      expect(quantity.parentElement).toBe(bottleMetaGroup);
      expect(duplicate.parentElement).toBe(bottleMetaGroup);
      expect(bottleMetaGroup).not.toBe(bottleName.parentElement);
      expectPriorityBadgeGroup(bottleMetaGroup);
      expect(within(bottlesSection).getByLabelText(labels.categoryLabel)).toHaveDisplayValue(
        `${longName} (${labels.willCreate})`,
      );

      // Skip and restore remain reachable by the full bottle name
      const skipButton = within(bottlesSection).getByRole('button', {
        name: labels.skip(longName),
      });
      await user.click(skipButton);
      const restoreButton = within(bottlesSection).getByRole('button', {
        name: labels.restore(longName),
      });
      expect(restoreButton).toHaveAttribute('aria-pressed', 'true');
      await user.click(restoreButton);

      await user.click(screen.getAllByText(labels.preview.next).at(-1)!);
      expect(screen.getByText(labels.confirmTitle)).toBeInTheDocument();
      await user.click(screen.getByText(labels.confirmButton));
      await screen.findByText(labels.imported);
      expect(await confirmed.body).toMatchObject({
        resolutions: {
          categories: { [longName.toLowerCase()]: { action: 'create', data: { name: longName } } },
          bottles: { 0: { action: 'import', categoryName: longName } },
        },
      });
    },
  );

  it('keeps long names whole and wrappable in ambiguous matches, existing-name hints and collision errors', async () => {
    const existingA = buildCategory({ id: 1, name: longName });
    const existingB = buildCategory({ id: 2, name: longName.toUpperCase() });
    const existingMatched = buildCategory({ id: 3, name: longMatched });
    mockApiResponse('get', '/api/categories', [existingA, existingB, existingMatched]);

    const matchedRef = { ...samplePreview.categories[0]!.ref, name: longMatched };
    const ambigRef = { ...samplePreview.categories[0]!.ref, name: longName.toLowerCase() };
    render(<ImportBottlesWizard onClose={() => undefined} />);
    const user = await previewWith({
      ...buildLongPreview(),
      payload: {
        ...samplePreview.payload,
        categories: [matchedRef, ambigRef],
      },
      categories: [
        {
          ref: matchedRef,
          existingMatch: { id: 3, name: longMatched, type: 'SPIRIT', desiredStock: 1 },
          status: 'matched',
        },
        {
          ref: ambigRef,
          existingMatch: null,
          status: 'ambiguous',
          ambiguousMatches: [
            { id: 1, name: longName, type: 'SPIRIT', desiredStock: 1 },
            { id: 2, name: longName.toUpperCase(), type: 'SPIRIT', desiredStock: 1 },
          ],
        },
      ],
    });

    const ambiguousNotice = screen.getByText(
      `Several existing ones differ only by case: ${longName}, ${longName.toUpperCase()}. Use one of them, or create it under another name.`,
    );
    expectWrapsWithoutClipping(ambiguousNotice.parentElement!, 'wrap-anywhere');
    expect(ambiguousNotice).not.toHaveClass('overflow-hidden');
    expect(ambiguousNotice).not.toHaveClass('truncate');

    // Picking one of the long existing matches resolves the ambiguity
    const matchSelect = screen.getByLabelText('Existing entry to use');
    await user.selectOptions(matchSelect, longName);
    expect(matchSelect).toHaveDisplayValue(longName);

    const [createMatched, createAmbiguous] = screen.getAllByRole('button', { name: 'Create' });
    await user.click(createMatched!);
    await user.click(createAmbiguous!);

    const hint = screen.getByText(
      `Already exists as "${longMatched}": it will be used as it is, and the other fields are ignored.`,
    );
    expectWrapsWithoutClipping(hint.parentElement!, 'wrap-anywhere');

    const collisionError = screen.getByText(
      `Matches ${longName}, ${longName.toUpperCase()}, which differ only by case: use one of them, or change this value.`,
    );
    expectWrapsWithoutClipping(collisionError.parentElement!, 'wrap-anywhere');
  });
});

describe('bottle import recovery', () => {
  const confirm = '/api/bottles/import/confirm';
  const preview = '/api/bottles/import/preview';
  const button = (name: string) => screen.getByRole('button', { name });
  const focused = (name: string) => expect(screen.getByRole('region', { name })).toHaveFocus();

  it('keeps focus during translation and moves it off Next before another Enter', async () => {
    const release = holdApiResponse('post', preview, samplePreview);
    const attempts = captureRequest('post', confirm);
    const user = userEvent.setup();
    render(<ImportBottlesWizard onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    await user.upload(fileInput(), new File(['x'], 'bottles.json'));
    await user.click(button('Next'));
    focused('Loading...');
    release();
    const name = await screen.findByLabelText('Name');
    focused('Check the rows');
    await user.clear(name);
    await user.keyboard('Rh');
    await act(() => i18n.changeLanguage('fr'));
    expect(screen.getByRole('region', { name: 'Vérifier les lignes' })).toContainElement(name);
    expect(name).toHaveFocus();
    await user.keyboard('um');
    expect(name).toHaveValue('Rhum');
    await act(() => i18n.changeLanguage('en'));
    expect(name).toHaveFocus();
    for (const keys of ['{Enter}{Enter}', '{Enter>6/}']) {
      button('Next').focus();
      await user.keyboard(keys);
      focused('Import summary');
      expect(attempts.count()).toBe(0);
      await user.click(button('Back'));
      focused('Check the rows');
    }
    await user.click(button('Back'));
    focused('Choose a file');
    expect(screen.getByRole('dialog')).toBe(dialog);
  });

  it.each([400, 409, 413, 429])(
    'keeps the edited category, skipped row and file on %i and submits only the correction',
    async (status) => {
      const attempts: unknown[] = [];
      server.use(
        http.post(confirm, async ({ request }) => {
          attempts.push(await readJsonObject(request));
          return attempts.length === 1
            ? errorResponse(status, 'Invalid category')
            : HttpResponse.json(importDone);
        }),
      );
      const stock = captureRequest('get', '/api/bottles');
      const onImported = vi.fn();
      render(<ImportBottlesWizard onClose={vi.fn()} onImported={onImported} />);
      focused('Choose a file');
      const row = samplePreview.bottles[0]!;
      const other = { ...row, ref: { ...row.ref, name: 'Gin' } };
      const data = {
        ...samplePreview,
        payload: { ...samplePreview.payload, bottles: [row.ref, other.ref] },
        bottles: [row, other],
      };
      const user = await previewWith(data);
      focused('Check the rows');
      await user.type(screen.getByLabelText('Name'), ' Reserve');
      expect(screen.getByLabelText('Name')).toHaveFocus();
      await user.click(button('Skip Gin'));
      await user.click(button('Next'));
      focused('Import summary');
      await user.keyboard('{Enter}');
      expect(attempts).toHaveLength(0);
      await user.click(button('Confirm import'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Invalid category');
      focused('Import error');
      expect(onImported).not.toHaveBeenCalled();
      expect(stock.count()).toBe(0);
      await user.click(button('Edit choices'));
      focused('Check the rows');
      expect(screen.getByLabelText('Name')).toHaveValue('Rhum Reserve');
      expect(button('Restore Gin')).toHaveAttribute('aria-pressed', 'true');
      expect(attempts).toHaveLength(1);
      await user.type(screen.getByLabelText('Name'), ' Gold');
      await user.click(button('Next'));
      await user.click(button('Confirm import'));
      await screen.findByText('2 bottles imported');
      focused('2 bottles imported');
      expect(attempts).toHaveLength(2);
      expect(attempts[1]).toMatchObject({
        payload: data.payload,
        resolutions: {
          categories: { rhum: { action: 'create', data: { name: 'Rhum Reserve Gold' } } },
          bottles: { '1': { action: 'skip' } },
        },
      });
      expect(onImported).toHaveBeenCalledTimes(1);
    },
  );

  it('protects only presses continuing a gesture from the previous step', async () => {
    render(<ImportBottlesWizard onClose={vi.fn()} />);
    const user = await previewWith(samplePreview);
    const dialog = screen.getByRole('dialog');
    await user.click(button('Next'));
    focused('Import summary');
    // The old button's position can now be over the dialog itself.
    expect(fireEvent.mouseDown(dialog, { detail: 2 })).toBe(false);
    expect(fireEvent.mouseDown(dialog, { detail: 3 })).toBe(false);
    expect(fireEvent.mouseDown(dialog, { detail: 1 })).toBe(true);
    focused('Import summary');
    expect(fireEvent.mouseDown(dialog, { detail: 2 })).toBe(true);
    await user.click(button('Back'));
    focused('Check the rows');
    expect(fireEvent.mouseDown(dialog, { detail: 2 })).toBe(false);
    const name = screen.getByLabelText('Name');
    expect(fireEvent.mouseDown(name, { detail: 1 })).toBe(true);
    expect(fireEvent.mouseDown(name, { detail: 2 })).toBe(true);
  });

  it('ignores a double click and closes off Back while a confirmation is pending', async () => {
    const release = holdApiResponse('post', confirm, importDone);
    const attempts = captureRequest('post', confirm);
    render(<ImportBottlesWizard onClose={vi.fn()} />);
    const user = await previewWith(samplePreview);
    await user.click(button('Next'));
    fireEvent.click(button('Confirm import'), { detail: 2 });
    focused('Import summary');
    expect(attempts.count()).toBe(0);
    await user.dblClick(button('Confirm import'));
    focused('Importing...');
    expect(screen.queryByText('Back')).not.toBeInTheDocument();
    expect(attempts.count()).toBe(1);
    release();
    await screen.findByText('2 bottles imported');
    expect(attempts.count()).toBe(1);
  });

  it.each([
    {
      language: 'en',
      next: 'Next',
      confirm: 'Confirm import',
      warning: 'Import outcome unknown',
      stock: 'First stock check for “stock.csv”',
      counts: 'Total recorded 2 · Available 2 · Empty in history 0',
      again: 'Preview again',
      duplicates: '2 existing duplicates',
      rows: 'Check the rows',
      summary: 'Import summary',
      warningTitle: 'Potential duplicates detected',
    },
    {
      language: 'fr',
      next: 'Suivant',
      confirm: "Confirmer l'import",
      warning: 'Résultat de l’import incertain',
      stock: 'Premier relevé du stock pour « stock.csv »',
      counts: 'Total enregistré 2 · Disponibles 2 · Vides dans l’historique 0',
      again: 'Nouvel aperçu',
      duplicates: '2 doublons existants',
      rows: 'Vérifier les lignes',
      summary: "Résumé de l'import",
      warningTitle: 'Doublons potentiels détectés',
    },
  ])(
    'shows the written stock before a new preview after losing the response in $language',
    async (labels) => {
      await i18n.changeLanguage(labels.language);
      const client = createTestQueryClient();
      client.setDefaultOptions({ queries: { staleTime: Infinity, retry: false } });
      client.setQueryData(qk.bottles, { bottles: [], version: 'old' });
      const stock: ReturnType<typeof buildBottle>[] = [];
      const calls: string[] = [];
      const category = buildCategory({ id: 42, name: 'Rhum' });
      server.use(
        http.post(preview, () => {
          calls.push('preview');
          const potentialDuplicates = stock.map(({ id, name, capacityMl, remainingPercent }) => ({
            id,
            name,
            capacityMl,
            remainingPercent,
            categoryName: category.name,
          }));
          return HttpResponse.json({
            ...samplePreview,
            bottles: [{ ...samplePreview.bottles[0]!, potentialDuplicates }],
          });
        }),
        http.post(confirm, () => {
          calls.push('confirm');
          for (let i = 0; i < 2; i++) stock.push(buildBottle({ name: 'Havana 7', category }));
          return HttpResponse.error();
        }),
        http.get('/api/bottles', () => {
          calls.push('stock');
          return HttpResponse.json(stock, { headers: { 'X-Stock-Version': 'new' } });
        }),
      );
      const append = vi.spyOn(FormData.prototype, 'append');
      const file = new File(['stock'], 'stock.csv');
      const onImported = vi.fn();
      const user = userEvent.setup();
      const { container } = render(
        <ImportBottlesWizard onClose={vi.fn()} onImported={onImported} />,
        { queryClient: client },
      );
      await user.upload(fileInput(), file);
      await user.click(button(labels.next));
      await user.click(await screen.findByRole('button', { name: labels.next }));
      await user.dblClick(button(labels.confirm));
      await screen.findByText(labels.stock);
      focused(labels.warning);
      expect(screen.getByRole('alert')).toHaveTextContent(labels.warning);
      expect(screen.getByRole('listitem')).toHaveTextContent('Havana 7 · 700 ml · Rhum');
      expect(screen.getByRole('listitem')).toHaveTextContent(labels.counts);
      expect(screen.queryByText(labels.confirm)).not.toBeInTheDocument();
      expect(calls).toEqual(['preview', 'confirm', 'stock']);
      expect(client.getQueryData(qk.bottles)).toEqual({ bottles: stock, version: 'new' });
      expect(onImported).not.toHaveBeenCalled();
      expect(await axe(container)).toHaveNoViolations();
      await user.click(button(labels.again));
      await screen.findByText(labels.duplicates);
      focused(labels.rows);
      expect(append).toHaveBeenLastCalledWith('file', file);
      await user.click(button(labels.next));
      focused(labels.summary);
      expect(screen.getByText(labels.warningTitle)).toBeInTheDocument();
      expect(calls).toEqual(['preview', 'confirm', 'stock', 'preview']);
      expect(stock).toHaveLength(2);
    },
  );

  it.each(['success', 'uncertain'])(
    'replaces an older in-flight page read and refreshes dependencies after %s',
    async (outcome) => {
      const client = createTestQueryClient();
      const release = holdApiResponse('get', '/api/bottles', [buildBottle({ name: 'Old stock' })]);
      const old = captureRequest('get', '/api/bottles');
      for (const key of [qk.shortages, qk.menus, qk.availability]) client.setQueryData(key, []);
      renderWithFeedback(<BottlesPage />, { queryClient: client });
      await waitFor(() => expect(old.count()).toBe(1));
      await userEvent.click(button('Import'));
      const user = await previewWith(samplePreview);
      const updated =
        outcome === 'success'
          ? [buildBottle({ name: 'Havana 7' }), buildBottle({ name: 'Havana 7' })]
          : [];
      if (outcome === 'uncertain') mockApiError('post', confirm, 500, 'Unexpected error');
      mockApiResponse('get', '/api/bottles', updated);
      const categories = captureRequest('get', '/api/categories');
      const types = captureRequest('get', '/api/category-types');
      const stock = captureRequest('get', '/api/bottles');
      await user.click(button('Next'));
      await user.click(button('Confirm import'));
      await screen.findByText(
        outcome === 'success'
          ? '2 bottles imported'
          : 'No bottles with the same name and capacity were recorded at the time of this check.',
      );
      release();
      await waitFor(() => expect(stock.count()).toBe(1));
      expect(categories.count()).toBe(1);
      expect(types.count()).toBe(1);
      for (const key of [qk.shortages, qk.menus, qk.availability])
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      await user.click(screen.getByText('Close'));
      expect(client.getQueryData(qk.bottles)).toEqual({ bottles: updated, version: '' });
    },
  );

  it.each([500, 504, 204])(
    'blocks confirmation on %i and a failed stock read, even if the next preview fails',
    async (status) => {
      if (status === 204) server.use(http.post(confirm, () => new HttpResponse(null, { status })));
      else mockApiError('post', confirm, status, 'Server unavailable');
      const attempts = captureRequest('post', confirm);
      let reads = 0;
      server.use(
        http.get('/api/bottles', () => {
          reads++;
          if (reads === 1) return HttpResponse.error();
          return HttpResponse.json([
            buildBottle({ name: 'Havana 7', category: buildCategory({ name: 'Rum' }) }),
            buildBottle({ name: 'Havana 7', capacityMl: 500 }),
          ]);
        }),
      );
      render(<ImportBottlesWizard onClose={vi.fn()} />);
      const user = await previewWith(samplePreview);
      await user.click(button('Next'));
      await user.click(button('Confirm import'));
      await screen.findByText('Check stock again');
      focused('Could not check stock. Check it again before requesting a new preview.');
      expect(screen.queryByText('Preview again')).not.toBeInTheDocument();
      expect(screen.queryByText('Confirm import')).not.toBeInTheDocument();
      expect(reads).toBe(1);
      await user.click(button('Check stock again'));
      await screen.findByText('First stock check for “bottles.json”');
      expect(reads).toBe(2);
      expect(screen.getByRole('listitem')).toHaveTextContent('Havana 7 · 700 ml · Rum');
      expect(screen.getByRole('list')).not.toHaveTextContent('500 ml');
      mockApiError('post', preview, 400, 'Invalid file');
      await user.click(button('Preview again'));
      await screen.findByText('Invalid file');
      focused('Invalid file');
      expect(screen.getByText('bottles.json')).toBeInTheDocument();
      expect(screen.queryByText('Confirm import')).not.toBeInTheDocument();
      expect(attempts.count()).toBe(1);
    },
  );
});
