import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  Category,
  CategoryType,
  EntityResolutionAction,
  ImportEntityRef,
  ImportEntityResolution,
  Unit,
} from '../../types';
import ImportEntityRow from './ImportEntityRow';
import { defaultCreateData, type ImportEntityType } from './importResolutions';
import type { ExistingOption } from './useImportReferenceLists';
import i18n from '../../i18n';
import {
  buildBottleRef,
  buildCategory,
  buildCategoryRef,
  buildCategoryType,
  buildUnit,
  buildUnitRef,
} from '../../test/factories';

interface HarnessProps {
  entity: ImportEntityResolution;
  type: ImportEntityType;
  existingOptions?: ExistingOption[];
  initial?: EntityResolutionAction;
  onChange?: (resolution: EntityResolutionAction) => void;
  categoryTypes?: CategoryType[];
  categories?: Category[];
  units?: Unit[];
  reusable?: ImportEntityRef[];
}

/** Holds the resolution like the resolve step does. */
function Harness({
  entity,
  type,
  existingOptions = [],
  initial,
  onChange,
  categoryTypes = [],
  categories = [],
  units = [],
  reusable = [],
}: HarnessProps) {
  const [resolution, setResolution] = useState(initial);
  return (
    <ImportEntityRow
      entity={entity}
      type={type}
      existingOptions={existingOptions}
      resolution={resolution}
      onChange={(next) => {
        const stored = type === 'bottles' ? { ...next, explicit: true } : next;
        setResolution(stored);
        onChange?.(next);
      }}
      allowSkip={type === 'bottles'}
      reusable={reusable}
      existingRows={{ categoryTypes, categories, units }}
    />
  );
}

const missingBottle: ImportEntityResolution = {
  ref: { name: 'Havana 3', categoryName: 'Rhum' },
  existingMatch: null,
  status: 'missing',
};

function createResolution(
  type: ImportEntityType,
  entity: ImportEntityResolution,
): EntityResolutionAction {
  return { action: 'create', data: defaultCreateData(type, entity.ref) };
}

