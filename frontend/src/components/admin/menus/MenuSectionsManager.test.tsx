import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, screen, waitFor, within } from '../../../test/test-utils';
import { clearToasts, renderWithFeedback } from '../../../test/feedback';
import { qk } from '../../../queries/keys';
import { buildMenu, buildMenuCocktail, buildMenuSection } from '../../../test/factories';
import {
  captureRequest,
  holdApiResponse,
  mockApiError,
  mockApiResponse,
} from '../../../test/msw/utils';
import type { MenuDetail, MenuSection } from '../../../types';
import i18n from '../../../i18n';
import MenuSectionsManager from './MenuSectionsManager';
import type { SectionContent } from './sectionContents';

const starters = buildMenuSection({ id: 1, menuId: 3, name: 'Starters', position: 0 });
const classics = buildMenuSection({ id: 2, menuId: 3, name: 'Classics', position: 1 });

const menu = buildMenu({
  id: 3,
  name: 'Summer',
  slug: 'summer',
  isPublic: false,
  sections: [starters, classics],
  cocktails: [
    buildMenuCocktail({ id: 9, menuId: 3, cocktail: { id: 4 }, menuSectionId: 1, position: 0 }),
  ],
});

function renderManager(
  sections: MenuSection[] = [starters, classics],
  contents = new Map<number, SectionContent>(),
) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(qk.menu(3), menu);
  renderWithFeedback(
    <MenuSectionsManager
      menuId={3}
      sections={sections}
      contents={contents}
      itemLabel="cocktails"
    />,
    { queryClient },
  );
  return queryClient;
}

function rowOf(name: string): HTMLElement {
  const row = screen.getByText(name).closest('li');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
}

beforeEach(() => {
  mockApiResponse(
    'post',
    '/api/menu-sections/menu/:menuId/sections',
    buildMenuSection({ id: 5, menuId: 3, name: 'Tiki', position: 2 }),
    201,
  );
  mockApiResponse('put', '/api/menu-sections/sections/:id', { ...starters, name: 'Openers' });
});

afterEach(clearToasts);

