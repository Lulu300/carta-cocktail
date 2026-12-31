import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { act, fireEvent, screen, waitFor, within } from '../../test/test-utils';
import { button, escapeDialog, openPage } from '../../test/unsavedChanges';
import { getFileInput } from '../../test/fileInput';
import { captureRequest, mockApiResponse } from '../../test/msw/utils';
import { axe } from '../../test/axe';
import i18n from '../../i18n';
import CocktailsPage from '../../pages/admin/CocktailsPage';

// Real archives: the other wizard tests replace JSZip, which hides folders and binary entries.

const LANGUAGES = [
  {
    language: 'en',
    open: 'Import',
    next: 'Next',
    back: 'Back',
    stay: 'Stay',
    discard: 'Discard',
    noDependencies: 'No dependencies to resolve',
    twoOfFive: '2 recipes accepted · 3 JSON files ignored',
    oneOfTwo: '1 recipe accepted · 1 JSON file ignored',
    invalidFile: 'Invalid JSON file',
    noJson: 'No JSON files found in the ZIP',
    noRecipe: 'No valid recipes found in the ZIP',
    unreadable: 'Unable to read ZIP file',
  },
  {
    language: 'fr',
    open: 'Importer',
    next: 'Suivant',
    back: 'Retour',
    stay: 'Rester',
    discard: 'Abandonner',
    noDependencies: 'Aucune dépendance à résoudre',
    twoOfFive: '2 recettes acceptées · 3 fichiers JSON écartés',
    oneOfTwo: '1 recette acceptée · 1 fichier JSON écarté',
    invalidFile: 'Fichier JSON invalide',
    noJson: 'Aucun fichier JSON trouvé dans le ZIP',
    noRecipe: 'Aucune recette valide trouvée dans le ZIP',
    unreadable: 'Impossible de lire le fichier ZIP',
  },
];

const PREVIEW = '/api/cocktails/import/preview';
const MARKER = 'faulty-content-marker';

const recipe = (name: string) =>
  JSON.stringify({ version: 1, cocktail: { name, ingredients: [], instructions: [] } });

const MIXED = {
  'a.json': recipe('Mai Tai'),
  'sub/b.json': recipe('Fizz'),
  'sub/broken.json': `{${MARKER}`,
  'other/shape.json': JSON.stringify({ version: 2, note: MARKER }),
  // The Finder adds such a binary companion next to each file
  '__MACOSX/sub/._b.json': `\u0000\u0005\u0016\u0007${MARKER}`,
  // Never candidates: the count must not include them
  'UPPER.JSON': '{broken',
  'notes.txt': 'notes',
};
const MIXED_IGNORED = ['sub/broken.json', 'other/shape.json', '__MACOSX/sub/._b.json'];
const ONE_IGNORED = { 'sour.json': recipe('Sour'), 'old/sour.json': '{}' };

async function archive(entries: Record<string, string>, name = 'recipes.zip') {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries)) zip.file(path, content);
  return new File([await zip.generateAsync({ type: 'arraybuffer' })], name);
}

/** The next archive, which must be MIXED, stays unread until the test releases it. */
function holdNextArchive() {
  const load = JSZip.loadAsync;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const spy = vi.spyOn(JSZip, 'loadAsync').mockImplementationOnce(async (data) => {
    await held;
    const zip = await load(data);
    for (const entry of Object.values(zip.files)) vi.spyOn(entry, 'async');
    return zip;
  });
  return {
    started: () => waitFor(() => expect(spy).toHaveBeenCalled()),
    // An open archive is not read yet: wait for the wizard's own reads of the five JSON files.
    release: () =>
      act(async () => {
        release();
        const zip: JSZip = await spy.mock.results[0]!.value;
        const reads = Object.values(zip.files).flatMap((entry) =>
          vi.mocked(entry.async).mock.results.map(({ value }) => value),
        );
        expect(await Promise.all(reads)).toEqual(Object.values(MIXED).slice(0, 5));
      }),
  };
}

const wizard = () => within(screen.getByRole('dialog'));
const report = () => wizard().queryByRole('status');
const ignoredNames = () =>
  within(wizard().getByRole('status'))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

