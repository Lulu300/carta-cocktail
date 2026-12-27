import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImportPreviewResponse } from '../../types';
import {
  buildBottle,
  buildBottleRef,
  buildCategory,
  buildCategoryRef,
  buildUnit,
  buildUnitRef,
} from '../../test/factories';
import i18n from '../../i18n';
import ImportStepResolve from './ImportStepResolve';
import { buildAutoResolutions } from './importResolutions';
import type { ImportReferenceLists } from './useImportReferenceLists';

const gram = buildUnit({ id: 1, name: 'Gram', abbreviation: 'g', conversionFactorToMl: null });
const measure = buildUnit({
  id: 2,
  name: 'Traditional bar measure',
  abbreviation: 'measure',
  conversionFactorToMl: 100,
});
const ounce = buildUnit({ id: 3, name: 'Ounce', abbreviation: 'oz', conversionFactorToMl: 10 });
const rum = buildCategory({ id: 1, name: 'Rum' });
const upperRum = buildCategory({ id: 2, name: 'RUM' });
const LISTS: ImportReferenceLists = {
  units: [gram, measure, ounce],
  categories: [],
  bottles: [],
  ingredients: [],
  categoryTypes: [],
  hasError: false,
  areBottlesKnown: true,
  hasReadStockSincePreview: true,
};

/** The merged unit comes second: its row, and the notice in it, can start below the visible list. */
const PREVIEW: ImportPreviewResponse = {
  cocktail: { name: 'Punch', description: null, tags: [], alreadyExists: false },
  units: [
    { ref: buildUnitRef({ abbreviation: 'g' }), existingMatch: gram, status: 'matched' },
    {
      ref: buildUnitRef({
        name: 'Traditional bar measure',
        abbreviation: 'Measure',
        conversionFactorToMl: 10,
        merged: {
          spellings: ['MEASURE', 'Measure'],
          differingFields: [],
          stockConversion: { inFile: 10, inStock: 100 },
        },
      }),
      existingMatch: measure,
      status: 'matched',
    },
  ],
  categories: [],
  bottles: [],
  ingredients: [],
  negativeQuantities: [],
};

const onNext = vi.fn();
beforeEach(() => onNext.mockClear());

/** Holds the choices like the wizard does. */
function Harness({
  preview = PREVIEW,
  lists = LISTS,
}: {
  preview?: ImportPreviewResponse;
  lists?: ImportReferenceLists;
}) {
  const [resolutions, setResolutions] = useState(() => buildAutoResolutions(preview));
  const [corrections, setCorrections] = useState<Record<number, string>>({});
  return (
    <ImportStepResolve
      preview={preview}
      resolutions={resolutions}
      reusable={{}}
      onChange={setResolutions}
      corrections={corrections}
      onCorrect={(line, value) => setCorrections({ ...corrections, [line]: value })}
      lists={lists}
      canGoBack
      onBack={vi.fn()}
      onNext={onNext}
    />
  );
}

const TO_CHECK = 'Check the conversions under Units: doses may change.';
const RESOLVED = 'All dependencies are resolved';
const DETAIL = /Conversion in the file: 10 ml\. Conversion of “measure” in stock: 100 ml\./;
const next = () => screen.getByRole('button', { name: 'Next' });

