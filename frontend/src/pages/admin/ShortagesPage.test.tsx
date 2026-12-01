import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { render, screen, within } from '../../test/test-utils';
import userEvent from '@testing-library/user-event';
import i18n from '../../i18n';
import { axe } from '../../test/axe';
import { buildCategoryType, buildShortage, buildShortageBottle } from '../../test/factories';
import {
  captureRequest,
  mockApiError,
  mockApiPending,
  mockApiResponse,
} from '../../test/msw/utils';
import ShortagesPage from './ShortagesPage';

const vodka = buildShortage({
  category: { id: 1, name: 'Vodka', desiredStock: 3, minimumPercent: 30 },
  totalPercent: 100,
  requiredPercent: 230,
  bottles: [buildShortageBottle({ id: 11, name: 'Absolut', remainingPercent: 100 })],
});
const gin = buildShortage({
  category: {
    id: 2,
    name: 'Gin',
    nameTranslations: { en: 'Dry gin', fr: 'Gin sec' },
    categoryType: { name: 'LIQUEUR', nameTranslations: { en: 'Liqueur' }, color: 'purple' },
    desiredStock: 1,
  },
  totalPercent: 20,
  requiredPercent: 30,
  bottles: [
    buildShortageBottle({ id: 21, name: 'Tanqueray', remainingPercent: 0 }),
    buildShortageBottle({
      id: 22,
      name: 'Hendricks',
      remainingPercent: 20,
      capacityMl: 500,
      openedAt: '2026-11-02T00:00:00.000Z',
      location: 'Top shelf',
    }),
  ],
});
const rum = buildShortage({
  category: { id: 3, name: 'Rum', desiredStock: 2, minimumPercent: 30 },
  totalPercent: 0,
  requiredPercent: 130,
  totalUsable: 0,
  bottles: [],
});

function mockShortages(items = [vodka, gin]) {
  mockApiResponse('get', '/api/shortages', items);
}

/** The card of a category, found by its title. */
function getCard(name: string): HTMLElement {
  return screen.getByRole('article', { name });
}

/** The bottles listed in a card, in order. */
function bottleItems(card: HTMLElement): HTMLElement[] {
  return within(card).queryAllByRole('listitem');
}