describe('ImportEntityRow', () => {
  it('lets the admin clear the name, and flags it as required', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        initial={createResolution('bottles', missingBottle)}
        onChange={onChange}
      />,
    );

    const name = screen.getByLabelText(/Name \(brand\)/);
    await user.clear(name);

    expect(name).toHaveValue('');
    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: expect.objectContaining({ name: '' }),
    });
    expect(screen.getByText('Required')).toBeInTheDocument();
  });

  it('turns an emptied number field into null, never NaN', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        initial={createResolution('bottles', missingBottle)}
        onChange={onChange}
      />,
    );

    const capacity = screen.getByLabelText(/Capacity \(ml\)/);
    await user.clear(capacity);

    expect(capacity).toHaveValue(null);
    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: expect.objectContaining({ capacityMl: null }),
    });
    expect(screen.getByText('Enter a whole number of ml, greater than 0')).toBeInTheDocument();

    await user.type(capacity, '750');
    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: expect.objectContaining({ capacityMl: 750 }),
    });
    expect(
      screen.queryByText('Enter a whole number of ml, greater than 0'),
    ).not.toBeInTheDocument();
  });

  it('disables "use existing" when nothing can be picked', () => {
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        initial={createResolution('bottles', missingBottle)}
      />,
    );

    expect(screen.getByRole('button', { name: 'Use existing' })).toBeDisabled();
  });

  it('picks the first bottle of the same category when switching to an existing one', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const options = [
      { id: 1, name: 'Gordon', category: { name: 'Gin' } },
      { id: 2, name: 'Havana 7', category: { name: 'rhum' } },
    ];
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        existingOptions={options}
        initial={createResolution('bottles', missingBottle)}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Use existing' }));

    expect(onChange).toHaveBeenLastCalledWith({ action: 'use_existing', existingId: 2 });
    expect(screen.getByRole('option', { name: 'Havana 7 · rhum · #2' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Gordon/ })).not.toBeInTheDocument();
  });

  it('never selects the first of several substitute bottles when changing to use existing', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        existingOptions={[1, 2].map((id) => ({ id, name: 'Havana 7', category: { name: 'Rhum' } }))}
        initial={createResolution('bottles', missingBottle)}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expect(screen.getByLabelText('Existing entry')).toHaveValue('');
    expect(onChange).toHaveBeenLastCalledWith({ action: 'use_existing', existingId: undefined });
  });

  // Compared like the backend compares category names (C-65): case and Unicode form ignored
  it.each([
    ['decomposed, the existing one composed', 'CRE\u0300ME', 'Cr\u00E8me'],
    ['composed, the existing one decomposed', 'CR\u00C8ME', 'Cre\u0300me'],
  ])(
    'lists the bottles of a category written %s',
    async (_case, fileCategory, existingCategory) => {
      const user = userEvent.setup();
      const bottle: ImportEntityResolution = {
        ref: { name: 'Cassis', categoryName: fileCategory },
        existingMatch: null,
        status: 'missing',
      };
      const options = [
        { id: 1, name: 'Gordon', category: { name: 'Gin' } },
        { id: 2, name: 'Lejay', category: { name: existingCategory } },
      ];
      render(
        <Harness
          entity={bottle}
          type="bottles"
          existingOptions={options}
          initial={createResolution('bottles', bottle)}
        />,
      );

      await user.click(screen.getByRole('button', { name: 'Use existing' }));

      expect(screen.getByRole('option', { name: /Lejay/ })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /Gordon/ })).not.toBeInTheDocument();
    },
  );

  it('maps a unit to another existing one', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const unit: ImportEntityResolution = {
      ref: { name: 'Centilitre', abbreviation: 'cl' },
      existingMatch: { id: 1, name: 'Centilitre' },
      status: 'matched',
    };
    const options = [
      { id: 1, name: 'Centilitre', abbreviation: 'cl' },
      { id: 2, name: 'Millilitre', abbreviation: 'ml' },
    ];
    render(
      <Harness
        entity={unit}
        type="units"
        existingOptions={options}
        initial={{ action: 'use_existing', existingId: 1 }}
        onChange={onChange}
      />,
    );

    // A matched entity starts collapsed
    await user.click(screen.getByRole('button', { name: /Centilitre \(cl\)/ }));
    await user.selectOptions(screen.getByLabelText('Existing entry'), 'Millilitre (ml)');

    expect(onChange).toHaveBeenLastCalledWith({ action: 'use_existing', existingId: 2 });
  });

  it('keeps the matched entity selectable while the lists are loading', async () => {
    const user = userEvent.setup();
    const ingredient: ImportEntityResolution = {
      ref: { name: 'Mint' },
      existingMatch: { id: 9, name: 'Mint' },
      status: 'matched',
    };
    render(
      <Harness
        entity={ingredient}
        type="ingredients"
        initial={{ action: 'use_existing', existingId: 9 }}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Mint/ }));

    expect(screen.getByRole('button', { name: 'Use existing' })).toBeEnabled();
    expect(screen.getByLabelText('Existing entry')).toHaveValue('9');
  });

  it('goes back to the backend match, not the first option, when "use existing" is chosen again', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const ingredient: ImportEntityResolution = {
      ref: { name: 'Mint' },
      existingMatch: { id: 9, name: 'Mint' },
      status: 'matched',
    };
    const options = [
      { id: 3, name: 'Basil' },
      { id: 9, name: 'Mint' },
    ];
    render(
      <Harness
        entity={ingredient}
        type="ingredients"
        existingOptions={options}
        initial={{ action: 'use_existing', existingId: 9 }}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Mint/ }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await user.click(screen.getByRole('button', { name: 'Use existing' }));

    expect(onChange).toHaveBeenLastCalledWith({ action: 'use_existing', existingId: 9 });
  });

  it('shows the category types in the interface language, and the desired stock', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const category: ImportEntityResolution = {
      ref: { name: 'Sirop', type: 'SYRUP', desiredStock: 1 },
      existingMatch: null,
      status: 'missing',
    };
    const categoryTypes = [
      { name: 'SPIRIT', color: 'amber', nameTranslations: { fr: 'Spiritueux', en: 'Spirits' } },
      { name: 'SYRUP', color: 'pink', nameTranslations: { fr: 'Sirop', en: 'Syrup' } },
    ];
    render(
      <Harness
        entity={category}
        type="categories"
        initial={createResolution('categories', category)}
        onChange={onChange}
        categoryTypes={categoryTypes}
      />,
    );

    expect(screen.getByRole('option', { name: 'Spirits' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Type/)).toHaveValue('SYRUP');

    const desiredStock = screen.getByLabelText(/Desired stock/);
    // Same label and help as the category form: the stock counts every bottle, sealed or not
    expect(desiredStock).toHaveAccessibleDescription(
      'Number of bottles to keep in stock. 0: never an alert for this category.',
    );
    await user.clear(desiredStock);
    expect(screen.getByText('Enter a whole number, 0 or more')).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: expect.objectContaining({ desiredStock: null }),
    });

    await user.selectOptions(screen.getByLabelText(/Type/), 'Spirits');
    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: expect.objectContaining({ type: 'SPIRIT' }),
    });
  });

  it('flags the type with an empty name until another type is chosen', async () => {
    const user = userEvent.setup();
    const category: ImportEntityResolution = {
      ref: { name: 'Sirop', type: 'SYRUP', desiredStock: 1 },
      existingMatch: null,
      status: 'missing',
    };
    const categoryTypes = [
      buildCategoryType({ name: 'SYRUP' }),
      buildCategoryType({ name: '' }),
      buildCategoryType({ name: ' SPIRIT ' }),
    ];
    render(
      <Harness
        entity={category}
        type="categories"
        initial={createResolution('categories', category)}
        categoryTypes={categoryTypes}
      />,
    );
    const typeSelect = screen.getByLabelText(/Type/);

    await user.selectOptions(typeSelect, '(no name)');
    expect(typeSelect).toHaveValue('');
    expect(typeSelect).toHaveAttribute('aria-invalid', 'true');
    expect(typeSelect).toHaveAccessibleDescription('Choose or enter a type with a name.');

    // A type whose name only has spaces around it can be picked
    await user.selectOptions(typeSelect, ' SPIRIT ');
    expect(typeSelect).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText('Choose or enter a type with a name.')).not.toBeInTheDocument();
  });

  it('flags a file type made only of invisible characters, which the backend would refuse to create', () => {
    const category: ImportEntityResolution = {
      ref: { name: 'Sirop', type: '\u200B', desiredStock: 1 },
      existingMatch: null,
      status: 'missing',
    };
    render(
      <Harness
        entity={category}
        type="categories"
        initial={createResolution('categories', category)}
        categoryTypes={[buildCategoryType({ name: 'SYRUP' })]}
      />,
    );

    expect(screen.getByText('Choose or enter a type with a name.')).toBeInTheDocument();
  });

  it('keeps the file type selectable before the types are loaded', () => {
    const category: ImportEntityResolution = {
      ref: { name: 'Bitter', type: 'BITTER' },
      existingMatch: null,
      status: 'missing',
    };
    render(
      <Harness
        entity={category}
        type="categories"
        initial={createResolution('categories', category)}
      />,
    );

    expect(screen.getByLabelText(/Type/)).toHaveValue('BITTER');
  });

  it('accepts a unit without a name: titled and named after its abbreviation', () => {
    const unit: ImportEntityResolution = {
      ref: { abbreviation: 'cl' },
      existingMatch: null,
      status: 'missing',
    };
    render(<Harness entity={unit} type="units" initial={createResolution('units', unit)} />);

    expect(screen.getByRole('button', { name: /^cl/ })).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveValue('cl');
    expect(screen.queryByText('Required')).not.toBeInTheDocument();
  });

  it('edits the abbreviation of a unit to create', async () => {
    const user = userEvent.setup();
    const unit: ImportEntityResolution = {
      ref: { name: 'Dash', abbreviation: 'dash' },
      existingMatch: null,
      status: 'missing',
    };
    render(<Harness entity={unit} type="units" initial={createResolution('units', unit)} />);

    await user.clear(screen.getByLabelText(/Abbreviation/));

    expect(screen.getByText('Required')).toBeInTheDocument();
  });

  it('skips a bottle and creates it again with its defaults', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        initial={createResolution('bottles', missingBottle)}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onChange).toHaveBeenLastCalledWith({ action: 'skip' });
    expect(screen.queryByLabelText(/Name \(brand\)/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: defaultCreateData('bottles', missingBottle.ref),
    });
  });

  it('is operated with the keyboard, the focus staying on the control used', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        entity={{
          ...missingBottle,
          ref: { ...missingBottle.ref, key: '0', line: 0 },
          status: 'ambiguous',
        }}
        type="bottles"
        existingOptions={[1, 2].map((id) => ({ id, name: 'Havana 3', category: { name: 'Rhum' } }))}
      />,
    );
    const header = screen.getByRole('button', {
      name: /^Havana 3 · Rhum · Row 1.*Choice required$/,
    });
    await user.tab();
    expect(header).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(header).toHaveFocus();
    await user.keyboard(' ');
    expect(header).toHaveAttribute('aria-expanded', 'true');

    await user.tab();
    expect(screen.getByRole('button', { name: 'Use existing' })).toHaveFocus();
    await user.tab();
    const create = screen.getByRole('button', { name: 'Create' });
    expect(create).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(create).toHaveFocus();
    expect(create).toHaveAttribute('aria-pressed', 'true');
    expect(header).toHaveAccessibleName(/^Havana 3 · Rhum · Row 1.*Choice made$/);

    await user.tab();
    await user.tab();
    const name = screen.getByLabelText(/Name \(brand\)/);
    expect(name).toHaveFocus();
    await user.keyboard('Havana 7');
    expect(name).toHaveFocus();
    expect(name).toHaveValue('Havana 7');
    await user.tab();
    const capacity = screen.getByLabelText(/Capacity \(ml\)/);
    await user.keyboard('{Backspace}');
    expect(capacity).toHaveFocus();
    expect(capacity).toBeInvalid();
    expect(capacity).toHaveAccessibleDescription('Enter a whole number of ml, greater than 0');
  });

  it('picks an icon for an ingredient to create', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const ingredient: ImportEntityResolution = {
      ref: { name: 'Mint' },
      existingMatch: null,
      status: 'missing',
    };
    render(
      <Harness
        entity={ingredient}
        type="ingredients"
        initial={createResolution('ingredients', ingredient)}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Emoji 🌿' }));

    expect(onChange).toHaveBeenLastCalledWith({
      action: 'create',
      data: expect.objectContaining({ icon: '🌿' }),
    });
  });
});