describe('ImportStepResolve - a merged unit that converts otherwise in stock', () => {
  it.each([
    { language: 'en', toCheck: TO_CHECK, resolved: RESOLVED, nextName: 'Next' },
    {
      language: 'fr',
      toCheck: 'Vérifiez les conversions dans Unités : les doses peuvent changer.',
      resolved: 'Toutes les dépendances sont résolues',
      nextName: 'Suivant',
    },
  ])('replaces the success above the list, and still continues: $language', async (test) => {
    await i18n.changeLanguage(test.language);
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByText(test.toCheck)).toHaveAttribute('role', 'status');
    expect(screen.queryByText(test.resolved)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: test.nextName }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('warns even when the row that explains it is folded', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByText(DETAIL)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Traditional bar measure/ }));

    expect(screen.queryByText(DETAIL)).not.toBeInTheDocument();
    expect(screen.getByText(TO_CHECK)).toBeInTheDocument();
  });

  it('follows the choice like the row does, back and forth', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const expectGap = (isGap: boolean) => {
      for (const text of [TO_CHECK, /Conversion in the file/]) {
        if (isGap) expect(screen.getByText(text)).toBeInTheDocument();
        else expect(screen.queryByText(text)).not.toBeInTheDocument();
      }
      expect(screen.queryAllByText(RESOLVED)).toHaveLength(isGap ? 0 : 1);
      expect(next()).toBeEnabled();
    };
    expectGap(true);

    const existing = screen.getByLabelText('Existing entry');
    await user.selectOptions(existing, 'Ounce (oz)');
    expectGap(false);
    await user.selectOptions(existing, 'Traditional bar measure (measure)');
    expectGap(true);

    // A new unit named like the one in stock uses that one
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectGap(true);
    const abbreviation = screen.getByLabelText(/^Abbreviation/);
    await user.type(abbreviation, '2');
    expectGap(false);
    await user.type(abbreviation, '{Backspace}');
    expectGap(true);
  });

  it('warns from the preview alone while the lists are loading', () => {
    render(<Harness lists={{ ...LISTS, units: [] }} />);

    expect(screen.getByText(TO_CHECK)).toBeInTheDocument();
  });

  it('leaves the success to a unit the file writes in one way', () => {
    const [first, second] = PREVIEW.units;
    render(
      <Harness
        preview={{
          ...PREVIEW,
          units: [first!, { ...second!, ref: { ...second!.ref, merged: undefined } }],
        }}
      />,
    );

    expect(screen.getByText(RESOLVED)).toBeInTheDocument();
    expect(screen.queryByText(TO_CHECK)).not.toBeInTheDocument();
  });

  it('lets a choice still to make come first', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        preview={{
          ...PREVIEW,
          categories: [
            {
              ref: buildCategoryRef({ name: 'rum' }),
              existingMatch: null,
              status: 'ambiguous',
              ambiguousMatches: [rum, upperRum],
            },
          ],
        }}
        lists={{ ...LISTS, categories: [rum, upperRum] }}
      />,
    );
    expect(screen.getByText('1 dependency to resolve')).toBeInTheDocument();
    expect(screen.queryByText(TO_CHECK)).not.toBeInTheDocument();
    expect(next()).toBeDisabled();

    const [, category] = screen.getAllByLabelText('Existing entry');
    await user.selectOptions(category!, 'RUM');
    expect(screen.getByText(TO_CHECK)).toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it('lets a quantity to correct come first', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        preview={{
          ...PREVIEW,
          negativeQuantities: [
            { line: 0, sourceName: 'Lime', unitAbbreviation: 'g', quantity: -1 },
          ],
        }}
      />,
    );
    expect(screen.queryByText(TO_CHECK)).not.toBeInTheDocument();
    expect(next()).toBeDisabled();

    await user.type(screen.getByRole('spinbutton'), '1');
    expect(screen.getByText(TO_CHECK)).toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it('keeps the error of a bottle preferred twice on a row', () => {
    const bottle = buildBottle({ id: 5, name: 'Havana 3' });
    const preferred = (preferredIndex: number) => ({
      ref: buildBottleRef({ key: `0-${preferredIndex}`, line: 0, preferredIndex }),
      existingMatch: bottle,
      status: 'matched' as const,
    });
    render(<Harness preview={{ ...PREVIEW, bottles: [preferred(0), preferred(1)] }} />);

    const error = 'Choose different preferred bottles on the same row or skip the duplicate.';
    expect(within(screen.getByRole('alert')).getByText(error)).toBeInTheDocument();
    expect(screen.queryByText(TO_CHECK)).not.toBeInTheDocument();
    expect(next()).toBeDisabled();
  });
});
