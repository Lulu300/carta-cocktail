import { afterEach, describe, expect, it, vi } from 'vitest';
import { lazy } from 'react';
import { Link } from 'react-router-dom';
import { act, fireEvent, screen, waitFor, within } from '../test/test-utils';
import { clearToasts } from '../test/feedback';
import { button, change, link, openPage, recipe, warned } from '../test/unsavedChanges';
import { captureRequest, holdApiResponse, mockApiResponse } from '../test/msw/utils';
import { getFileInput } from '../test/fileInput';
import { createQueryClient } from '../queries/queryClient';
import { qk } from '../queries/keys';
import { buildMenu } from '../test/factories';

function openWithDelayedPage(path: string, target: 'units' | 'list' = 'units') {
  let release!: () => void;
  const loading = new Promise<void>((resolve) => {
    release = resolve;
  });
  const Destination = lazy(async () => {
    await loading;
    return {
      default: () =>
        target === 'units' ? (
          <p>Unit list</p>
        ) : (
          <Link to="/admin/cocktails/new">Create another</Link>
        ),
    };
  });
  return {
    user: openPage(path, { [target]: <Destination /> }),
    finish: () =>
      act(async () => {
        release();
        await loading;
      }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearToasts();
});

describe('Admin page transitions', () => {
  it('restores a blocked Back entry, then replays it exactly once even after another attempt', async () => {
    window.history.pushState({ idx: 0 }, '', '/admin/units');
    const user = openPage('cocktails/42');
    const name = await screen.findByDisplayValue('Spritz');
    change(name, 'Rum');
    const go = vi.spyOn(window.history, 'go');
    window.history.back();
    await screen.findByRole('alertdialog');
    await waitFor(() => expect(window.history.state.idx).toBe(1));
    expect(name).toHaveValue('Rum');
    fireEvent.click(link('Settings'));
    await user.click(button('Leave'));
    expect(await screen.findByText('Unit list')).toBeVisible();
    expect(go.mock.calls).toEqual([[1], [-1]]);
    window.history.forward();
    expect(await screen.findByDisplayValue('Spritz')).toBeVisible();
    expect(warned()).toBe(false);
  });

  it.each(['Back', 'Late edit', 'Late edit before inverse', 'Edit after Leave'])(
    'cancels the pending lazy route on %s and remains navigable',
    async (mode) => {
      const { user, finish } = openWithDelayedPage('settings');
      const field = await screen.findByDisplayValue('Bar');
      const confirm = mode === 'Back' || mode === 'Edit after Leave';
      if (confirm) change(field, 'First');
      await user.click(link('Units'));
      if (confirm) await user.click(button('Leave'));
      expect(location.pathname).toBe('/admin/units');
      expect(field).toBeVisible();
      const go = vi.spyOn(history, 'go');
      if (mode === 'Late edit before inverse') go.mockImplementationOnce(() => {});
      if (mode === 'Back') window.history.back();
      else
        await act(async () => {
          change(field, 'Draft');
        });
      if (mode === 'Late edit before inverse') {
        expect(go).toHaveBeenCalledWith(-1);
        await finish();
        expect(field).toBeVisible();
        history.go(-1);
      }
      await waitFor(() => expect(location.pathname).toBe('/admin/settings'));
      if (mode !== 'Late edit before inverse') await finish();
      expect(field).toHaveValue(mode === 'Back' ? 'First' : 'Draft');
      expect(field).toBeVisible();
      expect(history.state.idx).toBe(1);
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      await user.click(link('Units'));
      await user.click(button('Leave'));
      await screen.findByText('Unit list');
      expect(history.state.idx).toBe(2);
      expect(warned()).toBe(false);
    },
  );

  it('uses the created recipe if Back interrupts a slow departure after the POST', async () => {
    const { user, finish } = openWithDelayedPage('cocktails/new');
    const field = await screen.findByRole('textbox', { name: 'Name' });
    change(field, 'Spritz');
    const release = holdApiResponse('post', '/api/cocktails', recipe);
    const request = captureRequest('post', '/api/cocktails');
    await user.click(button('Save'));
    await request.body;
    change(field, 'Later');
    await user.click(link('Units'));
    await user.click(button('Leave'));
    release();
    await screen.findByText('Cocktail created');
    await waitFor(() => expect(button('Save')).toBeEnabled());
    expect(location.pathname).toBe('/admin/units');
    window.history.back();
    await screen.findByText('Edit Cocktail');
    await finish();
    expect(location.pathname).toBe('/admin/cocktails/42');
    expect(field).toHaveValue('Later');
    expect(warned()).toBe(true);
    expect(request.count()).toBe(1);
  });

  it.each(['Stay', 'Leave', 'Leave then edit'])(
    'only replaces the creation entry after a blocked Back and %s',
    async (choice) => {
      history.pushState({ idx: 0 }, '', '/admin/units');
      const user = openPage('cocktails/new');
      const name = await screen.findByRole('textbox', { name: 'Name' });
      change(name, 'Spritz');
      const release = holdApiResponse('post', '/api/cocktails', recipe);
      const request = captureRequest('post', '/api/cocktails');
      await user.click(button('Save'));
      await request.body;
      change(name, 'Later');
      const go = vi.spyOn(history, 'go').mockImplementationOnce(() => {});
      history.back();
      await screen.findByRole('alertdialog');
      await waitFor(() => expect(go).toHaveBeenCalledWith(1));
      expect(location.pathname).toBe('/admin/units');
      release();
      await screen.findByText('Cocktail created');
      await act(async () => {});
      expect(location.pathname).toBe('/admin/units');
      await user.click(button(choice === 'Stay' ? 'Stay' : 'Leave'));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      if (choice === 'Leave then edit') change(name, 'After leave');
      history.go(1);
      if (choice === 'Leave then edit') {
        await screen.findByText('Edit Cocktail');
        expect(location.pathname).toBe('/admin/cocktails/42');
        expect(history.state.usr).toEqual({ formKey: 'new-default' });
        expect(name).toHaveValue('After leave');
        mockApiResponse('put', '/api/cocktails/42', { ...recipe, name: 'After leave' });
        const updated = captureRequest('put', '/api/cocktails/42');
        await user.click(button('Save'));
        await screen.findByText('Recipe list');
        expect(await updated.body).toMatchObject({ name: 'After leave' });
        expect(request.count()).toBe(1);
        expect(updated.count()).toBe(1);
        expect(warned()).toBe(false);
        return;
      }
      if (choice === 'Stay') {
        await screen.findByText('Edit Cocktail');
        expect(name).toHaveValue('Later');
        history.back();
        await user.click(await screen.findByRole('button', { name: 'Leave' }));
      }
      await screen.findByText('Unit list');
      expect(location.pathname).toBe('/admin/units');
      expect(history.state.idx).toBe(0);
      history.forward();
      await screen.findByText('Edit Cocktail');
      expect(location.pathname).toBe('/admin/cocktails/42');
      expect(history.state.idx).toBe(1);
      expect(request.count()).toBe(1);
      expect(warned()).toBe(false);
    },
  );

  it.each(['icon', 'name', 'same icon'])(
    'checks a change of %s after Leave but before the inverse traversal',
    async (mode) => {
      history.pushState({ idx: 0 }, '', '/admin/units');
      const user = openPage('cocktails');
      await user.click(link('Settings'));
      const name = await screen.findByDisplayValue('Bar');
      const { key } = history.state;
      expect(key).toBeTruthy();
      change(name, 'Draft');
      const travel = history.go.bind(history);
      const go = vi.spyOn(history, 'go').mockImplementationOnce(() => {});
      travel(-2);
      await waitFor(() => expect(go).toHaveBeenCalledWith(2));
      await user.click(button('Leave'));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(history.state.idx).toBe(0);
      const icon = button(mode === 'icon' ? '🍸' : 'No icon');
      if (mode === 'name') change(name, 'After leave');
      else await user.click(icon);
      const verifyDraft = () => {
        expect(name).toHaveValue(mode === 'name' ? 'After leave' : 'Draft');
        expect(icon).toHaveAttribute('aria-pressed', 'true');
      };
      verifyDraft();
      travel(2);
      if (mode === 'same icon') {
        await screen.findByText('Unit list');
        expect(go.mock.calls).toEqual([[2], [-2]]);
        return;
      }
      const verifyOrigin = () => {
        expect(history.state).toMatchObject({ idx: 2, key });
        expect(location.pathname).toBe('/admin/settings');
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(warned()).toBe(true);
        verifyDraft();
      };
      await waitFor(verifyOrigin);
      expect(go.mock.calls).toEqual([[2]]);
      travel(-1);
      await user.click(await screen.findByRole('button', { name: 'Stay' }));
      await waitFor(verifyOrigin);
      travel(-1);
      await user.click(await screen.findByRole('button', { name: 'Leave' }));
      await screen.findByText('Recipe list');
      expect(history.state.idx).toBe(1);
      expect(go.mock.calls).toEqual([[2], [1], [1], [-1]]);
      expect(warned()).toBe(false);
    },
  );

  it.each([-2, 2])('restores, then replays a jump of %i entries only once', async (delta) => {
    history.pushState({ idx: 0 }, '', '/admin/units?first');
    history.pushState({ idx: 1 }, '', '/admin/cocktails');
    const user = openPage('settings', { idx: 2 });
    const field = await screen.findByDisplayValue('Bar');
    history.pushState({ idx: 3 }, '', '/admin/cocktails');
    history.pushState({ idx: 4 }, '', '/admin/units?last');
    history.go(-2);
    await waitFor(() => expect(history.state.idx).toBe(2));
    change(field, 'Draft');
    const go = vi.spyOn(history, 'go');
    history.go(delta);
    await screen.findByRole('alertdialog');
    await waitFor(() => expect(history.state.idx).toBe(2));
    await user.click(button('Leave'));
    await screen.findByText('Unit list');
    expect(location.search).toBe(delta === 2 ? '?last' : '?first');
    expect(go.mock.calls).toEqual([[delta], [-delta], [delta]]);
    history.go(-delta);
    await screen.findByDisplayValue('Bar');
    expect(warned()).toBe(false);
  });

  it('accepts a new navigation when a native exit interrupts the agreed replay', async () => {
    history.pushState({ idx: 1 }, '', '/admin/units');
    const user = openPage('settings', { idx: 2 });
    change(await screen.findByDisplayValue('Bar'), 'Draft');
    history.back();
    await screen.findByRole('alertdialog');
    await waitFor(() => expect(history.state.idx).toBe(2));
    vi.spyOn(history, 'go').mockImplementationOnce(() => {});
    await user.click(button('Leave'));
    expect(warned()).toBe(true);
    await user.click(link('Units'));
    await user.click(button('Leave'));
    await screen.findByText('Unit list');
    expect(warned()).toBe(false);
  });

  it('does not swallow future traversals after an interrupted replay', async () => {
    history.pushState({ idx: 0 }, '', '/admin/units');
    history.pushState({ idx: 1 }, '', '/admin/cocktails');
    const user = openPage('settings', { idx: 2 });
    change(await screen.findByDisplayValue('Bar'), 'Draft');
    history.go(-2);
    await screen.findByRole('alertdialog');
    await waitFor(() => expect(history.state.idx).toBe(2));
    // Another native traversal wins before the agreed replay can arrive.
    const go = vi.spyOn(history, 'go').mockImplementationOnce(() => {});
    await user.click(button('Leave'));
    expect(go).toHaveBeenCalledWith(-2);
    history.back();
    await screen.findByText('Recipe list');
    expect(history.state.idx).toBe(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    history.forward();
    change(await screen.findByDisplayValue('Bar'), 'Fresh');
    history.go(-2);
    await user.click(await screen.findByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(history.state.idx).toBe(2));
    expect(screen.getByDisplayValue('Fresh')).toBeVisible();
    await user.click(link('Units'));
    await user.click(button('Leave'));
    await screen.findByText('Unit list');
    expect(warned()).toBe(false);
  });

  it.each(['edit', 'Back', 'submit before return'])(
    'reuses the created id on %s while the recipe list loads',
    async (mode) => {
      const saved = { ...recipe, notes: 'Later' };
      mockApiResponse('post', '/api/cocktails', recipe);
      mockApiResponse('put', '/api/cocktails/42', saved);
      const created = captureRequest('post', '/api/cocktails');
      const updated = captureRequest('put', '/api/cocktails/42');
      const { user, finish } = openWithDelayedPage('cocktails/new', 'list');
      const name = await screen.findByRole('textbox', { name: 'Name' });
      const notes = screen.getByRole('textbox', { name: 'Notes' });
      change(name, 'Spritz');
      await user.click(button('Save'));
      await waitFor(() => expect(location.pathname).toBe('/admin/cocktails'));
      expect(notes).toBeVisible();
      if (mode === 'Back') {
        history.back();
        await waitFor(() => expect(history.state.idx).toBe(1));
      }
      const go = vi.spyOn(history, 'go');
      if (mode === 'submit before return') go.mockImplementationOnce(() => {});
      await act(async () => {
        change(notes, 'Later');
      });
      if (mode !== 'submit before return') {
        await waitFor(() => expect(location.pathname).toBe('/admin/cocktails/42'));
        expect(history.state.usr).toEqual({ formKey: 'new-default' });
        expect(notes).toHaveValue('Later');
        expect(warned()).toBe(true);
      } else {
        expect(go).toHaveBeenCalledWith(-1);
        expect(history.state.idx).toBe(2);
      }
      mockApiResponse('get', '/api/cocktails/42', saved);
      await act(async () => {
        fireEvent.click(button('Save'));
      });
      await waitFor(() => expect(updated.count() + created.count()).toBe(2));
      expect(created.count()).toBe(1);
      expect(await updated.body).toMatchObject({ notes: 'Later' });
      await screen.findByText('Cocktail updated');
      if (mode === 'submit before return') history.go(-1);
      await finish();
      await screen.findByText('Create another');
      expect(history.state.idx).toBe(2);
      history.back();
      expect(await screen.findByDisplayValue('Later')).toBeVisible();
      expect(history.state.usr).toEqual({ formKey: 'new-default' });
      expect(location.pathname).toBe('/admin/cocktails/42');
      history.forward();
      await user.click(await screen.findByText('Create another'));
      const fresh = await screen.findByRole('textbox', { name: 'Name' });
      expect(fresh).toHaveValue('');
      change(fresh, 'Another');
      await user.click(button('Save'));
      await screen.findByText('Create another');
      expect(created.count()).toBe(2);
      expect(updated.count()).toBe(1);
    },
  );

  it.each(['icon', 'menu visibility', 'recipe visibility', 'photo drop', 'step'])(
    'cancels a slow departure on a later change of %s',
    async (mode) => {
      const settings = mode === 'icon';
      const menu = mode === 'menu visibility';
      const path = settings ? 'settings' : menu ? 'menus/1' : 'cocktails/42';
      mockApiResponse('get', '/api/menus/1', buildMenu({ id: 1, isPublic: true }));
      const { user, finish } = openWithDelayedPage(path);
      const field = settings
        ? await screen.findByDisplayValue('Bar')
        : await screen.findByRole('textbox', { name: menu ? 'Description' : 'Notes' });
      change(field, 'Draft');
      await user.click(link('Units'));
      await user.click(button('Leave'));
      expect(location.pathname).toBe('/admin/units');
      if (settings) {
        await act(async () => {
          fireEvent.click(button('🍸'));
        });
        expect(button('🍸')).toHaveAttribute('aria-pressed', 'true');
      } else if (mode === 'photo drop') {
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:later');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        await act(async () => {
          fireEvent.drop(button('Choose a photo, or drop it here'), {
            dataTransfer: { files: [new File(['fixture'], 'later.png', { type: 'image/png' })] },
          });
        });
        expect(screen.getByText('later.png')).toBeVisible();
      } else if (mode === 'step') {
        await act(async () => {
          fireEvent.click(button('Add Step'));
        });
        expect(screen.getByLabelText('Step 2')).toBeVisible();
      } else {
        const toggle = screen.getByRole('switch', { name: menu ? 'Public' : 'Offered to guests' });
        const initial = toggle.getAttribute('aria-checked');
        await act(async () => {
          fireEvent.click(toggle);
        });
        expect(toggle.getAttribute('aria-checked')).not.toBe(initial);
      }
      await finish();
      await waitFor(() => expect(location.pathname).toBe('/admin/' + path));
      expect(field).toBeVisible();
      expect(field).toHaveValue('Draft');
      expect(warned()).toBe(true);
      await user.click(link('Units'));
      await user.click(button('Stay'));
      expect(field).toHaveValue('Draft');
    },
  );

  it('does not cancel departure for a rejected photo', async () => {
    const { user, finish } = openWithDelayedPage('cocktails/42');
    change(await screen.findByRole('textbox', { name: 'Notes' }), 'Draft');
    await user.click(link('Units'));
    await user.click(button('Leave'));
    fireEvent.change(getFileInput(), {
      target: { files: [new File(['fixture'], 'rejected.txt', { type: 'text/plain' })] },
    });
    await finish();
    expect(await screen.findByText('Unit list')).toBeVisible();
    expect(warned()).toBe(false);
  });

  it('lets a slow departure proceed after selecting the current icon again', async () => {
    const { user, finish } = openWithDelayedPage('settings');
    change(await screen.findByDisplayValue('Bar'), 'Draft');
    await user.click(link('Units'));
    await user.click(button('Leave'));
    await user.click(button('No icon'));
    await finish();
    expect(await screen.findByText('Unit list')).toBeVisible();
    expect(warned()).toBe(false);
  });

  it('retries a transient dashboard error at the same address under AdminLayout', async () => {
    let broken = true;
    function Dashboard() {
      if (broken) throw new Error('Temporary failure');
      return <p>Dashboard restored</p>;
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = openPage('', { dashboard: <Dashboard /> });
    await screen.findByText('This page could not be displayed');
    const before = history.state.key;
    broken = false;
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Dashboard' }));
    expect(history.state.key).not.toBe(before);
    expect(await screen.findByText('Dashboard restored')).toBeVisible();
    expect(location.pathname).toBe('/admin');
    expect(warned()).toBe(false);
  });

  it('caches the accepted photo, even if a newer local draft is discarded', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const queryClient = createQueryClient();
    const user = openPage('cocktails/new', { queryClient });
    mockApiResponse('post', '/api/cocktails', recipe);
    const release = holdApiResponse('post', '/api/cocktails/42/image', {
      id: 42,
      imagePath: 'saved.png',
    });
    const upload = captureRequest('post', '/api/cocktails/42/image');
    const detail = captureRequest('get', '/api/cocktails/42');
    change(await screen.findByRole('textbox', { name: 'Name' }), 'Spritz');
    const pick = (name: string) =>
      user.upload(getFileInput(), new File(['fixture'], name, { type: 'image/png' }));
    await pick('first.png');
    await user.click(button('Save'));
    await upload.body;
    change(screen.getByRole('textbox', { name: 'Notes' }), 'New note');
    await pick('later.png');
    release();
    await screen.findByText('Edit Cocktail');
    expect(screen.getByText('later.png')).toBeVisible();
    expect(screen.getByDisplayValue('New note')).toBeVisible();
    expect(queryClient.getQueryData(qk.cocktail(42))).toMatchObject({
      ...recipe,
      imagePath: 'saved.png',
      menus: [],
    });
    await user.click(link('Units'));
    await user.click(button('Leave'));
    await screen.findByText('Unit list');
    history.back();
    await screen.findByText('Edit Cocktail');
    expect(screen.queryByDisplayValue('New note')).not.toBeInTheDocument();
    expect(screen.getByRole('presentation')).toHaveAttribute('src', '/uploads/saved.png');
    expect(detail.count()).toBe(0);
    expect(warned()).toBe(false);
  });
});
