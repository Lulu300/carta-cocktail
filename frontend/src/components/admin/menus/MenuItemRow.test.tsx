import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '../../../test/test-utils';
import { buildMenuSection } from '../../../test/factories';
import i18n from '../../../i18n';
import MenuItemRow, { type RowMove } from './MenuItemRow';

function renderRow(move: Partial<RowMove> = {}, isHidden = false) {
  const fullMove: RowMove = {
    onUp: vi.fn(),
    onDown: vi.fn(),
    disableUp: false,
    disableDown: false,
    ...move,
  };
  const onToggleHidden = vi.fn();
  render(
    <ul>
      <MenuItemRow
        label="Negroni"
        isHidden={isHidden}
        onToggleHidden={onToggleHidden}
        sections={[buildMenuSection({ id: 1, name: 'Classics' })]}
        sectionId={1}
        onSectionChange={vi.fn()}
        move={fullMove}
        onRemove={vi.fn()}
      >
        Negroni
      </MenuItemRow>
    </ul>,
  );
  return { ...fullMove, onToggleHidden };
}

describe('MenuItemRow', () => {
  it('moves the item with two 44 px buttons', async () => {
    const user = userEvent.setup();
    const move = renderRow();

    const up = screen.getByRole('button', { name: 'Move Negroni up' });
    const down = screen.getByRole('button', { name: 'Move Negroni down' });
    expect(up).toHaveClass('min-w-11', 'min-h-11');
    expect(down).toHaveClass('min-w-11', 'min-h-11');

    await user.click(up);
    await user.click(down);
    expect(move.onUp).toHaveBeenCalledTimes(1);
    expect(move.onDown).toHaveBeenCalledTimes(1);
  });

  it('disables the move that is not possible', () => {
    renderRow({ disableUp: true });
    expect(screen.getByRole('button', { name: 'Move Negroni up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Negroni down' })).toBeEnabled();
  });

  it('puts the section, visibility and removal on a line of their own on a phone', () => {
    renderRow();

    const section = screen.getByRole('combobox', { name: /Negroni/ });
    const settings = section.parentElement;
    expect(settings).toContainElement(
      screen.getByRole('button', { name: 'Visible, Hide Negroni' }),
    );
    expect(settings).toContainElement(
      screen.getByRole('button', { name: 'Remove Negroni from the menu' }),
    );
    expect(settings).toHaveClass('max-sm:w-full');
    expect(section).toHaveClass('min-w-0', 'max-sm:flex-1');
    expect(screen.getByRole('listitem')).toHaveClass('flex-wrap');
  });

  // Voice control finds a button by the text it shows (WCAG 2.5.3): its name holds that text
  describe.each([
    ['en', false, 'Visible', 'Visible, Hide Negroni'],
    ['en', true, 'Hidden', 'Hidden, Show Negroni'],
    ['fr', false, 'Visible', 'Visible, Masquer Negroni'],
    ['fr', true, 'Masqué', 'Masqué, Afficher Negroni'],
  ])('visibility button in %s, hidden: %s', (language, isHidden, text, name) => {
    beforeEach(async () => {
      await i18n.changeLanguage(language);
    });

    it('shows the state, and adds the action and the item to its name', async () => {
      const user = userEvent.setup();
      const { onToggleHidden } = renderRow({}, isHidden);

      const button = screen.getByRole('button', { name });
      expect(button.textContent).toBe(text);

      await user.click(button);
      expect(onToggleHidden).toHaveBeenCalledTimes(1);
    });
  });

  // jsdom draws nothing: the contrasts are measured in availability-warnings.spec.ts and
  // personal-bottle-menu.spec.ts
  it('fades neither a visible row nor a hidden one', () => {
    renderRow({}, true);
    renderRow();
    for (const row of screen.getAllByRole('listitem'))
      expect(row.className).not.toMatch(/opacity-/);
  });

  it('tells a hidden row by dashes, not by its colours alone', () => {
    renderRow({}, true);
    renderRow();
    const [hidden, visible] = screen.getAllByRole('listitem');

    expect(hidden).toHaveClass('border', 'border-dashed', 'border-line-strong', 'bg-surface');
    expect(visible).toHaveClass('border', 'border-line', 'bg-surface-2');
    expect(visible).not.toHaveClass('border-dashed');
  });

  it('outlines the button of a hidden row at 3:1', () => {
    renderRow({}, true);
    expect(screen.getByRole('button', { name: 'Hidden, Show Negroni' })).toHaveClass(
      'border-line-strong',
    );
  });
});
