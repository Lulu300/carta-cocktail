import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '../../../test/test-utils';
import AvailabilityWarnings from './AvailabilityWarnings';
import {
  buildAvailability,
  buildIngredientAvailability as line,
  buildLowStockResource,
} from '../../../test/factories';
import i18n from '../../../i18n';

describe('AvailabilityWarnings', () => {
  describe('in French', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('fr');
    });

    it('shows the names in the interface language and passes the serving count to the plural key', () => {
      const availability = buildAvailability({
        lowStock: [
          buildLowStockResource({
            sourceType: 'CATEGORY',
            name: 'Sugar syrup',
            nameTranslations: { fr: 'Sirop de sucre' },
            servings: 1,
          }),
        ],
        ingredients: [line({ nameTranslations: { fr: 'Amer' } })],
      });
      render(<AvailabilityWarnings availability={availability} loading={false} />);

      expect(screen.getByRole('link', { name: 'Sirop de sucre' })).toBeInTheDocument();
      expect(screen.getByText('— plus que 1 dose')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Amer' })).toBeInTheDocument();
    });

    it('names an orphan line with the unknown source label, without a link', () => {
      const availability = buildAvailability({
        ingredients: [
          line({
            name: '',
            nameTranslations: null,
            orphan: true,
            sourceId: null,
            missingReason: null,
          }),
        ],
      });
      render(<AvailabilityWarnings availability={availability} loading={false} />);

      expect(screen.getByText('Source inconnue')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });
  });

  describe('says why a line is missing and links to where to act (U20)', () => {
    it.each([
      [
        'a category without bottle',
        line({
          sourceType: 'CATEGORY',
          sourceId: 4,
          name: 'Maraschino',
          missingReason: 'noBottle',
        }),
        'no bottle in this category: add one',
        '/admin/bottles?newInCategory=4',
      ],
      [
        'the empty bottles of a category',
        line({
          sourceType: 'CATEGORY',
          sourceId: 3,
          name: 'Soda water',
          missingReason: 'emptyBottles',
          emptyBottleNames: ['Perrier'],
        }),
        'empty bottle (Perrier): replace it',
        '/admin/bottles?newInCategory=3',
      ],
      [
        'an empty bottle',
        line({ sourceType: 'BOTTLE', sourceId: 7, name: 'Perrier', missingReason: 'emptyBottles' }),
        'empty bottle: replace it',
        '/admin/bottles?edit=7',
      ],
      [
        'a bottle with less than one serving',
        line({ sourceType: 'BOTTLE', sourceId: 7, name: 'Perrier', missingReason: 'notEnough' }),
        'less than one serving left: restock it',
        '/admin/bottles?edit=7',
      ],
      [
        'an ingredient marked unavailable',
        line({ sourceType: 'INGREDIENT', sourceId: 2, name: 'Egg white' }),
        'marked unavailable: switch it back on',
        '/admin/ingredients',
      ],
    ])('%s', (_case, missingLine, reason, path) => {
      const availability = buildAvailability({ isAvailable: false, ingredients: [missingLine] });
      render(<AvailabilityWarnings availability={availability} loading={false} />);

      expect(screen.getByRole('link', { name: missingLine.name })).toHaveAttribute('href', path);
      expect(screen.getByText(`— ${reason}`)).toBeInTheDocument();
    });

    it('plurals the empty bottles of a category', () => {
      const availability = buildAvailability({
        ingredients: [
          line({
            sourceType: 'CATEGORY',
            missingReason: 'emptyBottles',
            emptyBottleNames: ['Perrier', 'San Pellegrino'],
          }),
        ],
      });
      render(<AvailabilityWarnings availability={availability} loading={false} />);

      expect(
        screen.getByText('— empty bottles (Perrier, San Pellegrino): replace them'),
      ).toBeInTheDocument();
    });
  });

  it('links a low stock resource and a line without preferred bottle to their source', () => {
    const availability = buildAvailability({
      lowStock: [buildLowStockResource({ sourceId: 5, name: 'Chartreuse' })],
      ingredients: [
        line({
          sourceType: 'CATEGORY',
          sourceId: 6,
          name: 'Gin',
          isAvailable: true,
          preferredAvailable: false,
        }),
      ],
    });
    render(<AvailabilityWarnings availability={availability} loading={false} />);

    expect(screen.getByRole('link', { name: 'Chartreuse' })).toHaveAttribute(
      'href',
      '/admin/bottles?edit=5',
    );
    expect(screen.getByRole('link', { name: 'Gin' })).toHaveAttribute(
      'href',
      '/admin/bottles?newInCategory=6',
    );
  });

  it('wraps long names rather than cutting them', () => {
    const availability = buildAvailability({
      lowStock: [buildLowStockResource({ name: 'Chartreuse verte VEP 1605 Liqueur d’Élixir' })],
    });
    render(<AvailabilityWarnings availability={availability} loading={false} />);

    const item = screen.getByRole('listitem');
    expect(item.closest('ul')).toHaveClass('break-words');
    expect(item).not.toHaveClass('truncate');
  });

  it('lists every problem unless told to keep the first ones', () => {
    const missing = ['A', 'B', 'C'].map((name) => line({ name, nameTranslations: null }));
    const availability = buildAvailability({ isAvailable: false, ingredients: missing });
    const { unmount } = render(
      <AvailabilityWarnings availability={availability} loading={false} />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    unmount();

    render(<AvailabilityWarnings availability={availability} loading={false} maxListed={2} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('+1 more')).toBeInTheDocument();
  });

  // jsdom computes no colours: the availability-warnings journey measures the contrast itself
  it('writes the reasons and the count in the full colour of their alert (E-89)', () => {
    const availability = buildAvailability({
      isAvailable: false,
      lowStock: [1, 2, 3].map((sourceId) => buildLowStockResource({ sourceId })),
      ingredients: ['A', 'B', 'C'].map((name) => line({ name, nameTranslations: null })),
    });
    const { container } = render(
      <AvailabilityWarnings availability={availability} loading={false} maxListed={2} />,
    );

    expect(screen.getAllByText('+1 more')).toHaveLength(2);
    expect(container.querySelectorAll('[class*="opacity-"]')).toHaveLength(0);
  });

  it('shows nothing while loading', () => {
    const { container } = render(
      <AvailabilityWarnings availability={buildAvailability()} loading />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
