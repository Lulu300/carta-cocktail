import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';
import { render as renderPlain, screen, waitFor, within } from '../../test/test-utils';
import { clearToasts, renderWithFeedback as render } from '../../test/feedback';
import userEvent from '@testing-library/user-event';
import { mockDownload } from '../../test/download';
import { server } from '../../test/msw/server';
import { captureRequest, mockApiError, mockApiResponse } from '../../test/msw/utils';
import i18n from '../../i18n';
import '../../i18n/admin';
import type { CocktailExportFormat, MissingExportSources } from '../../types';
import ExportCocktailButton from './ExportCocktailButton';
import Toaster from './Toaster';

const piñaColada: CocktailExportFormat = {
  version: 1,
  exportedAt: '2024-01-01',
  cocktail: {
    name: 'Piña Colada',
    description: null,
    notes: null,
    tags: [],
    ingredients: [],
    instructions: [],
  },
};

/** The export endpoints name the file in Content-Disposition, accents removed. */
function mockExport(path: string) {
  server.use(
    http.get(path, () =>
      HttpResponse.json(piñaColada, {
        headers: { 'Content-Disposition': 'attachment; filename="cocktail-pina-colada.json"' },
      }),
    ),
  );
}

// Two lines of the recipe have no usable source
const missingSources: MissingExportSources = {
  cocktails: [
    {
      id: 7,
      name: 'Daiquiri',
      lines: [
        { line: 1, sourceType: 'CATEGORY', quantity: 1.5, unitAbbreviation: 'cl' },
        { line: 3, sourceType: 'INGREDIENT', quantity: 2, unitAbbreviation: 'dash' },
      ],
    },
  ],
};

let downloads: string[];

beforeEach(() => {
  // The router reads the address of the page, which outlives a test
  window.history.replaceState(null, '', '/');
  downloads = mockDownload();
});

// The shared setup restores English once the page is unmounted: doing it here would update a
// mounted page outside act().
afterEach(() => {
  clearToasts();
  vi.restoreAllMocks();
});

