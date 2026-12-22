import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from '../../contexts/AuthContext';
import i18n from '../../i18n';
import { act, createTestQueryClient, render, screen, waitFor } from '../../test/test-utils';
import type { Unit } from '../../types';
import { buildUnit } from '../../test/factories';
import { captureRequest, mockApiResponse, mockNetworkError } from '../../test/msw/utils';
import { qk } from '../../queries/keys';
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

/** The units query reads the session: the converter needs its provider. */
function converter(quantity: number, from: Unit, glasses?: number) {
  return (
    <AuthProvider>
      <UnitConverter quantity={quantity} unit={from} glasses={glasses} />
    </AuthProvider>
  );
}

beforeEach(() => {
  mockApiResponse('get', '/api/public/units', [
    unit(1, 'cl', 10),
    unit(2, 'ml', 1),
    unit(3, 'oz', 29.57),
  ]);
});

describe('UnitConverter', () => {
  it('shows a plain quantity for a unit it cannot convert, without requesting the units', async () => {
    const requests = captureRequest('get', '/api/public/units');
    render(converter(2, unit(4, 'pinch', null)));
    expect(await screen.findByText('2 pinch')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requests.count()).toBe(0);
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
    render(converter(2, tablespoon));

    await user.click(await screen.findByRole('button', { name: '2 tablespoons' }));

    expect(screen.getByRole('button', { name: '3 cl' })).toBeInTheDocument();
  });

  it('shows a plain quantity when the units cannot be loaded', async () => {
    mockNetworkError('get', '/api/public/units');
    const queryClient = createTestQueryClient();
    render(converter(3, CENTILITER), { queryClient });
    expect(screen.getByText('3 cl')).toBeInTheDocument();
    await waitFor(() => expect(queryClient.getQueryState(qk.publicUnits)?.status).toBe('error'));
    expect(screen.getByText('3 cl')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the conversions from a button that reports its state', async () => {
    const user = userEvent.setup();
    render(converter(3, CENTILITER));
    const button = await screen.findByRole('button', { name: '3 cl' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3 cl/, pressed: true })).toBeInTheDocument();
  });

  it('converts to the chosen unit and marks it as selected', async () => {
    const user = userEvent.setup();
    render(converter(3, CENTILITER));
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
    render(converter(3, CENTILITER));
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
    const { rerender } = render(converter(1, ml));
    const trigger = await screen.findByRole('button', { name: '1 ml' });

    await user.click(trigger);
    expect(screen.queryByRole('button', { name: /pinch/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '0.004 cup' }));
    expect(trigger).toHaveAccessibleName('0.004 cup');
    await act(() => i18n.changeLanguage('fr'));
    expect(trigger).toHaveAccessibleName('0,004 tasse');

    rerender(converter(0.06, ml));
    expect(trigger).toHaveAccessibleName('0,00024 tasse');
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: '0,06 ml' }));
    expect(trigger).toHaveAccessibleName('0,06 ml');
  });

  // F-23
  describe('for several glasses', () => {
    it('makes the chosen unit follow the number of glasses, and back to one', async () => {
      const user = userEvent.setup();
      const { rerender } = render(converter(2, CENTILITER));
      const trigger = await screen.findByRole('button', { name: '2 cl' });
      await user.click(trigger);
      await user.click(screen.getByRole('button', { name: '20 ml' }));

      rerender(converter(2, CENTILITER, 4));
      expect(trigger).toHaveAccessibleName('80 ml');
      await user.click(trigger);
      expect(screen.getByRole('button', { name: /80 ml/, pressed: true })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '8 cl', pressed: false })).toBeInTheDocument();

      rerender(converter(2, CENTILITER, 1));
      expect(trigger).toHaveAccessibleName('20 ml');
      await user.click(screen.getByRole('button', { name: '2 cl' }));
      expect(trigger).toHaveAccessibleName('2 cl');
    });

    // 1 cl is 0.338 oz: rounded first, four glasses would read 1.36
    it.each([
      ['en', '1.35 oz'],
      ['fr', '1,35 oz'],
    ])('multiplies before it converts and rounds, in %s', async (language, ounces) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      render(converter(1, CENTILITER, 4));

      await user.click(await screen.findByRole('button', { name: '4 cl' }));

      expect(screen.getByRole('button', { name: ounces })).toBeInTheDocument();
    });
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
      render(converter(1.5, CENTILITER));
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
