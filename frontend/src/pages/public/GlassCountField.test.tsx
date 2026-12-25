import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import { axe } from '../../test/axe';
import { fireEvent, render, screen } from '../../test/test-utils';
import GlassCountField from './GlassCountField';

const onChange = vi.fn<(glasses: number) => void>();

/** Holds the number of glasses as the recipe page does. */
function Recipe() {
  const [glasses, setGlasses] = useState(1);
  const handleChange = (count: number) => {
    onChange(count);
    setGlasses(count);
  };
  return <GlassCountField glasses={glasses} onChange={handleChange} />;
}

const field = () => screen.getByRole('spinbutton', { name: 'Number of glasses' });

beforeEach(() => onChange.mockClear());

describe('GlassCountField', () => {
  it('starts at one glass and replaces the number as soon as the guest types', async () => {
    const user = userEvent.setup();
    render(<Recipe />);
    expect(field()).toHaveValue(1);
    expect(field()).not.toHaveAccessibleDescription();

    await user.click(field());
    await user.keyboard('4');

    expect(field()).toHaveValue(4);
    expect(onChange.mock.calls).toEqual([[4]]);
  });

  // WebKit puts its caret in the field after the focus: a selection made on focus would be lost
  it('selects the number on the click, once the browser has placed the caret', async () => {
    render(<Recipe />);
    await userEvent.tab();
    const select = vi.spyOn(field() as HTMLInputElement, 'select');

    fireEvent.click(field());

    expect(select).toHaveBeenCalledOnce();
  });

  it.each(['0', '-2', '1.5', '1000', '1e2'])(
    'refuses %s, says why, then goes back to the last number',
    async (text) => {
      const user = userEvent.setup();
      render(<Recipe />);
      await user.click(field());
      await user.keyboard('4');
      await user.clear(field());
      onChange.mockClear();

      // Pasted: each character typed on the way could be a valid number
      await user.paste(text);

      expect(onChange).not.toHaveBeenCalled();
      expect(field()).toBeInvalid();
      expect(field()).toHaveAccessibleDescription('Whole number from 1 to 999');
      const error = screen.getByText('Whole number from 1 to 999');
      expect(error).not.toHaveClass('invisible');

      await user.tab();
      expect(field()).toHaveValue(4);
      expect(field()).toBeValid();
      expect(field()).not.toHaveAccessibleDescription();
      // Hidden from everyone, but its place stays taken: the button pressed next does not move
      expect(error).toBeInTheDocument();
      expect(error).toHaveClass('invisible', 'print:hidden');
    },
  );

  // toHaveValue reads a number, for which 04, 4.0 and 4 are the same: only the text tells
  it.each(['04', '4.0'])('writes 4 again when the guest leaves %s in the field', async (text) => {
    const user = userEvent.setup();
    render(<Recipe />);
    await user.click(field());
    await user.keyboard('4');
    await user.clear(field());
    await user.paste(text);
    expect(field()).toHaveDisplayValue(text);

    await user.tab();

    expect(field()).toHaveDisplayValue('4');
    expect(field()).toBeValid();
    expect(onChange).toHaveBeenLastCalledWith(4);
  });

  it('keeps the last number when the field is left empty', async () => {
    const user = userEvent.setup();
    render(<Recipe />);
    await user.click(field());
    await user.keyboard('12');
    onChange.mockClear();

    await user.clear(field());
    expect(field()).toBeInvalid();
    await user.keyboard('abc');
    await user.tab();

    expect(field()).toHaveValue(12);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('accepts the largest number', async () => {
    const user = userEvent.setup();
    render(<Recipe />);
    await user.click(field());
    await user.keyboard('999');

    expect(onChange).toHaveBeenLastCalledWith(999);
    expect(field()).toBeValid();
  });

  it('reads in French, without a serious accessibility violation', async () => {
    await i18n.changeLanguage('fr');
    const user = userEvent.setup();
    const { container } = render(<Recipe />);
    const count = screen.getByRole('spinbutton', { name: 'Nombre de verres' });

    await user.clear(count);

    expect(count).toHaveAccessibleDescription('Nombre entier de 1 à 999');
    expect(await axe(container)).toHaveNoViolations();
  });
});