describe('ExportCocktailButton', () => {
  it('downloads the admin export under the name given by the server', async () => {
    const user = userEvent.setup();
    mockExport('/api/cocktails/:id/export');
    const request = captureRequest('get', '/api/cocktails/:id/export');
    render(<ExportCocktailButton cocktailId={1} />);

    await user.click(screen.getByTitle('Export'));

    expect((await request.url).pathname).toBe('/api/cocktails/1/export');
    await waitFor(() => expect(downloads).toEqual(['cocktail-pina-colada.json']));
  });

  it('saves the recipe as indented JSON', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.mocked(URL.createObjectURL);
    mockExport('/api/cocktails/:id/export');
    render(<ExportCocktailButton cocktailId={1} />);

    await user.click(screen.getByTitle('Export'));

    await waitFor(() => expect(downloads).toHaveLength(1));
    const saved = createObjectURL.mock.calls[0]![0]!;
    expect(saved).toBeInstanceOf(Blob);
    if (saved instanceof Blob) {
      expect(saved.type).toBe('application/json');
      expect(await saved.text()).toBe(JSON.stringify(piñaColada, null, 2));
    }
  });

  it('uses the public export when isPublic', async () => {
    const user = userEvent.setup();
    mockExport('/api/public/cocktails/:id/export');
    const request = captureRequest('get', '/api/public/cocktails/:id/export');
    render(<ExportCocktailButton cocktailId={7} isPublic />);

    await user.click(screen.getByTitle('Export'));

    expect((await request.url).pathname).toBe('/api/public/cocktails/7/export');
    await waitFor(() => expect(downloads).toEqual(['cocktail-pina-colada.json']));
  });

  it('is a named icon button with a 44 px target by default', () => {
    render(<ExportCocktailButton cocktailId={1} />);
    expect(screen.getByRole('button', { name: 'Export' })).toHaveClass('min-w-11', 'min-h-11');
  });

  it('uses the custom className when provided', () => {
    render(<ExportCocktailButton cocktailId={1} className="custom-class" />);
    expect(screen.getByTitle('Export')).toHaveClass('custom-class');
  });

  it.each([
    ['admin', false, '/api/cocktails/:id/export'],
    ['public', true, '/api/public/cocktails/:id/export'],
  ])(
    'reports a failed %s export in a toast and downloads nothing',
    async (_name, isPublic, path) => {
      const user = userEvent.setup();
      mockApiError('get', path, 404, 'Cocktail not found');
      render(<ExportCocktailButton cocktailId={1} isPublic={isPublic} />);

      await user.click(screen.getByTitle('Export'));

      expect(await screen.findByRole('alert')).toHaveTextContent(/\S/);
      expect(downloads).toEqual([]);
    },
  );

  describe('when recipe lines lost their source', () => {
    function renderButton(isPublic: boolean) {
      const path = isPublic ? '/api/public/cocktails/:id/export' : '/api/cocktails/:id/export';
      mockApiResponse('get', path, { error: 'Not possible', details: missingSources }, 409);
      render(
        <Routes>
          <Route path="/" element={<ExportCocktailButton cocktailId={7} isPublic={isPublic} />} />
          <Route path="/admin/cocktails/7" element={<p>recipe form</p>} />
        </Routes>,
      );
    }

    it.each([
      ['admin', false],
      ['public', true],
    ])('names each line and opens the recipe from the %s page', async (_name, isPublic) => {
      const user = userEvent.setup();
      renderButton(isPublic);

      await user.click(screen.getByTitle('Export'));

      const dialog = await screen.findByRole('alertdialog', {
        name: 'Lines to repair before the export',
      });
      expect(dialog).toHaveAccessibleDescription(/choose a source for each line or remove it/);
      expect(within(dialog).getByText('Row 2: category not found (1.5 cl)')).toBeInTheDocument();
      expect(within(dialog).getByText('Row 4: ingredient not found (2 dash)')).toBeInTheDocument();
      expect(screen.queryByText('Not possible')).not.toBeInTheDocument();
      expect(downloads).toEqual([]);

      await user.click(within(dialog).getByRole('button', { name: 'Edit “Daiquiri”' }));
      expect(await screen.findByText('recipe form')).toBeInTheDocument();
    });

    it('stays on the page when the dialog is cancelled', async () => {
      const user = userEvent.setup();
      renderButton(false);

      await user.click(screen.getByTitle('Export'));
      await user.click(await screen.findByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByTitle('Export')).toBeInTheDocument();
      expect(screen.queryByText('recipe form')).not.toBeInTheDocument();
    });

    it('speaks French', async () => {
      const user = userEvent.setup();
      await i18n.changeLanguage('fr');
      renderButton(false);

      await user.click(screen.getByTitle('Exporter'));

      const dialog = await screen.findByRole('alertdialog', {
        name: 'Lignes à réparer avant l’export',
      });
      expect(within(dialog).getByText('Ligne 2 : catégorie introuvable (1,5 cl)')).toBeVisible();
      expect(within(dialog).getByRole('button', { name: 'Modifier « Daiquiri »' })).toBeVisible();
    });

    it('opens the repair dialog on a public page without an outer ConfirmProvider', async () => {
      const user = userEvent.setup();
      mockApiResponse(
        'get',
        '/api/public/cocktails/:id/export',
        { error: 'Not possible', details: missingSources },
        409,
      );
      renderPlain(<ExportCocktailButton cocktailId={7} isPublic />);

      await user.click(screen.getByTitle('Export'));

      expect(
        await screen.findByRole('alertdialog', { name: 'Lines to repair before the export' }),
      ).toBeInTheDocument();
    });

    it('shows the error toast on a public page with the root Toaster and without ConfirmProvider', async () => {
      const user = userEvent.setup();
      mockApiError('get', '/api/public/cocktails/:id/export', 500, 'Export failed');
      renderPlain(
        <>
          <ExportCocktailButton cocktailId={7} isPublic />
          <Toaster />
        </>,
      );

      await user.click(screen.getByTitle('Export'));

      expect(await screen.findByRole('alert')).toHaveTextContent('Export failed');
    });
  });
});
