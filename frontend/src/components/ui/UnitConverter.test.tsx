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
function converter(quantity: number, from: Unit) {
  return (
    <AuthProvider>
      <UnitConverter quantity={quantity} unit={from} />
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
    const panel = document.getElementById(button.getAttribute('aria-controls')!);
    // The recipe list bounds the panel. Playwright checks the rendered width and placement.
    expect(panel).toHaveClass('w-48', 'max-w-full', 'print:hidden');
    expect(screen.getByRole('button', { name: /3 cl/, pressed: true })).toBeInTheDocument();
  });

  it('lets the keyboard reach the last conversion without loading the units again', async () => {
    const requests = captureRequest('get', '/api/public/units');
    const user = userEvent.setup();
    render(converter(3, CENTILITER));
    const trigger = await screen.findByRole('button', { name: '3 cl' });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    for (const name of ['3 cl', '30 ml', '1.01 oz']) {
      await user.tab();
      expect(screen.getByRole('button', { name, pressed: name === '3 cl' })).toHaveFocus();
    }
    await user.keyboard('{Enter}');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAccessibleName('1.01 oz');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: '1.01 oz', pressed: true })).toHaveTextContent('✓');
    expect(requests.count()).toBe(1);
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

  // E-88: four to seven dashes each read differently once converted to cups
  it.each([
    ['en', ['0.0096 cup', '0.012 cup', '0.014 cup', '0.017 cup']],
    ['fr', ['0,0096 tasse', '0,012 tasse', '0,014 tasse', '0,017 tasse']],
  ])('tells small cup doses apart in %s', async (language, cups) => {
    await i18n.changeLanguage(language);
    const dash = unit(6, 'dash', 0.6);
    const cup = buildUnit({
      id: 5,
      name: 'Tasse',
      nameTranslations: { fr: 'Tasse', en: 'Cup' },
      conversionFactorToMl: 250,
      menuDisplay: 'NAME',
    });
    mockApiResponse('get', '/api/public/units', [dash, cup]);
    const user = userEvent.setup();
    const { rerender } = render(converter(4, dash));
    const trigger = await screen.findByRole('button', { name: '4 dash' });
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: cups[0] }));

    for (const [index, text] of cups.entries()) {
      rerender(converter(4 + index, dash));
      expect(trigger).toHaveAccessibleName(text);
    }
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
