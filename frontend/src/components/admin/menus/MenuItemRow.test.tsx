import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '../../../test/test-utils';
import { buildMenuSection } from '../../../test/factories';
import MenuItemRow, { type RowMove } from './MenuItemRow';

function renderRow(move: Partial<RowMove> = {}) {
  const fullMove: RowMove = {
    onUp: vi.fn(),
    onDown: vi.fn(),
    disableUp: false,
    disableDown: false,
    ...move,
  };
  render(
    <ul>
      <MenuItemRow
        label="Negroni"
        isHidden={false}
        onToggleHidden={vi.fn()}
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
  return fullMove;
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
    expect(settings).toContainElement(screen.getByRole('button', { name: 'Hide Negroni' }));
    expect(settings).toContainElement(
      screen.getByRole('button', { name: 'Remove Negroni from the menu' }),
    );
    expect(settings).toHaveClass('max-sm:w-full');
    expect(section).toHaveClass('min-w-0', 'max-sm:flex-1');
    expect(screen.getByRole('listitem')).toHaveClass('flex-wrap');
  });
});
