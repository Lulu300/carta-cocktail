import { describe, expect, it } from 'vitest';
import { collectImportReferences, type ImportedLine } from './importReferences';

function collect(...ingredients: ImportedLine[]) {
  return collectImportReferences({ name: 'Punch', ingredients });
}

const bottle = { sourceType: 'BOTTLE', sourceName: 'Maison', quantity: 1 } as const;
const category = { sourceType: 'CATEGORY', sourceName: 'Rum', quantity: 2 } as const;
const ingredient = { sourceType: 'INGREDIENT', sourceName: 'Lime', quantity: 3 } as const;

describe('collectImportReferences', () => {
  it('keys bottles by file and preference indices, ignoring preferences outside category lines', () => {
    const repeated = { name: 'Maison', categoryName: 'RUM' };
    const refs = collect(
      { ...bottle, position: 40, preferredBottles: [repeated] },
      { ...ingredient, position: 7, preferredBottles: [repeated] },
      {
        ...category,
        position: 90,
        sourceDetail: { type: 'SYRUP' },
        preferredBottles: [
          repeated,
          repeated,
          { name: 'Old' },
          { name: 'Moved', categoryName: 'Gin' },
        ],
      },
      { ...bottle, position: 7, sourceDetail: { categoryName: 'Rum' } },
    );

    const direct = { name: 'Maison', categoryType: 'SPIRIT' };
    const preferred = { line: 2, categoryName: 'Rum', categoryType: 'SYRUP' };
    expect(refs.bottles).toStrictEqual([
      { ...direct, key: '0', line: 0, categoryName: '' },
      { ...preferred, key: '2/0', preferredIndex: 0, name: 'Maison' },
      { ...preferred, key: '2/1', preferredIndex: 1, name: 'Maison' },
      { ...preferred, key: '2/2', preferredIndex: 2, name: 'Old' },
      {
        ...preferred,
        key: '2/3',
        preferredIndex: 3,
        name: 'Moved',
        conflictingCategoryName: 'Gin',
      },
      { ...direct, key: '3', line: 3, categoryName: 'Rum' },
    ]);
    expect([...refs.categoryMentions.keys()]).toEqual(['rum']);
    expect(refs.categoryMentions.get('rum')?.map(({ spelling, line }) => [spelling, line])).toEqual(
      [
        ['Rum', 2],
        ['RUM', 2],
        ['RUM', 2],
        ['Rum', 3],
      ],
    );
    expect(refs.categories.get('rum')?.merged).toEqual({
      spellings: ['Rum', 'RUM'],
      differingFields: [],
    });
  });

  it('keeps the first bottle category until a category line supplies its own values', () => {
    const first = { ...bottle, sourceDetail: { categoryName: 'RUM', categoryType: 'SYRUP' } };
    const later = {
      ...bottle,
      sourceDetail: { categoryName: 'rum', categoryNameTranslations: { fr: 'Rhum' } },
    };
    expect(collect(first, later).categories.get('rum')).toEqual({
      name: 'RUM',
      type: 'SYRUP',
      desiredStock: 1,
      nameTranslations: null,
      merged: { spellings: ['RUM', 'rum'], differingFields: ['nameTranslations'] },
    });

    const refs = collect(
      first,
      { ...category, sourceName: 'Gin' },
      { ...category, sourceDetail: { desiredStock: 5 } },
      { ...category, sourceDetail: { type: '', desiredStock: 0 } },
      later,
    );
    expect([...refs.categories.keys()]).toEqual(['rum', 'gin']);
    expect(refs.categories.get('rum')).toEqual({
      name: 'Rum',
      type: 'SPIRIT',
      desiredStock: 0,
      nameTranslations: null,
      merged: {
        spellings: ['RUM', 'Rum', 'rum'],
        differingFields: ['type', 'desiredStock', 'nameTranslations'],
      },
    });
  });

  it.each([
    { translations: undefined, lost: [] },
    { translations: null, lost: ['nameTranslations'] },
    { translations: {}, lost: ['nameTranslations'] },
  ])(
    'distinguishes an omitted translation from a cleared one ($translations)',
    ({ translations, lost }) => {
      const refs = collect(
        { ...category, sourceDetail: { nameTranslations: { fr: 'Rhum' } } },
        {
          ...bottle,
          sourceDetail: { categoryName: 'RUM', categoryNameTranslations: translations },
        },
      );
      expect(refs.categories.get('rum')?.merged?.differingFields).toEqual(lost);
    },
  );

  it('keys distinct ingredient spellings exactly and keeps the last details of each', () => {
    const detail = { icon: '🍋', nameTranslations: { fr: 'Citron vert' } };
    const refs = collect(
      ingredient,
      { ...ingredient, sourceName: 'Mint' },
      { ...ingredient, sourceName: 'lime' },
      { ...ingredient, sourceDetail: detail },
    );
    expect([...refs.ingredientSpellings]).toEqual([
      ['lime', ['Lime', 'lime']],
      ['mint', ['Mint']],
    ]);
    expect([...refs.ingredients]).toStrictEqual([
      ['Lime', { name: 'Lime', key: 'Lime', ...detail }],
      ['mint', { name: 'Mint', icon: null, nameTranslations: null }],
      ['lime', { name: 'lime', key: 'lime', icon: null, nameTranslations: null }],
    ]);
  });

  it('retains every unit factor for collision checks while proposing the last unit', () => {
    const unit = { abbreviation: 'CL', name: 'Centilitre', conversionFactorToMl: 10 };
    const last = { abbreviation: 'Cl', name: 'Cup', conversionFactorToMl: 250 };
    const refs = collect(
      { ...bottle, unit: { ...unit, nameTranslations: { fr: 'Centilitre' } }, position: 30 },
      { ...ingredient, unit: null },
      { ...category, unit: { abbreviation: 'CL' } },
      { ...ingredient, unit: { abbreviation: 'Cl', conversionFactorToMl: null } },
      { ...ingredient, unit: last, position: 2 },
    );
    expect(
      refs.unitMentions
        .get('cl')
        ?.map(({ spelling, line, details }) => [spelling, line, details.conversionFactorToMl]),
    ).toStrictEqual([
      ['CL', 0, 10],
      ['CL', 2, undefined],
      ['Cl', 3, null],
      ['Cl', 4, 250],
    ]);
    expect([...refs.units]).toEqual([
      [
        'cl',
        {
          ...last,
          nameTranslations: null,
          merged: { spellings: ['CL', 'Cl'], differingFields: ['name', 'nameTranslations'] },
        },
      ],
    ]);
  });
});