describe('ShortagesPage', () => {
  it('shows a card per short category, with its localized name and type badge', async () => {
    mockShortages();
    render(<ShortagesPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Shortages' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Vodka' })).toBeInTheDocument();
    // English name of the category and of its type, with the badge color of the type
    expect(screen.getByRole('heading', { name: 'Dry gin' })).toBeInTheDocument();
    expect(within(getCard('Dry gin')).getByText('Liqueur')).toHaveClass('bg-purple-500/20');
    expect(within(getCard('Vodka')).getByText('SPIRIT')).toHaveClass('bg-blue-500/20');
  });

  describe('type badge of a category whose type name HTML would hide', () => {
    // Data older than v1.9.0 can hold ' SPIRIT ' next to 'SPIRIT', and a type with an empty name.
    const shortageOfType = (
      name: string,
      type: string,
      nameTranslations?: Record<string, string>,
    ) =>
      buildShortage({
        category: {
          name,
          type,
          categoryType: buildCategoryType({
            name: type,
            nameTranslations: nameTranslations ?? null,
            color: 'gray',
          }),
        },
      });

    it('tells the stored names apart, and labels the empty name', async () => {
      mockShortages([
        shortageOfType('Rum', ' SPIRIT '),
        shortageOfType('Gin', 'SPIRIT'),
        shortageOfType('Water', ''),
      ]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(within(getCard('Rum')).getByText('␣SPIRIT␣ (with spaces)')).toBeInTheDocument();
      expect(within(getCard('Gin')).getByText('SPIRIT')).toBeInTheDocument();
      expect(within(getCard('Water')).getByText('(no name)')).toBeInTheDocument();
    });

    it('adds the stored name to a translation that would hide it', async () => {
      const nameTranslations = { en: 'Spirits' };
      mockShortages([
        shortageOfType('Rum', ' SPIRIT ', nameTranslations),
        shortageOfType('Gin', 'SPIRIT', nameTranslations),
      ]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(
        within(getCard('Rum')).getByText('Spirits – ␣SPIRIT␣ (with spaces)'),
      ).toBeInTheDocument();
      expect(within(getCard('Gin')).getByText('Spirits')).toBeInTheDocument();
    });
  });

  it('shows the stock, the requirement, the deficit and the threshold of each category', async () => {
    mockShortages();
    render(<ShortagesPage />);

    await screen.findByRole('heading', { name: 'Vodka' });
    const card = getCard('Vodka');
    // Each figure follows its label
    const figure = (label: string) => within(card).getByText(label).nextElementSibling?.textContent;
    expect(figure('Stock left')).toBe('100%');
    expect(figure('Stock needed')).toBe('230%');
    // Deficit: 230 - 100
    expect(figure('Missing')).toBe('-130%');
    expect(figure('Bottles not empty')).toBe('1');
    expect(figure('Desired bottles')).toBe('3');
    expect(figure('Alert threshold')).toBe('30%');
  });

  describe('summary in words', () => {
    it('tells how many bottles are missing to reach the desired stock', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Vodka' });
      expect(
        within(getCard('Vodka')).getByText(
          'You are missing the equivalent of 1.3 bottles to reach 3 desired bottles.',
        ),
      ).toBeInTheDocument();
      expect(
        within(getCard('Vodka')).getByText(
          'Alert when the stock falls below 230%: the equivalent of 2 full bottles plus a last one at 30%.',
        ),
      ).toBeInTheDocument();
      expect(
        within(getCard('Dry gin')).getByText(
          'You are missing the equivalent of 0.1 bottles to reach 1 desired bottle.',
        ),
      ).toBeInTheDocument();
      expect(
        within(getCard('Dry gin')).getByText('Alert when the stock falls below 30% of a bottle.'),
      ).toBeInTheDocument();
    });

    it('rounds the missing stock up, never down to nothing', async () => {
      mockShortages([{ ...rum, totalPercent: 129, requiredPercent: 130 }]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(
        screen.getByText(
          'You are missing the equivalent of 0.1 bottles to reach 2 desired bottles.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Alert when the stock falls below 130%: the equivalent of 1 full bottle plus a last one at 30%.',
        ),
      ).toBeInTheDocument();
    });

    it('uses one bottle in the singular', async () => {
      mockShortages([{ ...rum, totalPercent: 30 }]);
      render(<ShortagesPage />);

      expect(
        await screen.findByText(
          'You are missing the equivalent of 1 bottle to reach 2 desired bottles.',
        ),
      ).toBeInTheDocument();
    });
  });

  describe('bottles of each category', () => {
    afterEach(() => {
      window.history.replaceState({}, '', '/');
    });

    it('lists them in the order received, each with its level, size and state', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Dry gin' });
      const card = getCard('Dry gin');
      expect(
        within(card).getByRole('heading', { name: 'Bottles of this category (2)' }),
      ).toBeInTheDocument();
      const [empty, low] = bottleItems(card);
      expect(within(empty!).getByRole('link', { name: 'Tanqueray' })).toBeInTheDocument();
      expect(within(empty!).getByText('Empty')).toBeInTheDocument();
      expect(within(empty!).getByText('0%')).toBeInTheDocument();
      expect(within(empty!).getByText('700 ml · Sealed')).toBeInTheDocument();

      expect(within(low!).getByRole('link', { name: 'Hendricks' })).toBeInTheDocument();
      expect(within(low!).queryByText('Empty')).not.toBeInTheDocument();
      expect(within(low!).getByText('20%')).toBeInTheDocument();
      expect(within(low!).getByText('500 ml · Opened · Top shelf')).toBeInTheDocument();
      const bar = low!.querySelector<HTMLElement>('[style]');
      expect(bar).toHaveStyle({ width: '20%' });
    });

    it('links each bottle to its form on the bottles page', async () => {
      const user = userEvent.setup();
      mockShortages();
      render(<ShortagesPage />);

      const link = await screen.findByRole('link', { name: 'Hendricks' });
      expect(link).toHaveAttribute('href', '/admin/bottles?edit=22');
      expect(screen.getByRole('link', { name: 'Absolut' })).toHaveAttribute(
        'href',
        '/admin/bottles?edit=11',
      );

      await user.click(link);
      expect(`${window.location.pathname}${window.location.search}`).toBe('/admin/bottles?edit=22');
    });

    it('says when a category has no bottle, and offers to add one in it', async () => {
      const user = userEvent.setup();
      mockShortages([rum]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      const card = getCard('Rum');
      expect(within(card).getByText('No bottles in this category.')).toBeInTheDocument();
      expect(bottleItems(card)).toHaveLength(0);
      const add = within(card).getByRole('link', { name: 'Add a bottle' });
      expect(add).toHaveAttribute('href', '/admin/bottles?newInCategory=3');

      await user.click(add);
      expect(`${window.location.pathname}${window.location.search}`).toBe(
        '/admin/bottles?newInCategory=3',
      );
    });

    it('offers to add a bottle in a category that has some too', async () => {
      mockShortages();
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Vodka' });
      expect(within(getCard('Vodka')).getByRole('link', { name: 'Add a bottle' })).toHaveAttribute(
        'href',
        '/admin/bottles?newInCategory=1',
      );
      expect(within(getCard('Vodka')).queryByText('No bottles in this category.')).toBeNull();
    });

    it('has no accessibility violation', async () => {
      mockShortages([vodka, gin, rum]);
      const { container } = render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Rum' });
      expect(await axe(container)).toHaveNoViolations();
    });
  });

  describe('in French', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('fr');
    });

    it('writes the summary, the bottles and the empty category in French', async () => {
      mockShortages([gin, { ...rum, totalPercent: 90 }]);
      render(<ShortagesPage />);

      await screen.findByRole('heading', { name: 'Gin sec' });
      const ginCard = getCard('Gin sec');
      expect(
        within(ginCard).getByText(
          "Il vous manque l'équivalent de 0,1 bouteille pour atteindre 1 bouteille souhaitée.",
        ),
      ).toBeInTheDocument();
      expect(
        within(ginCard).getByText("Alerte quand le stock passe sous 30 % d'une bouteille."),
      ).toBeInTheDocument();
      expect(within(ginCard).getByText('Vide')).toBeInTheDocument();
      expect(within(ginCard).getByText('500 ml · Ouverte · Top shelf')).toBeInTheDocument();

      const rumCard = getCard('Rum');
      expect(
        within(rumCard).getByText(
          "Il vous manque l'équivalent de 0,4 bouteille pour atteindre 2 bouteilles souhaitées.",
        ),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByText(
          "Alerte quand le stock passe sous 130 % : l'équivalent de 1 bouteille pleine et d'une dernière à 30 %.",
        ),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByText('Aucune bouteille dans cette catégorie.'),
      ).toBeInTheDocument();
      expect(
        within(rumCard).getByRole('link', { name: 'Ajouter une bouteille' }),
      ).toBeInTheDocument();
    });
  });

  it('shows a message when nothing is short', async () => {
    mockShortages([]);
    render(<ShortagesPage />);
    expect(await screen.findByText('All stock levels are sufficient!')).toBeInTheDocument();
  });

  it('shows a loading message instead of "no shortages" while loading', () => {
    mockApiPending('get', '/api/shortages');
    render(<ShortagesPage />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('All stock levels are sufficient!')).not.toBeInTheDocument();
  });

  it('shows an error with a retry button when loading fails', async () => {
    const user = userEvent.setup();
    mockApiError('get', '/api/shortages', 500, 'Database unavailable');
    render(<ShortagesPage />);

    expect(await screen.findByText('An error occurred')).toBeInTheDocument();
    expect(screen.queryByText('All stock levels are sufficient!')).not.toBeInTheDocument();

    mockShortages();
    const retried = captureRequest('get', '/api/shortages');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Vodka' })).toBeInTheDocument();
    expect(retried.count()).toBe(1);
    expect(screen.queryByText('An error occurred')).not.toBeInTheDocument();
  });

  it('renders a full bar instead of NaN when the required percent is 0', async () => {
    mockShortages([{ ...vodka, totalPercent: 0, requiredPercent: 0 }]);
    render(<ShortagesPage />);
    await screen.findByRole('heading', { name: 'Vodka' });

    const bar = getCard('Vodka').querySelector('.bg-danger');
    expect(bar).toHaveStyle({ width: '100%' });
  });
});
