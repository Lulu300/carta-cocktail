import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import { act, render, screen } from '../../test/test-utils';
import { buildUnit } from '../../test/factories';
import { mockApiResponse, mockNetworkError } from '../../test/msw/utils';
import UnitConverter from './UnitConverter';

function unit(id: number, abbreviation: string, conversionFactorToMl: number | null) {
  return buildUnit({
    id,
    name: abbreviation,
    abbreviation,
    conversionFactorToMl,
    menuDisplay: conversionFactorToMl === null ? 'NAME' : 'ABBREVIATION',
  });
}

const CENTILITER = unit(1, 'cl', 10);

beforeEach(() => {
  mockApiResponse('get', '/api/public/units', [
    unit(1, 'cl', 10),
    unit(2, 'ml', 1),
    unit(3, 'oz', 29.57),
  ]);
});

describe('UnitConverter', () => {
  it('shows a plain quantity for a unit it cannot convert', async () => {
    mockApiResponse('get', '/api/public/units', [unit(1, 'cl', 10), unit(4, 'pinch', null)]);
    render(<UnitConverter quantity={2} unit={unit(4, 'pinch', null)} />);
    expect(await screen.findByText('2 pinch')).toBeInTheDocument();
    // Still plain once the units have loaded
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  // E-69 (U35): the trigger and the conversions follow the menu display of each unit
  it('writes each unit as the menu does: its translated name or its abbreviation', async () => {
    const user = userEvent.setup();
    const tablespoon = buildUnit({
      id: 5,
      name: 'Cuillère à soupe',
      nameTranslations: { en: 'Tablespoon' },
      pluralNameTranslations: { en: 'Tablespoons' },
      abbreviation: 'cs',
      conversionFactorToMl: 15,
      menuDisplay: 'NAME',
    });
    mockApiResponse('get', '/api/public/units', [CENTILITER, tablespoon]);
    render(<UnitConverter quantity={2} unit={tablespoon} />);

    await user.click(await screen.findByRole('button', { name: '2 tablespoons' }));

    expect(screen.getByRole('button', { name: '3 cl' })).toBeInTheDocument();
  });

  it('shows a plain quantity when the units cannot be loaded', async () => {
    mockNetworkError('get', '/api/public/units');
    render(<UnitConverter quantity={3} unit={CENTILITER} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText('3 cl')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the conversions from a button that reports its state', async () => {
    const user = userEvent.setup();
    render(<UnitConverter quantity={3} unit={CENTILITER} />);
    const button = await screen.findByRole('button', { name: '3 cl' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3 cl/, pressed: true })).toBeInTheDocument();
  });

  it('converts to the chosen unit and marks it as selected', async () => {
    const user = userEvent.setup();
    render(<UnitConverter quantity={3} unit={CENTILITER} />);
    await user.click(await screen.findByRole('button', { name: '3 cl' }));

    await user.click(screen.getByRole('button', { name: /30 ml/ }));

    const button = screen.getByRole('button', { name: '30 ml' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    await user.click(button);
    expect(screen.getByRole('button', { name: /30 ml/, pressed: true })).toBeInTheDocument();
  });

  it('closes on Escape and gives the focus back to its button', async () => {
    const user = userEvent.setup();
    render(<UnitConverter quantity={3} unit={CENTILITER} />);
    const button = await screen.findByRole('button', { name: '3 cl' });
    await user.click(button);

    await user.keyboard('{Escape}');

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('keeps the selected conversion in sync with the language and the original dose', async () => {
    const user = userEvent.setup();
    const ml = unit(2, 'ml', 1);
    const cup = buildUnit({
      id: 5,
      name: 'Tasse',
      nameTranslations: { fr: 'Tasse', en: 'Cup' },
      conversionFactorToMl: 250,
      menuDisplay: 'NAME',
    });
    mockApiResponse('get', '/api/public/units', [ml, cup, unit(4, 'pinch', null)]);
    const { rerender } = render(<UnitConverter quantity={1} unit={ml} />);
    const trigger = await screen.findByRole('button', { name: '1 ml' });

    await user.click(trigger);
    expect(screen.queryByRole('button', { name: /pinch/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '0.004 cup' }));
    expect(trigger).toHaveAccessibleName('0.004 cup');
    await act(() => i18n.changeLanguage('fr'));
    expect(trigger).toHaveAccessibleName('0,004 tasse');

    rerender(<UnitConverter quantity={0.06} unit={ml} />);
    expect(trigger).toHaveAccessibleName('0,00024 tasse');
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: '0,06 ml' }));
    expect(trigger).toHaveAccessibleName('0,06 ml');
  });

  it.each([
    ['en', '1.5 cl', '3.33 cs', '0.51 oz'],
    ['fr', '1,5 cl', '3,33 cs', '0,51 oz'],
  ])(
    'writes the quantities in %s and converts back to the original',
    async (language, original, spoons, ounces) => {
      await i18n.changeLanguage(language);
      mockApiResponse('get', '/api/public/units', [
        unit(1, 'cl', 10),
        unit(2, 'cs', 4.5),
        unit(3, 'oz', 29.5735),
      ]);
      const user = userEvent.setup();
      render(<UnitConverter quantity={1.5} unit={CENTILITER} />);
      await user.click(await screen.findByRole('button', { name: original }));
      expect(screen.getByRole('button', { name: ounces })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: spoons }));
      const trigger = screen.getByRole('button', { name: spoons });
      await user.click(trigger);
      await user.click(screen.getByRole('button', { name: original }));

      expect(screen.getByRole('button', { name: original, expanded: false })).toBeInTheDocument();
    },
  );
});
