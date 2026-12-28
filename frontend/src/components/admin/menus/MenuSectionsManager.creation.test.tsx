import { afterEach, it, expect, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import {
  act,
  createTestQueryClient,
  fireEvent,
  screen,
  waitFor,
  within,
} from '../../../test/test-utils';
import {
  button,
  change,
  escapeDialog as escape,
  openPage,
  warned,
} from '../../../test/unsavedChanges';
import { clearToasts } from '../../../test/feedback';
import { server } from '../../../test/msw/server';
import { readJsonObject, errorResponse } from '../../../test/msw/utils';
import { qk } from '../../../queries/keys';
import type { MenuDetail, MenuSection } from '../../../types';
import { buildMenu, buildMenuSection } from '../../../test/factories';
import i18n from '../../../i18n';

afterEach(clearToasts);
const modal = () => screen.getByRole('dialog');
const action = (name: string) => within(modal()).getByRole('button', { name });

// Store every successful POST, including unintended duplicates. The editor must
// read the resulting list back after the last mutation in the menu queue.
function mockSectionCreation() {
  const menu = buildMenu({ id: 3 });
  const reads: MenuSection[][] = [];
  const posts: Record<string, unknown>[] = [];
  let next: Promise<201 | 409> | undefined;
  const hold = () => {
    let release!: (status: 201 | 409) => void;
    next = new Promise<201 | 409>((resolve) => {
      release = resolve;
    });
    return release;
  };
  server.use(
    http.get('/api/menus/3', () => {
      reads.push([...menu.sections]);
      return HttpResponse.json(menu);
    }),
    http.post('/api/menu-sections/menu/3/sections', async ({ request }) => {
      const body = await readJsonObject(request);
      posts.push(body);
      const response = next;
      next = undefined;
      if ((await response) === 409) return errorResponse(409, `Simulated refusal ${posts.length}`);
      const position = menu.sections.length;
      const section = buildMenuSection({
        id: 41 + position,
        menuId: 3,
        position,
        name: String(body.name),
      });
      menu.sections.push(section);
      const previousVersion = menu.compositionVersion;
      menu.compositionVersion = `version-${position + 2}`;
      return HttpResponse.json(
        { ...section, composition: { previousVersion, version: menu.compositionVersion } },
        { status: 201 },
      );
    }),
  );
  return { hold, posts, reads };
}

async function openSectionEditor(language = 'en') {
  await i18n.changeLanguage(language);
  const queryClient = createTestQueryClient();
  const api = mockSectionCreation();
  const user = openPage('menus/3', { queryClient });
  const trigger = await screen.findByRole('button', {
    name: language === 'en' ? 'Add a section' : 'Ajouter une section',
  });
  const events = vi.fn();
  const open = async (value: string) => {
    trigger.focus();
    await user.keyboard('{Enter}');
    const input = within(modal()).getByRole('textbox', {
      name: language === 'en' ? 'Section name' : 'Nom de la section',
    });
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    input.closest('form')!.addEventListener('submit', events);
    change(input, value);
    return input;
  };
  const attempts = () => queryClient.getMutationCache().findAll({ mutationKey: qk.menu(3) });
  const mutations = () => attempts().map(({ state }) => (state.isPaused ? 'queued' : state.status));
  const drain = async () => {
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
    expect(attempts().map(({ state }) => ({ name: state.variables }))).toEqual(api.posts);
    expect(queryClient.getQueryData<MenuDetail>(qk.menu(3))?.sections).toEqual(api.reads.at(-1));
  };
  return { user, trigger, open, events, mutations, ...api, drain };
}

const firstSection = buildMenuSection({ id: 41, menuId: 3, name: 'First', position: 0 });
const secondSection = (name: string) => buildMenuSection({ id: 42, menuId: 3, name, position: 1 });

async function expectRefusal(input: HTMLElement, attempt: number, dismiss = 'Dismiss error') {
  const message = `Simulated refusal ${attempt}`;
  const alert = within(modal()).getByRole('alert');
  await waitFor(() => expect(alert).toHaveTextContent(message));
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(input).toHaveValue('First');
  expect(action(dismiss)).toHaveFocus();
  return alert;
}

type SectionEditor = Awaited<ReturnType<typeof openSectionEditor>>;

async function refuseFirst(editor: SectionEditor) {
  const release = editor.hold();
  await editor.user.keyboard('{Enter}');
  await waitFor(() => expect(editor.posts).toEqual([{ name: 'First' }]));
  release(409);
  await editor.drain();
  expect(editor.mutations()).toEqual(['error']);
  expect(editor.reads).toEqual([[], []]);
}

async function retrySecondRefusal(editor: SectionEditor, input: HTMLElement) {
  await expectRefusal(input, 2);
  expect(screen.queryByText('Simulated refusal 1')).toBeNull();
  await editor.user.click(action('Create'));
  await editor.drain();
  expect(editor.posts).toEqual([{ name: 'First' }, { name: 'First' }, { name: 'First' }]);
}

it.each(['same turn', 'click', 'double click', 'two Enter presses'])(
  'creates one section per draft with %s',
  async (gesture) => {
    const { user, open, events, mutations, hold, posts, reads, drain } = await openSectionEditor();
    const release = hold();
    const input = await open('  First ');
    const create = action('Create');
    if (gesture === 'same turn') {
      act(() => {
        fireEvent.submit(input.closest('form')!);
        fireEvent.submit(input.closest('form')!);
      });
    } else if (gesture === 'click') await user.click(create);
    else if (gesture === 'double click') await user.dblClick(create);
    else await user.keyboard('{Enter}{Enter}');

    await waitFor(() => expect(posts).toHaveLength(1));
    const pending = mutations();
    expect(events).toHaveBeenCalledTimes(gesture === 'same turn' ? 2 : 1);
    await waitFor(() => expect(create).toBeDisabled());
    expect(reads).toEqual([[]]);
    release(201);
    await drain();
    expect({ pending, settled: mutations(), posts, reads }).toEqual({
      pending: ['pending'],
      settled: ['success'],
      posts: [{ name: 'First' }],
      reads: [[], [firstSection]],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it.each([
  ['en', 'Dismiss error', 'Create', 'First'],
  ['fr', 'Masquer l’erreur', 'Créer', 'Next'],
] as const)(
  'allows an explicit section retry after refusal in %s',
  async (language, dismiss, create, name) => {
    const editor = await openSectionEditor(language);
    const { user, open, events, mutations, posts, reads, drain } = editor;
    const input = await open('   ');
    await user.keyboard('{Enter}');
    expect(events).toHaveBeenCalledTimes(1);
    expect(mutations()).toEqual([]);
    expect(posts).toEqual([]);
    change(input, 'First');
    await refuseFirst(editor);
    const alert = await expectRefusal(input, 1, dismiss);
    await user.keyboard('{Enter}');
    expect(alert).toBeEmptyDOMElement();
    expect(action(create)).toHaveFocus();
    expect(input).toHaveValue('First');
    if (name !== 'First') change(input, name);
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual(['error']);
    expect(posts).toEqual([{ name: 'First' }]);
    expect(reads).toEqual([[], []]);
    await user.keyboard('{Enter}');
    await drain();
    expect(events).toHaveBeenCalledTimes(3);
    expect(mutations()).toEqual(['error', 'success']);
    expect(posts).toEqual([{ name: 'First' }, { name }]);
    expect(reads).toEqual([[], [], [{ ...firstSection, name }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it.each([
  [201, false],
  [201, true],
  [409, false],
  [409, true],
] as const)(
  'observes a retry returning %i with a same-turn stale dismissal: %s',
  async (status, dismiss) => {
    const editor = await openSectionEditor();
    const { open, trigger, hold, drain, events, mutations, posts, reads } = editor;
    const input = await open('First');
    await refuseFirst(editor);
    await expectRefusal(input, 1);
    const oldDismiss = action('Dismiss error');
    const create = action('Create');
    const release = hold();
    input.focus();
    // Force the stale click before React replaces the error with the pending state.
    act(() => {
      expect(fireEvent.submit(input.closest('form')!)).toBe(false);
      expect(oldDismiss).toBeInTheDocument();
      expect(input).toHaveFocus();
      if (dismiss) fireEvent.click(oldDismiss);
      // FormError's click handler explicitly focuses Create.
      expect(dismiss ? create : input).toHaveFocus();
    });
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual(['error', 'pending']);
    expect(reads).toEqual([[], []]);
    release(status);
    await drain();
    expect(posts).toEqual([{ name: 'First' }, { name: 'First' }]);
    if (status === 409) {
      expect(mutations()).toEqual(['error', 'error']);
      expect(reads).toEqual([[], [], []]);
      await retrySecondRefusal(editor, input);
      expect(events).toHaveBeenCalledTimes(3);
      expect(mutations()).toEqual(['error', 'error', 'success']);
      expect(reads).toEqual([[], [], [], [firstSection]]);
    } else {
      expect(mutations()).toEqual(['error', 'success']);
      expect(reads).toEqual([[], [], [firstSection]]);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  },
);

it.each(['First', 'Next'])(
  'reads back each deliberate section creation ending with %s',
  async (name) => {
    const { user, trigger, open, events, mutations, posts, reads, drain } =
      await openSectionEditor();
    await open('First');
    await user.keyboard('{Enter}');
    await drain();
    expect(trigger).toHaveFocus();
    expect(reads).toEqual([[], [firstSection]]);
    await open(name);
    await user.keyboard('{Enter}');
    await drain();
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual(['success', 'success']);
    expect(posts).toEqual([{ name: 'First' }, { name }]);
    expect(reads).toEqual([[], [firstSection], [firstSection, secondSection(name)]]);
    expect(trigger).toHaveFocus();
  },
);

async function reopenDuringCreation(name: string, language = 'en') {
  const editor = await openSectionEditor(language);
  const { user, trigger, open, hold, posts, mutations } = editor;
  const release = hold();
  await open('First');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(posts).toEqual([{ name: 'First' }]));
  escape();
  expect(button(language === 'en' ? 'Stay' : 'Rester')).toHaveFocus();
  await user.tab();
  expect(button(language === 'en' ? 'Discard' : 'Abandonner')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(trigger).toHaveFocus();
  const input = await open(name);
  expect(mutations()).toEqual(['pending']);
  return { ...editor, input, release };
}

it.each([
  ['en', 201],
  ['en', 409],
  ['fr', 201],
  ['fr', 409],
] as const)(
  'keeps the reopened section draft in %s after a late simulated %i',
  async (language, status) => {
    const { user, input, events, release, mutations, posts, reads, drain } =
      await reopenDuringCreation('Next', language);
    release(status);
    await drain();
    const saved = status === 201 ? [firstSection] : [];
    expect(reads).toEqual([[], saved]);
    expect(input).toHaveValue('Next');
    expect(input).toHaveFocus();
    expect(within(modal()).getByRole('alert')).toBeEmptyDOMElement();
    expect(screen.queryByText(/Simulated refusal/)).toBeNull();
    escape();
    expect(button(language === 'en' ? 'Stay' : 'Rester')).toHaveFocus();
    await user.keyboard('{Enter}');
    // jsdom can use the dialog fallback instead of native input restoration.
    expect(modal().contains(document.activeElement)).toBe(true);
    expect(input).toHaveValue('Next');
    expect(events).toHaveBeenCalledTimes(1);
    expect(posts).toEqual([{ name: 'First' }]);
    await user.click(action(language === 'en' ? 'Create' : 'Créer'));
    await drain();
    expect(events).toHaveBeenCalledTimes(2);
    expect(mutations()).toEqual([status === 201 ? 'success' : 'error', 'success']);
    expect(posts).toEqual([{ name: 'First' }, { name: 'Next' }]);
    expect(reads).toEqual([
      [],
      saved,
      [...saved, status === 201 ? secondSection('Next') : { ...firstSection, name: 'Next' }],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(warned()).toBe(false);
  },
);

it.each([
  [201, 201],
  [409, 201],
  [201, 409],
  [409, 409],
] as const)(
  'protects a queued homonymous draft when A returns %i and B returns %i',
  async (status, nextStatus) => {
    const editor = await reopenDuringCreation('First');
    const { user, input, trigger, events, release, hold, mutations, posts, reads, drain } = editor;
    const finish = hold();
    await user.keyboard('{Enter}');
    const cancel = action('Cancel');
    cancel.focus();
    expect(mutations()).toEqual(['pending', 'queued']);
    expect(posts).toEqual([{ name: 'First' }]);
    release(status);
    await waitFor(() => expect(posts).toHaveLength(2));
    const previous = status === 201 ? 'success' : 'error';
    expect(mutations()).toEqual([previous, 'pending']);
    expect(reads).toEqual([[]]);
    expect(input).toHaveValue('First');
    expect(cancel).toHaveFocus();
    expect(within(modal()).getByRole('button', { busy: true })).toBeDisabled();
    expect(within(modal()).getByRole('alert')).toBeEmptyDOMElement();
    // Reach the handler even with the submit button disabled.
    expect(fireEvent.submit(input.closest('form')!)).toBe(false);
    expect(events).toHaveBeenCalledTimes(3);
    const pending = mutations();
    finish(nextStatus);
    await drain();
    expect(pending).toEqual([previous, 'pending']);
    expect(posts).toEqual([{ name: 'First' }, { name: 'First' }]);
    const saved = status === 201 ? [firstSection] : [];
    const final = status === 201 ? [firstSection, secondSection('First')] : [firstSection];
    if (nextStatus === 409) {
      expect(mutations()).toEqual([previous, 'error']);
      expect(reads).toEqual([[], saved]);
      await retrySecondRefusal(editor, input);
      expect(events).toHaveBeenCalledTimes(4);
      expect(mutations()).toEqual([previous, 'error', 'success']);
      expect(reads).toEqual([[], saved, final]);
    } else {
      expect(mutations()).toEqual([previous, 'success']);
      expect(reads).toEqual([[], final]);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  },
);