describe('MenuSectionsManager', () => {
  it('says how a menu without sections is shown', () => {
    renderManager([]);

    expect(
      screen.getByText('No custom section. Cocktails are shown without grouping.'),
    ).toBeInTheDocument();
  });

  it('moves the actions of a section under its name on a phone', () => {
    renderManager();

    const row = rowOf(starters.name);
    const actions = within(row).getByRole('button', {
      name: `Rename ${starters.name}`,
    }).parentElement;
    expect(row).toHaveClass('flex-wrap');
    expect(actions).toHaveClass('max-sm:w-full');
    expect(actions).toContainElement(
      within(row).getByRole('button', { name: `Delete ${starters.name}` }),
    );
    expect(screen.getByText(starters.name).parentElement).toHaveClass('min-w-0', 'break-words');
  });

  it('says that section names are not translated (U36)', () => {
    renderManager();

    expect(
      screen.getByText('Section names show in the language you write them in.'),
    ).toBeInTheDocument();
  });

  it('says which sections guests do not see: empty, or with nothing visible (U27)', () => {
    const tiki = buildMenuSection({ id: 5, menuId: 3, name: 'Tiki', position: 2 });
    renderManager(
      [starters, classics, tiki],
      new Map<number, SectionContent>([
        [starters.id, 'visible'],
        [classics.id, 'empty'],
        [tiki.id, 'nothingVisible'],
      ]),
    );

    expect(within(rowOf('Starters')).queryByText(/not shown on the menu/)).not.toBeInTheDocument();
    expect(within(rowOf('Classics')).getByText('Empty: not shown on the menu')).toBeInTheDocument();
    expect(
      within(rowOf('Tiki')).getByText('Nothing visible: not shown on the menu'),
    ).toBeInTheDocument();
  });

  it('creates a section from the modal', async () => {
    const user = userEvent.setup();
    const created = captureRequest('post', '/api/menu-sections/menu/:menuId/sections');
    renderManager();

    await user.click(screen.getByRole('button', { name: 'Add a section' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Section name/), '  Tiki ');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect((await created.url).pathname).toBe('/api/menu-sections/menu/3/sections');
    expect(await created.body).toEqual({ name: 'Tiki' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it.each([
    ['en', 'Add a section', 'Create', 'Cancel'],
    ['fr', 'Ajouter une section', 'Créer', 'Annuler'],
  ])(
    'reports refused creation in the section dialog and invalidates the menu in %s',
    async (language, add, create, cancel) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      mockApiError('post', '/api/menu-sections/menu/:menuId/sections', 409, 'Conflict');
      const client = renderManager();
      const open = screen.getByRole('button', { name: add });
      await user.click(open);
      const modal = within(screen.getByRole('dialog'));
      await user.type(modal.getByRole('textbox'), 'Tiki');
      await user.click(modal.getByRole('button', { name: create }));
      await modal.findByText('Conflict');
      expect(screen.getAllByText('Conflict')).toHaveLength(1);
      expect(modal.getByRole('textbox')).toHaveValue('Tiki');
      expect(client.getQueryState(qk.menu(3))?.isInvalidated).toBe(true);
      await user.click(modal.getByRole('button', { name: cancel }));
      await user.click(open);
      expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeEmptyDOMElement();
    },
  );

  it.each([201, 409])(
    'keeps a reopened section draft when a previous creation returns HTTP %i',
    async (status) => {
      const user = userEvent.setup();
      const release = holdApiResponse(
        'post',
        '/api/menu-sections/menu/:menuId/sections',
        status === 201
          ? buildMenuSection({ id: 5, menuId: 3, name: 'Tiki', position: 2 })
          : { error: 'Old refusal' },
        status,
      );
      const client = renderManager();
      const open = screen.getByRole('button', { name: 'Add a section' });
      await user.click(open);
      const first = within(screen.getByRole('dialog'));
      await user.type(first.getByRole('textbox'), 'Tiki{Enter}');
      await waitFor(() => expect(client.isMutating()).toBe(1));
      await user.click(first.getByRole('button', { name: 'Cancel' }));
      await user.click(open);
      const next = within(screen.getByRole('dialog'));
      await user.type(next.getByRole('textbox'), 'Fresh');
      release();
      await waitFor(() => expect(client.isMutating()).toBe(0));
      expect(next.getByRole('textbox')).toHaveValue('Fresh');
      expect(next.getByRole('alert')).toBeEmptyDOMElement();
      expect(screen.queryByText('Old refusal')).not.toBeInTheDocument();
      expect(client.getQueryState(qk.menu(3))?.isInvalidated).toBe(true);
    },
  );

  it('renames a section', async () => {
    const user = userEvent.setup();
    const renamed = captureRequest('put', '/api/menu-sections/sections/:id');
    const queryClient = renderManager();

    await user.click(within(rowOf('Starters')).getByRole('button', { name: /^Rename .+$/ }));
    const field = screen.getByRole('textbox', { name: 'Section name' });
    await user.clear(field);
    await user.type(field, 'Openers{Enter}');

    expect((await renamed.url).pathname).toBe('/api/menu-sections/sections/1');
    expect(await renamed.body).toEqual({ name: 'Openers' });
    await waitFor(() =>
      expect(queryClient.getQueryData<MenuDetail>(qk.menu(3))?.sections?.[0]!.name).toBe('Openers'),
    );
  });

  it('leaves the name unchanged when the rename is cancelled', async () => {
    const user = userEvent.setup();
    const renamed = captureRequest('put', '/api/menu-sections/sections/:id');
    renderManager();

    await user.click(within(rowOf('Starters')).getByRole('button', { name: /^Rename .+$/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(renamed.count()).toBe(0);
    expect(screen.getByText('Starters')).toBeInTheDocument();
  });

  it('deletes a section once confirmed and moves its items out of any section', async () => {
    const user = userEvent.setup();
    const deleted = captureRequest('delete', '/api/menu-sections/sections/:id');
    const queryClient = renderManager();

    await user.click(within(rowOf('Starters')).getByRole('button', { name: /^Delete .+$/ }));
    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveAccessibleDescription(
      /^Delete the section “.+”\? Its cocktails move to “No section”\.$/,
    );
    await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    expect((await deleted.url).pathname).toBe('/api/menu-sections/sections/1');
    await waitFor(() =>
      expect(queryClient.getQueryData<MenuDetail>(qk.menu(3))?.sections).toHaveLength(1),
    );
    const cached = queryClient.getQueryData<MenuDetail>(qk.menu(3));
    expect(cached?.sections?.map((section) => section.id)).toEqual([2]);
    expect(cached?.cocktails?.[0]!.menuSectionId).toBeNull();
  });

  it('keeps a section when the deletion is cancelled', async () => {
    const user = userEvent.setup();
    const deleted = captureRequest('delete', '/api/menu-sections/sections/:id');
    renderManager();

    await user.click(within(rowOf('Starters')).getByRole('button', { name: /^Delete .+$/ }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deleted.count()).toBe(0);
  });

  it('reorders the sections with every section id', async () => {
    const user = userEvent.setup();
    const reordered = captureRequest('post', '/api/menu-sections/menu/:menuId/sections/reorder');
    const queryClient = renderManager();

    expect(within(rowOf('Starters')).getByRole('button', { name: /^Move .+ up$/ })).toBeDisabled();
    await user.click(within(rowOf('Classics')).getByRole('button', { name: /^Move .+ up$/ }));

    expect((await reordered.url).pathname).toBe('/api/menu-sections/menu/3/sections/reorder');
    expect(await reordered.body).toEqual({
      sectionIds: [2, 1],
      compositionVersion: 'version-1',
    });
    expect(
      queryClient.getQueryData<MenuDetail>(qk.menu(3))?.sections?.map((section) => section.name),
    ).toEqual(['Classics', 'Starters']);
  });

  it('restores the sections and shows the error when the server refuses the order', async () => {
    const user = userEvent.setup();
    mockApiError(
      'post',
      '/api/menu-sections/menu/:menuId/sections/reorder',
      400,
      'The new order must list every item of the menu',
    );
    const queryClient = renderManager();

    await user.click(within(rowOf('Starters')).getByRole('button', { name: /^Move .+ down$/ }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('The new order must list every item'),
    );
    expect(
      queryClient.getQueryData<MenuDetail>(qk.menu(3))?.sections?.map((section) => section.id),
    ).toEqual([1, 2]);
  });
});