// Data older than C-07 can hold two categories or two units that differ only by case (C-19)
describe('ImportEntityRow - rows equal ignoring case', () => {
  const rhum = buildCategory({ id: 1, name: 'Rhum' });
  const upperRhum = buildCategory({ id: 2, name: 'RHUM' });
  const gin = buildCategory({ id: 3, name: 'Gin' });
  const categories = [rhum, upperRhum, gin];
  const ambiguousCategory: ImportEntityResolution = {
    ref: { name: 'rhum', type: 'SPIRIT', desiredStock: 1 },
    existingMatch: null,
    status: 'ambiguous',
    ambiguousMatches: [
      { id: 1, name: 'Rhum' },
      { id: 2, name: 'RHUM' },
    ],
  };

  function renderAmbiguous(onChange = vi.fn(), initial?: EntityResolutionAction) {
    render(
      <Harness
        entity={ambiguousCategory}
        type="categories"
        existingOptions={categories}
        categories={categories}
        initial={initial}
        onChange={onChange}
      />,
    );
    return onChange;
  }

  it('names the matches and picks none of them for the admin', () => {
    const onChange = renderAmbiguous();

    expect(screen.getByText('Several matches')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Several existing ones differ only by case: Rhum, RHUM. Use one of them, or create it under another name.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use existing' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByLabelText('Existing entry')).toHaveValue('');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses the match the admin picks', async () => {
    const user = userEvent.setup();
    const onChange = renderAmbiguous();

    await user.selectOptions(screen.getByLabelText('Existing entry'), 'RHUM');

    expect(onChange).toHaveBeenLastCalledWith({ action: 'use_existing', existingId: 2 });
    expect(screen.queryByRole('option', { name: '— Pick one of them —' })).not.toBeInTheDocument();
  });

  it('comes back to "use existing" without a match picked', async () => {
    const user = userEvent.setup();
    const onChange = renderAmbiguous(vi.fn(), {
      action: 'create',
      data: defaultCreateData('categories', ambiguousCategory.ref),
    });

    await user.click(screen.getByRole('button', { name: 'Use existing' }));

    expect(onChange).toHaveBeenLastCalledWith({ action: 'use_existing', existingId: undefined });
    expect(screen.getByLabelText('Existing entry')).toHaveValue('');
  });

  it('refuses to create it under a name the matches hold, until another name is typed', async () => {
    const user = userEvent.setup();
    renderAmbiguous();

    await user.click(screen.getByRole('button', { name: 'Create' }));
    const name = screen.getByLabelText(/Name/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(
      'Matches Rhum, RHUM, which differ only by case: use one of them, or change this value.',
    );

    await user.type(name, ' blanc');
    expect(name).not.toHaveAttribute('aria-invalid');
    expect(name).not.toHaveAccessibleDescription();
  });

  it('says that a category to create that exists ignoring case is used as it is', async () => {
    const user = userEvent.setup();
    const category: ImportEntityResolution = {
      ref: { name: 'Vodka', type: 'SPIRIT' },
      existingMatch: null,
      status: 'missing',
    };
    render(
      <Harness
        entity={category}
        type="categories"
        categories={categories}
        initial={createResolution('categories', category)}
      />,
    );
    const name = screen.getByLabelText(/Name/);
    expect(name).not.toHaveAccessibleDescription();

    await user.clear(name);
    await user.type(name, 'GIN');
    expect(name).toHaveAccessibleDescription(
      'Already exists as "Gin": it will be used as it is, and the other fields are ignored.',
    );
    expect(name).not.toHaveAttribute('aria-invalid');

    // The exact name of one of the twins is that one, not an ambiguity
    await user.clear(name);
    await user.type(name, 'RHUM');
    expect(name).toHaveAccessibleDescription(
      'Already exists as "RHUM": it will be used as it is, and the other fields are ignored.',
    );
  });

  it('compares a unit by its abbreviation only', async () => {
    const user = userEvent.setup();
    const units = [
      buildUnit({ id: 1, name: 'Centilitre', abbreviation: 'CL' }),
      buildUnit({ id: 2, name: 'Centilitre', abbreviation: 'Cl' }),
    ];
    const unit: ImportEntityResolution = {
      ref: { name: 'Centilitre', abbreviation: 'cl' },
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [
        { id: 1, name: 'CL' },
        { id: 2, name: 'Cl' },
      ],
    };
    render(<Harness entity={unit} type="units" existingOptions={units} units={units} />);
    expect(
      screen.getByText(
        'Several existing ones differ only by case: CL, Cl. Use one of them, or create it under another name.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create' }));
    const abbreviation = screen.getByLabelText(/Abbreviation/);
    expect(abbreviation).toHaveAccessibleDescription(
      'Matches Centilitre (CL), Centilitre (Cl), which differ only by case: use one of them, or change this value.',
    );
    expect(screen.getByLabelText(/Name/)).not.toHaveAccessibleDescription();

    await user.clear(abbreviation);
    await user.type(abbreviation, 'Cl');
    expect(abbreviation).toHaveAccessibleDescription(
      'Already exists as "Centilitre (Cl)": it will be used as it is, and the other fields are ignored.',
    );
  });
});

describe('ImportEntityRow - unbroken names', () => {
  const name = 'MangoRhumX'.repeat(8);
  const other = name.toUpperCase();
  const imported = name.toLowerCase();
  const matches = [
    { id: 1, name },
    { id: 2, name: other },
  ];

  it.each(['categories', 'units'] as const)(
    'wraps both candidates, the collision error and the exact match hint for %s',
    async (type) => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      const categories = matches.map((row) => buildCategory(row));
      const units = matches.map(({ id, name: abbreviation }) =>
        buildUnit({ id, name: 'Dose', abbreviation }),
      );
      const category = type === 'categories';
      const ref = category
        ? buildCategoryRef({ name: imported })
        : buildUnitRef({ name: 'Dose', abbreviation: imported });
      const label = (value: string) => (category ? value : `Dose (${value})`);
      render(
        <Harness
          type={type}
          entity={{ ref, status: 'ambiguous', existingMatch: null, ambiguousMatches: matches }}
          existingOptions={category ? categories : units}
          categories={categories}
          units={units}
          onChange={onChange}
        />,
      );

      const notice = screen.getByText(
        `Several existing ones differ only by case: ${name}, ${other}. Use one of them, or create it under another name.`,
      );
      expect.soft(notice).toHaveClass('wrap-anywhere');
      await user.click(screen.getByRole('button', { name: 'Create' }));
      const field = screen.getByRole('textbox', { name: category ? /^Name/ : /^Abbreviation/ });
      const error = `Matches ${label(name)}, ${label(other)}, which differ only by case: use one of them, or change this value.`;
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAccessibleDescription(error);
      expect.soft(screen.getByText(error).parentElement).toHaveClass('wrap-anywhere');
      expect(notice).toHaveClass('text-danger');

      await user.clear(field);
      await user.paste(name);
      const hint = `Already exists as "${label(name)}": it will be used as it is, and the other fields are ignored.`;
      expect(field).toHaveFocus();
      expect(field).not.toHaveAttribute('aria-invalid');
      expect(field).toHaveAccessibleDescription(hint);
      expect.soft(screen.getByText(hint).parentElement).toHaveClass('wrap-anywhere');
      expect.soft(notice).toHaveClass('text-fg-muted', 'wrap-anywhere');
      expect(onChange).toHaveBeenLastCalledWith({
        action: 'create',
        data: expect.objectContaining({ [category ? 'name' : 'abbreviation']: name }),
      });
    },
  );

  it('wraps the full reuse label and selects the earlier bottle by key', async () => {
    await i18n.changeLanguage('fr');
    const user = userEvent.setup();
    const onChange = vi.fn();
    const source = buildBottleRef({ name, key: '2', line: 2 });
    const ref = buildBottleRef({ name, key: '3', line: 3 });
    render(
      <Harness
        type="bottles"
        entity={{ ref, status: 'ambiguous', existingMatch: null, ambiguousMatches: [] }}
        reusable={[source]}
        onChange={onChange}
      />,
    );
    const label = `Réutiliser la création de ${name} · Rhum · Ligne 3`;
    const reuse = screen.getByRole('button', { name: label, pressed: false });
    expect.soft(screen.getByText(label)).toHaveClass('wrap-anywhere');
    await user.click(reuse);
    expect(reuse).toHaveAttribute('aria-pressed', 'true');
    expect(reuse).toHaveAccessibleName(label);
    expect(onChange).toHaveBeenLastCalledWith({ action: 'reuse_created', createdKey: '2' });
  });
});

describe('ImportEntityRow - names of the file that differ only by case', () => {
  it('says which spellings share the choice, and which values are left out', () => {
    const entity: ImportEntityResolution = {
      ref: {
        name: 'RUM',
        type: 'LIQUEUR',
        desiredStock: 1,
        merged: { spellings: ['Rum', 'RUM'], differingFields: ['type', 'nameTranslations'] },
      },
      existingMatch: null,
      status: 'missing',
    };
    render(
      <Harness
        entity={entity}
        type="categories"
        initial={createResolution('categories', entity)}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      'The file writes this name in several ways that differ only by case: Rum, RUM. All these rows will use the single choice made here.' +
        'The file gives them different values (type, translations). Only those of “RUM” are imported.',
    );
  });

  it('shows it at once for a match, without the values an existing one ignores', () => {
    render(
      <Harness
        entity={{
          ref: {
            abbreviation: 'Cl',
            merged: { spellings: ['CL', 'Cl'], differingFields: ['name'] },
          },
          existingMatch: { id: 1, name: 'cl' },
          status: 'matched',
        }}
        type="units"
        initial={{ action: 'use_existing', existingId: 1 }}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(/only by case: CL, Cl\./);
    expect(screen.queryByText(/different values/)).not.toBeInTheDocument();
  });

  it('names the abbreviation whose values a new unit gets', () => {
    const entity: ImportEntityResolution = {
      ref: {
        name: 'Centilitre',
        abbreviation: 'Cl',
        merged: { spellings: ['CL', 'Cl'], differingFields: ['name'] },
      },
      existingMatch: null,
      status: 'missing',
    };
    render(<Harness entity={entity} type="units" initial={createResolution('units', entity)} />);

    expect(screen.getByText(/different values \(name\)\. Only those of “Cl”/)).toBeInTheDocument();
  });

  // The backend then uses the row in stock as it is: no value of the file is imported
  describe('a name to create that may already be in stock', () => {
    interface StockRow {
      ref: ImportEntityRef;
      match: Category | Unit;
      props: Omit<HarnessProps, 'entity'>;
    }
    const rum = buildCategory({ id: 1, name: 'Rum' });
    const cl = buildUnit({ id: 1, name: 'Centilitre', abbreviation: 'cl' });
    const rows = {
      categories: {
        ref: {
          name: 'RUM',
          type: 'LIQUEUR',
          merged: { spellings: ['Rum', 'RUM'], differingFields: ['type'] },
        },
        match: rum,
        props: { type: 'categories', existingOptions: [rum], categories: [rum] },
      },
      units: {
        ref: {
          name: 'Centiliter',
          abbreviation: 'Cl',
          merged: { spellings: ['CL', 'Cl'], differingFields: ['name'] },
        },
        match: cl,
        props: { type: 'units', existingOptions: [cl], units: [cl] },
      },
    } satisfies Record<string, StockRow>;
    const matched = ({ ref, match }: StockRow) =>
      ({ ref, existingMatch: match, status: 'matched' }) satisfies ImportEntityResolution;
    const useMatch: EntityResolutionAction = { action: 'use_existing', existingId: 1 };

    it.each([
      {
        language: 'en',
        list: 'categories',
        create: 'Create',
        field: /^Name/,
        stock: 'Rum',
        used: 'Already exists as "Rum": it will be used as it is, and the other fields are ignored.',
        lost: 'The file gives them different values (type). Only those of “RUM” are imported.',
      },
      {
        language: 'en',
        list: 'units',
        create: 'Create',
        field: /^Abbreviation/,
        stock: 'CL',
        used: 'Already exists as "Centilitre (cl)": it will be used as it is, and the other fields are ignored.',
        lost: 'The file gives them different values (name). Only those of “Cl” are imported.',
      },
      {
        language: 'fr',
        list: 'categories',
        create: 'Créer',
        field: /^Nom/,
        stock: 'Rum',
        used: 'Existe déjà sous « Rum » : elle sera utilisée telle quelle, et les autres champs ignorés.',
        lost: 'Le fichier leur donne des valeurs différentes (type). Seules celles de « RUM » sont importées.',
      },
      {
        language: 'fr',
        list: 'units',
        create: 'Créer',
        field: /^Abréviation/,
        stock: 'CL',
        used: 'Existe déjà sous « Centilitre (cl) » : elle sera utilisée telle quelle, et les autres champs ignorés.',
        lost: 'Le fichier leur donne des valeurs différentes (nom). Seules celles de « Cl » sont importées.',
      },
    ] as const)(
      'announces the values of the file only if created: $list, $language',
      async (test) => {
        await i18n.changeLanguage(test.language);
        const user = userEvent.setup();
        const row = rows[test.list];
        render(<Harness entity={matched(row)} initial={useMatch} {...row.props} />);
        const notice = screen.getByRole('status');
        expect(notice).not.toHaveTextContent(test.lost);

        // The name of the file is the one in stock, ignoring case
        await user.click(screen.getByRole('button', { name: test.create }));
        const field = screen.getByLabelText(test.field);
        expect(field).toHaveAccessibleDescription(test.used);
        expect(notice).not.toHaveTextContent(test.lost);

        await user.clear(field);
        await user.type(field, 'Agricole');
        expect(field).not.toHaveAccessibleDescription(test.used);
        expect(notice).toHaveTextContent(test.lost);

        await user.clear(field);
        await user.type(field, test.stock);
        expect(field).toHaveAccessibleDescription(test.used);
        expect(notice).not.toHaveTextContent(test.lost);
      },
    );

    it('keeps announcing them for a name several rows hold, which cannot be imported', () => {
      const { ref, props } = rows.categories;
      const upper = buildCategory({ id: 2, name: 'rUM' });
      render(
        <Harness
          entity={{
            ref,
            existingMatch: null,
            status: 'ambiguous',
            ambiguousMatches: [rum, upper],
          }}
          {...props}
          categories={[rum, upper]}
          initial={{ action: 'create', data: defaultCreateData('categories', ref) }}
        />,
      );

      expect(screen.getByLabelText(/^Name/)).toHaveAccessibleDescription(/^Matches Rum, rUM/);
      expect(screen.getByText(/Only those of “RUM” are imported/)).toBeInTheDocument();
    });

    it('cannot tell before the lists are loaded, nor can the field', async () => {
      const user = userEvent.setup();
      render(<Harness entity={matched(rows.categories)} type="categories" initial={useMatch} />);

      await user.click(screen.getByRole('button', { name: 'Create' }));
      expect(screen.getByLabelText(/^Name/)).not.toHaveAccessibleDescription();
      expect(screen.getByText(/Only those of “RUM” are imported/)).toBeInTheDocument();
    });
  });

  describe('a stock unit that converts otherwise than the file', () => {
    const cl = buildUnit({
      id: 1,
      name: 'Centilitre',
      abbreviation: 'cl',
      conversionFactorToMl: 100,
    });
    const dash = buildUnit({
      id: 2,
      name: 'Dash',
      abbreviation: 'dash',
      conversionFactorToMl: null,
    });
    const oz = buildUnit({ id: 3, name: 'Ounce', abbreviation: 'oz', conversionFactorToMl: 10 });
    const units = [cl, dash, oz];
    const unitOf = (
      conversionFactorToMl: number | null | undefined,
      match: Unit | null = cl,
    ): ImportEntityResolution => ({
      ref: {
        name: 'Centilitre',
        abbreviation: 'Cl',
        conversionFactorToMl,
        merged: { spellings: ['CL', 'Cl'], differingFields: [] },
      },
      existingMatch: match,
      status: match ? 'matched' : 'missing',
    });
    const gap = (inFile: string, unit: string, inStock: string) =>
      `Conversion in the file: ${inFile}. Conversion of “${unit}” in stock: ${inStock}.`;

    it.each([
      { file: 10, stock: cl, message: gap('10 ml', 'cl', '100 ml') },
      { file: 10, stock: dash, message: gap('10 ml', 'dash', 'none') },
      { file: null, stock: cl, message: gap('none', 'cl', '100 ml') },
      { file: undefined, stock: cl, message: gap('none', 'cl', '100 ml') },
      { file: 10, stock: oz, message: null },
      { file: null, stock: dash, message: null },
      { file: undefined, stock: dash, message: null },
    ])('for a match, file $file and stock $stock.conversionFactorToMl', (test) => {
      render(
        <Harness
          entity={unitOf(test.file, test.stock)}
          type="units"
          existingOptions={units}
          units={units}
          initial={{ action: 'use_existing', existingId: test.stock.id }}
        />,
      );

      const notice = screen.getByRole('status');
      if (test.message) expect(notice).toHaveTextContent(test.message);
      else expect(notice).not.toHaveTextContent(/Conversion/);
    });

    it('shows it from the preview alone while the lists are loading', () => {
      render(
        <Harness
          entity={unitOf(10)}
          type="units"
          initial={{ action: 'use_existing', existingId: cl.id }}
        />,
      );

      expect(screen.getByRole('status')).toHaveTextContent(gap('10 ml', 'cl', '100 ml'));
    });

    // A phone may only show the first lines of the notice: the doses matter most
    it.each([
      ['en', /^Conversion in the file: .*doses may change\.The file writes this name/],
      ['fr', /^Conversion dans le fichier : .*donc changer\.Le fichier écrit ce nom/],
    ])('says it before the spellings: %s', async (language, order) => {
      await i18n.changeLanguage(language);
      render(
        <Harness
          entity={unitOf(10)}
          type="units"
          initial={{ action: 'use_existing', existingId: cl.id }}
        />,
      );

      expect(screen.getByRole('status')).toHaveTextContent(order);
    });

    it('follows another unit picked, then the abbreviation typed for a new one', async () => {
      const user = userEvent.setup();
      render(
        <Harness
          entity={unitOf(10)}
          type="units"
          existingOptions={units}
          units={units}
          initial={{ action: 'use_existing', existingId: cl.id }}
        />,
      );
      const notice = screen.getByRole('status');

      await user.selectOptions(screen.getByLabelText('Existing entry'), 'Ounce (oz)');
      expect(notice).not.toHaveTextContent(/Conversion/);
      await user.selectOptions(screen.getByLabelText('Existing entry'), 'Dash (dash)');
      expect(notice).toHaveTextContent(gap('10 ml', 'dash', 'none'));

      // A new unit named like an existing one uses that one
      await user.click(screen.getByRole('button', { name: 'Create' }));
      expect(notice).toHaveTextContent(gap('10 ml', 'cl', '100 ml'));
      const abbreviation = screen.getByLabelText(/Abbreviation/);
      await user.clear(abbreviation);
      await user.type(abbreviation, 'cl2');
      expect(notice).not.toHaveTextContent(/Conversion/);
    });

    it('says nothing for a unit the file writes in one way', () => {
      const { ref, ...entity } = unitOf(10);
      render(
        <Harness
          entity={{ ...entity, ref: { ...ref, merged: undefined } }}
          type="units"
          existingOptions={units}
          units={units}
          initial={{ action: 'create', data: ref }}
        />,
      );

      expect(screen.queryByText(/Conversion in the file/)).not.toBeInTheDocument();
    });
  });
});

describe('ImportEntityRow - status presentation (E-104)', () => {
  const toneClasses = {
    success: { dot: 'bg-success', badge: ['bg-success/10', 'text-success'] },
    warning: { dot: 'bg-warning', badge: ['bg-warning/10', 'text-warning'] },
    danger: { dot: 'bg-danger', badge: ['bg-danger/10', 'text-danger'] },
    info: { dot: 'bg-info', badge: ['bg-info/10', 'text-info'] },
  } as const;

  function expectRowStatus(
    header: HTMLElement,
    tone: keyof typeof toneClasses,
    label: string,
  ): void {
    const dot = header.querySelector('span[aria-hidden="true"]');
    const badge = within(header).getByText(label);
    expect(dot).toHaveClass(toneClasses[tone].dot);
    expect(badge).toHaveClass(...toneClasses[tone].badge);
  }

  const rhumBottles: ExistingOption[] = [
    { id: 101, name: 'Havana 3', category: { name: 'Rhum' } },
    { id: 102, name: 'Havana 3', category: { name: 'Rhum' } },
    { id: 103, name: 'Clairin', category: { name: 'Rhum' } },
  ];

  it('aligns dot and badge on an ordinary ambiguous bottle across replace, create, invalid create, skip, reuse, and cancel', async () => {
    const user = userEvent.setup();
    const ambiguousBottle: ImportEntityResolution = {
      ref: { key: '1', line: 1, name: 'Havana 3', categoryName: 'Rhum' },
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [
        { id: 101, name: 'Havana 3' },
        { id: 102, name: 'Havana 3' },
      ],
    };
    const reusable: ImportEntityRef[] = [
      { key: '0', line: 0, name: 'Havana 3', categoryName: 'Rhum' },
    ];
    render(
      <Harness
        entity={ambiguousBottle}
        type="bottles"
        existingOptions={rhumBottles}
        reusable={reusable}
      />,
    );

    const header = screen.getByRole('button', { name: /^Havana 3 · Rhum · Row 2/ });
    expectRowStatus(header, 'danger', 'Choice required');

    // Replacement
    await user.selectOptions(screen.getByLabelText('Existing entry'), '101');
    expectRowStatus(header, 'info', 'Choice made');
    expect(ambiguousBottle.status).toBe('ambiguous');

    // Valid creation, then invalid creation (empty name, then empty capacity)
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectRowStatus(header, 'info', 'Choice made');

    const name = screen.getByLabelText(/Name \(brand\)/);
    await user.clear(name);
    expectRowStatus(header, 'danger', 'Choice required');
    await user.type(name, 'Havana 3');
    expectRowStatus(header, 'info', 'Choice made');

    const capacity = screen.getByLabelText(/Capacity \(ml\)/);
    await user.clear(capacity);
    expectRowStatus(header, 'danger', 'Choice required');
    await user.type(capacity, '700');
    expectRowStatus(header, 'info', 'Choice made');

    // Reuse created bottle
    await user.click(screen.getByRole('button', { name: /Reuse new bottle from Havana 3/ }));
    expectRowStatus(header, 'info', 'Choice made');

    // Skip
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expectRowStatus(header, 'info', 'Choice made');

    // Cancel back to Use existing without picking a bottle
    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expectRowStatus(header, 'danger', 'Choice required');
  });

  it('aligns dot and badge on a C-86 conflicting preference across replace, remove, and cancel', async () => {
    const user = userEvent.setup();
    const conflictingPreference: ImportEntityResolution = {
      ref: {
        key: '0/0',
        line: 0,
        preferredIndex: 0,
        name: 'Lagavulin',
        categoryName: 'Rhum',
        conflictingCategoryName: 'Whisky',
      },
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [],
    };
    render(<Harness entity={conflictingPreference} type="bottles" existingOptions={rhumBottles} />);

    const header = screen.getByRole('button', {
      name: /^Lagavulin · Whisky · Row 1, preference 1/,
    });
    expectRowStatus(header, 'danger', 'Choice required');

    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expectRowStatus(header, 'danger', 'Choice required');

    await user.selectOptions(screen.getByLabelText('Existing entry'), '103');
    expectRowStatus(header, 'info', 'Choice made');

    await user.click(screen.getByRole('button', { name: 'Remove the preference' }));
    expectRowStatus(header, 'info', 'Choice made');

    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expectRowStatus(header, 'danger', 'Choice required');
  });

  it('keeps default creation warning on missing bottles while flagging required choices and manual overrides', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        entity={missingBottle}
        type="bottles"
        existingOptions={rhumBottles}
        initial={createResolution('bottles', missingBottle)}
      />,
    );

    const header = screen.getByRole('button', { name: /^Havana 3/ });
    expectRowStatus(header, 'warning', 'To create');

    // Incomplete default creation keeps "To create" warning alongside the field error
    const name = screen.getByLabelText(/Name \(brand\)/);
    await user.clear(name);
    expectRowStatus(header, 'warning', 'To create');
    await user.type(name, 'Havana 3');
    expectRowStatus(header, 'warning', 'To create');

    // Switching to Use existing with several bottles requires a choice (danger)
    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expectRowStatus(header, 'danger', 'Choice required');

    // Picking a substitute settles it in info
    await user.selectOptions(screen.getByLabelText('Existing entry'), '101');
    expectRowStatus(header, 'info', 'Choice made');

    // Skipping does not leave "To create"
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expectRowStatus(header, 'info', 'Choice made');

    // Returning to Create restores default creation warning
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectRowStatus(header, 'warning', 'To create');
  });

  it('distinguishes an automatic match from manual overrides on matched bottles and units', async () => {
    const user = userEvent.setup();
    const matchedBottle: ImportEntityResolution = {
      ref: { key: '0', line: 0, name: 'Clairin', categoryName: 'Rhum' },
      existingMatch: { id: 103, name: 'Clairin' },
      status: 'matched',
    };
    const { unmount } = render(
      <Harness
        entity={matchedBottle}
        type="bottles"
        existingOptions={rhumBottles}
        initial={{ action: 'use_existing', existingId: 103 }}
      />,
    );

    const bottleHeader = screen.getByRole('button', { name: /^Clairin · Rhum · Row 1/ });
    expectRowStatus(bottleHeader, 'success', 'Match found');

    await user.click(bottleHeader);
    await user.selectOptions(screen.getByLabelText('Existing entry'), '101');
    expectRowStatus(bottleHeader, 'info', 'Choice made');

    await user.selectOptions(screen.getByLabelText('Existing entry'), '103');
    expectRowStatus(bottleHeader, 'success', 'Match found');

    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectRowStatus(bottleHeader, 'info', 'Choice made');
    await user.clear(screen.getByLabelText(/Name \(brand\)/));
    expectRowStatus(bottleHeader, 'danger', 'Choice required');

    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expectRowStatus(bottleHeader, 'info', 'Choice made');
    unmount();

    const cl = buildUnit({ id: 1, name: 'Centilitre', abbreviation: 'cl' });
    const ml = buildUnit({ id: 2, name: 'Millilitre', abbreviation: 'ml' });
    const matchedUnit: ImportEntityResolution = {
      ref: { name: 'Centilitre', abbreviation: 'cl' },
      existingMatch: cl,
      status: 'matched',
    };
    render(
      <Harness
        entity={matchedUnit}
        type="units"
        existingOptions={[cl, ml]}
        units={[cl, ml]}
        initial={{ action: 'use_existing', existingId: 1 }}
      />,
    );

    const unitHeader = screen.getByRole('button', { name: /^Centilitre \(cl\)/ });
    expectRowStatus(unitHeader, 'success', 'Match found');
    await user.click(unitHeader);
    await user.selectOptions(screen.getByLabelText('Existing entry'), '2');
    expectRowStatus(unitHeader, 'info', 'Choice made');

    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectRowStatus(unitHeader, 'info', 'Choice made');
    await user.clear(screen.getByLabelText(/Abbreviation/));
    expectRowStatus(unitHeader, 'warning', 'To create');
  });

  it.each(['matched', 'missing'] as const)(
    'leaves no action pressed after losing reuse on a %s bottle',
    async (status) => {
      const user = userEvent.setup();
      const matched = status === 'matched';
      const entity: ImportEntityResolution = {
        ...missingBottle,
        status,
        existingMatch: matched ? rhumBottles[0]! : null,
      };
      render(
        <Harness
          entity={entity}
          type="bottles"
          initial={{ action: 'reuse_created', explicit: true }}
          existingOptions={rhumBottles}
        />,
      );
      const header = screen.getByRole('button', { name: /^Havana 3/ });
      if (matched) await user.click(header);
      expectRowStatus(header, 'danger', 'Choice required');
      expect(screen.queryByRole('button', { pressed: true })).toBeNull();
      expect(screen.queryByLabelText('Existing entry')).toBeNull();
      expect(screen.queryByLabelText(/Capacity/)).toBeNull();

      const action = screen.getByRole('button', { name: matched ? 'Use existing' : 'Create' });
      await user.click(action);
      expect(action).toHaveAttribute('aria-pressed', 'true');
      if (matched) {
        expect(screen.getByLabelText('Existing entry')).toHaveValue('101');
        expectRowStatus(header, 'success', 'Match found');
      } else {
        expect(screen.getByLabelText(/Capacity/)).toHaveValue(700);
        expectRowStatus(header, 'warning', 'To create');
      }
    },
  );

  it('flags a matched or missing bottle with no effective resolution as choice required', () => {
    const matchedBottle: ImportEntityResolution = {
      ref: { key: '1', line: 1, name: 'Maison', categoryName: 'Sirop' },
      existingMatch: { id: 201, name: 'Maison' },
      status: 'matched',
    };
    const { unmount } = render(
      <Harness entity={matchedBottle} type="bottles" existingOptions={rhumBottles} />,
    );
    expectRowStatus(
      screen.getByRole('button', { name: /^Maison · Sirop · Row 2/ }),
      'danger',
      'Choice required',
    );
    unmount();

    const missingWithoutResolution: ImportEntityResolution = {
      ref: { key: '1', line: 1, name: 'Maison', categoryName: 'Sirop' },
      existingMatch: null,
      status: 'missing',
    };
    render(
      <Harness entity={missingWithoutResolution} type="bottles" existingOptions={rhumBottles} />,
    );
    expectRowStatus(
      screen.getByRole('button', { name: /^Maison · Sirop · Row 2/ }),
      'danger',
      'Choice required',
    );
  });

  it('updates dot, badge, and open-panel notice on ambiguous categories and units when resolved and cancelled', async () => {
    const user = userEvent.setup();
    const rhum = buildCategory({ id: 1, name: 'Rhum' });
    const upperRhum = buildCategory({ id: 2, name: 'RHUM' });
    const ambiguousCategory: ImportEntityResolution = {
      ref: { name: 'rhum', type: 'SPIRIT', desiredStock: 1 },
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [rhum, upperRhum],
    };
    const { unmount } = render(
      <Harness
        entity={ambiguousCategory}
        type="categories"
        existingOptions={[rhum, upperRhum]}
        categories={[rhum, upperRhum]}
        categoryTypes={[buildCategoryType({ name: 'SPIRIT' })]}
      />,
    );

    const header = screen.getByRole('button', { name: /^rhum/ });
    const notice = screen.getByText(/Several existing ones differ only by case: Rhum, RHUM/);
    expectRowStatus(header, 'danger', 'Several matches');
    expect(notice).toHaveClass('text-danger');

    // Picking one settles header and removes red warning from the open notice
    await user.selectOptions(screen.getByLabelText('Existing entry'), '2');
    expectRowStatus(header, 'info', 'Choice made');
    expect(notice).toHaveClass('text-fg-muted');
    expect(notice).not.toHaveClass('text-danger');

    // Switching to Create with ambiguous name restores danger until renamed
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectRowStatus(header, 'danger', 'Several matches');
    expect(notice).toHaveClass('text-danger');

    await user.type(screen.getByLabelText(/^Name/), ' blanc');
    expectRowStatus(header, 'info', 'Choice made');
    expect(notice).toHaveClass('text-fg-muted');

    // Cancelling back to Use existing without picking restores danger
    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expectRowStatus(header, 'danger', 'Several matches');
    expect(notice).toHaveClass('text-danger');
    unmount();

    const ozUpper = buildUnit({ id: 11, name: 'Once', abbreviation: 'OZ' });
    const ozMixed = buildUnit({ id: 12, name: 'Once US', abbreviation: 'Oz' });
    const ambiguousUnit: ImportEntityResolution = {
      ref: { name: 'Once', abbreviation: 'oz' },
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [
        { id: 11, name: 'OZ' },
        { id: 12, name: 'Oz' },
      ],
    };
    render(
      <Harness
        entity={ambiguousUnit}
        type="units"
        existingOptions={[ozUpper, ozMixed]}
        units={[ozUpper, ozMixed]}
      />,
    );

    const unitHeader = screen.getByRole('button', { name: /^Once \(oz\)/ });
    const unitNotice = screen.getByText(/Several existing ones differ only by case: OZ, Oz/);
    expectRowStatus(unitHeader, 'danger', 'Several matches');
    expect(unitNotice).toHaveClass('text-danger');

    await user.selectOptions(screen.getByLabelText('Existing entry'), '11');
    expectRowStatus(unitHeader, 'info', 'Choice made');
    expect(unitNotice).toHaveClass('text-fg-muted');

    await user.click(screen.getByRole('button', { name: 'Create' }));
    expectRowStatus(unitHeader, 'danger', 'Several matches');
    expect(unitNotice).toHaveClass('text-danger');

    await user.type(screen.getByLabelText(/^Abbreviation/), '2');
    expectRowStatus(unitHeader, 'info', 'Choice made');
    expect(unitNotice).toHaveClass('text-fg-muted');

    await user.click(screen.getByRole('button', { name: 'Use existing' }));
    expectRowStatus(unitHeader, 'danger', 'Several matches');
    expect(unitNotice).toHaveClass('text-danger');
  });

  it.each([
    {
      proposal: 'another bottle',
      stock: [{ id: 2, name: 'Havana 3', category: { name: 'Rhum' } }],
      button: 'Use existing',
      chosen: { action: 'use_existing', existingId: 2 },
    },
    {
      proposal: 'a creation',
      stock: [],
      button: 'Create',
      chosen: createResolution('bottles', missingBottle),
    },
  ])('waits for a click on $proposal while the choice is required', async (test) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const [match] = test.stock;
    render(
      <Harness
        entity={
          match ? { ...missingBottle, status: 'matched', existingMatch: match } : missingBottle
        }
        type="bottles"
        existingOptions={test.stock}
        initial={{ action: 'use_existing' }}
        onChange={onChange}
      />,
    );
    const header = screen.getByRole('button', { name: /^Havana 3/ });
    expectRowStatus(header, 'danger', 'Choice required');
    if (header.getAttribute('aria-expanded') === 'false') await user.click(header);
    const button = screen.getByRole('button', { name: test.button });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByLabelText('Existing entry')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    await user.click(button);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(test.chosen);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(header).not.toHaveAccessibleName(/Choice required/);
  });

  it('shows French labels without relying on colour alone', async () => {
    await i18n.changeLanguage('fr');
    const user = userEvent.setup();
    const conflict: ImportEntityResolution = {
      ref: {
        key: '0/0',
        line: 0,
        preferredIndex: 0,
        name: 'Lagavulin',
        categoryName: 'Rhum',
        conflictingCategoryName: 'Whisky',
      },
      existingMatch: null,
      status: 'ambiguous',
      ambiguousMatches: [],
    };
    render(<Harness entity={conflict} type="bottles" existingOptions={rhumBottles} />);

    const header = screen.getByRole('button', { name: /^Lagavulin/ });
    expectRowStatus(header, 'danger', 'Choix requis');

    await user.click(screen.getByRole('button', { name: 'Retirer la préférence' }));
    expectRowStatus(header, 'info', 'Choix effectué');

    await user.click(screen.getByRole('button', { name: 'Utiliser existant' }));
    expectRowStatus(header, 'danger', 'Choix requis');
  });
});