function drop(file: File) {
  fireEvent.drop(wizard().getByRole('button', { name: /JSON/ }), {
    dataTransfer: { files: [file] },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(LANGUAGES)('ignored files of a recipe archive ($language)', (text) => {
  beforeEach(async () => {
    await i18n.changeLanguage(text.language);
  });

  async function openWizard() {
    const user = openPage('', { dashboard: <CocktailsPage /> });
    await user.click(button(text.open));
    return user;
  }

  async function openWith(file: File) {
    const user = await openWizard();
    await user.upload(getFileInput(), file);
    await wizard().findByRole('button', { name: text.next });
    return user;
  }

  it('names every ignored JSON file and gives both counts before going on', async () => {
    mockApiResponse('post', PREVIEW, null);
    const previews = captureRequest('post', PREVIEW);
    await openWith(await archive(MIXED));

    expect(wizard().getByText('Mai Tai')).toBeVisible();
    expect(wizard().getByText('Fizz')).toBeVisible();
    expect(report()).toHaveTextContent(text.twoOfFive);
    expect(ignoredNames()).toEqual(MIXED_IGNORED);
    expect(document.body).not.toHaveTextContent(MARKER);
    expect(document.body).not.toHaveTextContent('UPPER.JSON');
    expect(document.body).not.toHaveTextContent('notes.txt');
    expect(
      report()!.compareDocumentPosition(button(text.next)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(previews.count()).toBe(0);
    expect(await axe(screen.getByRole('dialog'))).toHaveNoViolations();
  });

  it('uses the singular next to the preview of a single recipe', async () => {
    await openWith(await archive(ONE_IGNORED));

    expect(report()).toHaveTextContent(text.oneOfTwo);
    expect(ignoredNames()).toEqual(['old/sour.json']);
  });

  it('tells apart files with the same name in two folders', async () => {
    await openWith(await archive({ 'a.json': recipe('Sour'), 'x/r.json': '{}', 'y/r.json': '[]' }));

    expect(ignoredNames()).toEqual(['x/r.json', 'y/r.json']);
  });

  it('shows a long name in full and lets the keyboard scroll a long list', async () => {
    const long = `deep/${'longname'.repeat(25)}.json`;
    const others = Array.from({ length: 99 }, (_, index) => `many/${index}.json`);
    await openWith(
      await archive({
        'a.json': recipe('Sour'),
        [long]: '{}',
        ...Object.fromEntries(others.map((name) => [name, '{}'])),
      }),
    );

    expect(ignoredNames()).toEqual([long, ...others]);
    const list = within(report()!).getByRole('list');
    expect(list).toHaveClass('wrap-anywhere', 'overflow-y-auto');
    expect(list).toHaveAttribute('tabindex', '0');
    expect(list).toHaveAccessibleName();
  });

  it('shows no report when nothing was ignored', async () => {
    await openWith(await archive({ 'a.json': recipe('Sour'), 'notes.txt': 'notes' }));

    expect(wizard().getByText('Sour')).toBeVisible();
    expect(report()).toBeNull();
  });

  it.each([
    ['no JSON file', { 'folder.json/notes.txt': 'notes' }, text.noJson],
    ['only invalid files', { 'a.json': '{', 'sub/b.json': '{}' }, text.noRecipe],
  ])('only reports the global error of an archive with %s', async (_case, entries, message) => {
    await openWizard();
    drop(await archive(entries));

    expect(await wizard().findByRole('alert')).toHaveTextContent(message);
    expect(report()).toBeNull();
    expect(wizard().queryByRole('button', { name: text.next })).toBeNull();
  });

  it('only reports the global error when an entry cannot be read', async () => {
    const zip = await JSZip.loadAsync(await archive(MIXED));
    vi.spyOn(zip.files['a.json']!, 'async').mockRejectedValue(new Error('Corrupted'));
    vi.spyOn(JSZip, 'loadAsync').mockResolvedValueOnce(zip);
    await openWizard();
    drop(new File(['zip'], 'recipes.zip'));

    expect(await wizard().findByRole('alert')).toHaveTextContent(text.unreadable);
    expect(report()).toBeNull();
  });

  it('keeps the report when coming back from the next step', async () => {
    mockApiResponse('post', PREVIEW, {
      cocktail: { name: 'Mai Tai', alreadyExists: false },
      categories: [],
      ingredients: [],
      units: [],
      bottles: [],
      negativeQuantities: [],
    });
    const user = await openWith(await archive(MIXED));
    await user.click(button(text.next));
    await screen.findByText(text.noDependencies);
    expect(wizard().queryByText('sub/broken.json')).toBeNull();
    await user.click(button(text.back));

    expect(report()).toHaveTextContent(text.twoOfFive);
    expect(ignoredNames()).toEqual(MIXED_IGNORED);
    expect(wizard().getByText('Fizz')).toBeVisible();
  });

  it('follows the selection when a replacement is declined, then accepted', async () => {
    const user = await openWith(await archive(MIXED));
    const other = await archive(ONE_IGNORED, 'other.zip');
    drop(other);
    const stay = await screen.findByRole('button', { name: text.stay });
    expect(ignoredNames()).toEqual(MIXED_IGNORED);
    await user.click(stay);
    expect(report()).toHaveTextContent(text.twoOfFive);
    expect(ignoredNames()).toEqual(MIXED_IGNORED);

    drop(other);
    await user.click(await screen.findByRole('button', { name: text.discard }));
    expect(report()).toHaveTextContent(text.oneOfTwo);
    expect(ignoredNames()).toEqual(['old/sour.json']);
  });

  it.each(['zip', 'json'])(
    'clears the report when a valid %s replaces the archive',
    async (kind) => {
      const user = await openWith(await archive(MIXED));
      expect(ignoredNames()).toEqual(MIXED_IGNORED);
      drop(
        kind === 'zip'
          ? await archive({ 'a.json': recipe('Sour') }, 'clean.zip')
          : new File([recipe('Sour')], 'sour.json'),
      );
      await user.click(await screen.findByRole('button', { name: text.discard }));

      expect(wizard().getByText('Sour')).toBeVisible();
      expect(report()).toBeNull();
    },
  );

  it.each([
    ['an invalid archive', () => archive({ 'x.json': '{}' }), text.noRecipe],
    ['a refused extension', async () => new File(['x'], 'notes.txt'), text.invalidFile],
  ])('keeps the selection and its report after %s', async (_case, build, message) => {
    await openWith(await archive(MIXED));
    drop(await build());

    expect(await wizard().findByRole('alert')).toHaveTextContent(message);
    expect(ignoredNames()).toEqual(MIXED_IGNORED);
    expect(wizard().getByText('Mai Tai')).toBeVisible();
  });

  it('gives a waiting archive its own report when the first read fails', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(() => {});
    await openWizard();
    drop(new File(['{}'], 'first.json'));
    drop(await archive(MIXED));
    await screen.findByRole('button', { name: text.stay });
    expect(report()).toBeNull();
    const reader = read.mock.contexts[0] as FileReader;
    await act(async () => {
      Object.defineProperty(reader, 'result', { value: '{}' });
      reader.dispatchEvent(new ProgressEvent('load'));
    });

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ignoredNames()).toEqual(MIXED_IGNORED);
  });

  it('ignores the report of an archive read too late', async () => {
    const late = holdNextArchive();
    const user = await openWizard();
    drop(await archive(MIXED));
    await late.started();
    drop(await archive(ONE_IGNORED, 'other.zip'));
    await user.click(await screen.findByRole('button', { name: text.discard }));
    await late.release();

    expect(report()).toHaveTextContent(text.oneOfTwo);
    expect(ignoredNames()).toEqual(['old/sour.json']);
  });

  it('starts again without a report after closing, even if an archive is still being read', async () => {
    const user = await openWith(await archive(ONE_IGNORED));
    expect(ignoredNames()).toEqual(['old/sour.json']);
    const late = holdNextArchive();
    drop(await archive(MIXED));
    await late.started();
    escapeDialog();
    await user.click(button(text.discard));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(button(text.open));
    expect(report()).toBeNull();
    await user.upload(getFileInput(), new File([recipe('Spritz')], 'spritz.json'));
    await wizard().findByText('Spritz');
    await late.release();

    expect(report()).toBeNull();
    expect(wizard().getByText('Spritz')).toBeVisible();
  });
});
