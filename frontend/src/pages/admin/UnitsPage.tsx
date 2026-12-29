import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalizedName } from '../../hooks/useLocalizedName';
import { useSort } from '../../hooks/useSort';
import { usePagination } from '../../hooks/usePagination';
import { units as unitsApi } from '../../services/api';
import {
  UNIT_MENU_DISPLAYS,
  type Unit,
  type UnitListItem,
  type UnitMenuDisplay,
} from '../../types';
import { qk } from '../../queries/keys';
import { useCatalogUpdate } from '../../queries/invalidate';
import { QueryError } from '../../components/admin/LoadError';
import { useUnits } from '../../queries/units';
import { useCrudMutations } from '../../queries/crud';
import { foldSearchText } from '../../utils/cocktailSearch';
import {
  buildNameTranslations,
  toTranslationForm,
  type TranslationForm,
} from '../../utils/translations';
import Button from '../../components/ui/Button';
import Field from '../../components/ui/Field';
import IconButton from '../../components/ui/IconButton';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import Select from '../../components/ui/Select';
import SearchInput from '../../components/ui/SearchInput';
import DataTable, { type Column } from '../../components/admin/DataTable';
import TranslationFields from '../../components/admin/TranslationFields';
import { cx, textLinkClasses } from '../../components/ui/classNames';
import FormError from '../../components/admin/FormError';
import { useConfirmDelete } from '../../components/admin/useConfirmDelete';
import { useEntityForm } from '../../components/admin/useEntityForm';
import PageContainer from '../../components/admin/PageContainer';
import PageTitle from '../../components/admin/PageTitle';
import UnitUsageDialog, {
  type UnitUsageReason,
} from '../../components/admin/units/UnitUsageDialog';

interface UnitForm {
  name: string;
  abbreviation: string;
  /** Kept as typed: empty means the unit cannot be converted to ml. */
  conversionFactorToMl: string;
  translations: TranslationForm;
  /** Empty: the name serves for any quantity. */
  pluralName: string;
  pluralTranslations: TranslationForm;
  abbreviationTranslations: TranslationForm;
  /**
   * Empty (a new unit, until the admin picks one): left to the API, which keeps the abbreviation
   * of a unit converted to ml and writes the name of the others (defaultMenuDisplay).
   */
  menuDisplay: UnitMenuDisplay | '';
}

interface UnitInput {
  name: string;
  abbreviation: string;
  conversionFactorToMl: number | null;
  nameTranslations: Record<string, string> | null;
  pluralName: string | null;
  pluralNameTranslations: Record<string, string> | null;
  abbreviationTranslations: Record<string, string> | null;
  menuDisplay?: UnitMenuDisplay;
}

function toUnitForm(unit?: Unit): UnitForm {
  return {
    name: unit?.name ?? '',
    abbreviation: unit?.abbreviation ?? '',
    conversionFactorToMl:
      unit?.conversionFactorToMl != null ? String(unit.conversionFactorToMl) : '',
    translations: toTranslationForm(unit?.nameTranslations),
    pluralName: unit?.pluralName ?? '',
    pluralTranslations: toTranslationForm(unit?.pluralNameTranslations),
    abbreviationTranslations: toTranslationForm(unit?.abbreviationTranslations),
    menuDisplay: unit?.menuDisplay ?? '',
  };
}

function toUnitInput(form: UnitForm): UnitInput {
  return {
    name: form.name,
    abbreviation: form.abbreviation,
    conversionFactorToMl:
      form.conversionFactorToMl === '' ? null : parseFloat(form.conversionFactorToMl),
    nameTranslations: buildNameTranslations(form.translations),
    pluralName: form.pluralName.trim() || null,
    pluralNameTranslations: buildNameTranslations(form.pluralTranslations),
    abbreviationTranslations: buildNameTranslations(form.abbreviationTranslations),
    menuDisplay: form.menuDisplay || undefined,
  };
}

// A read started on navigation can finish while the dialog is open. Follow
// the selected unit and dismiss the dialog if its last usage disappears.
function useUnitUsage(units: UnitListItem[] | undefined) {
  const [usage, setUsage] = useState<{ id: number; reason: UnitUsageReason } | null>(null);
  const unit = usage && units?.find((item) => item.id === usage.id && item.cocktails.length > 0);
  if (usage && !unit) setUsage(null);
  return { unit: unit ?? null, reason: usage?.reason ?? 'usage', setUsage };
}

export default function UnitsPage() {
  const { t } = useTranslation();
  const localize = useLocalizedName();
  const confirmDelete = useConfirmDelete();
  const unitsQuery = useUnits();
  const unitForm = useEntityForm(toUnitForm);
  const { create, update, remove } = useCrudMutations<UnitInput>({
    formErrorFeedback: 'dialog',
    editingId: unitForm.editing?.id,
    key: qk.units,
    api: {
      ...unitsApi,
      update: useCatalogUpdate(
        unitsApi.update,
        qk.units,
        (data) => data.conversionFactorToMl !== undefined,
      ),
    },
    invalidates: [qk.availability],
    // No forced deletion for a unit: a recipe line needs one.
    messages: {
      created: 'units.created',
      updated: 'units.updated',
      deleted: 'units.deleted',
      inUse: 'units.inUseHint',
    },
  });
  const { form, setField, editing } = unitForm;
  const [search, setSearch] = useState('');
  const { unit: usedUnit, reason, setUsage } = useUnitUsage(unitsQuery.data);

  const filteredUnits = useMemo(() => {
    const units = unitsQuery.data ?? [];
    const query = foldSearchText(search.trim());
    if (!query) return units;
    return units.filter(
      (unit) =>
        foldSearchText(localize(unit)).includes(query) ||
        foldSearchText(unit.abbreviation).includes(query),
    );
  }, [unitsQuery.data, search, localize]);

  const sort = useSort<UnitListItem>(filteredUnits, undefined, 'asc', { name: localize });
  const pagination = usePagination(sort.sortedItems);
  const save = editing ? update : create;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const data = toUnitInput(form);
    const options = { onSuccess: unitForm.close };
    if (!editing) {
      create.mutate(data, options);
      return;
    }
    // A previous save may already have changed the factor on the server
    // while the list still shows the old value. Leave it out unless edited.
    const { conversionFactorToMl, ...rest } = data;
    const changes = conversionFactorToMl === editing.conversionFactorToMl ? rest : data;
    update.mutate({ id: editing.id, data: changes }, options);
  };

  // A unit in use cannot be deleted: list its recipes instead of a request bound to fail.
  const handleDelete = async (unit: UnitListItem) => {
    if (unit.cocktails.length > 0) {
      setUsage({ id: unit.id, reason: 'deletion' });
      return;
    }
    if (await confirmDelete({ kind: 'unit', name: localize(unit) })) remove.mutate(unit.id);
  };

  const columns: Column<UnitListItem>[] = [
    {
      key: 'name',
      header: t('units.name'),
      sortable: true,
      className: 'font-medium',
      render: (unit) => localize(unit),
    },
    {
      key: 'abbreviation',
      header: t('units.abbreviation'),
      sortable: true,
      className: 'text-fg-muted',
      render: (unit) => unit.abbreviation,
    },
    {
      key: 'conversionFactorToMl',
      header: t('units.conversionFactor'),
      sortable: true,
      className: 'text-fg-muted',
      render: (unit) =>
        unit.conversionFactorToMl !== null ? (
          <span>
            1 {unit.abbreviation} = {t('units.ml', { value: unit.conversionFactorToMl })}
          </span>
        ) : (
          <span className="italic">{t('units.notConvertible')}</span>
        ),
    },
    {
      key: 'cocktails',
      header: t('units.usage'),
      className: 'text-fg-muted',
      render: (unit) =>
        unit.cocktails.length > 0 ? (
          <button
            type="button"
            onClick={() => setUsage({ id: unit.id, reason: 'usage' })}
            aria-label={t('units.showUsage', {
              count: unit.cocktails.length,
              name: localize(unit),
            })}
            className={cx('min-h-11 rounded-control', textLinkClasses)}
          >
            {t('units.usedIn', { count: unit.cocktails.length })}
          </button>
        ) : (
          t('units.unused')
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (unit) => (
        <div className="flex items-center justify-end gap-1">
          <IconButton icon="edit" label={t('common.edit')} onClick={() => unitForm.open(unit)} />
          <IconButton
            icon="delete"
            label={t('common.delete')}
            variant="danger"
            onClick={() => handleDelete(unit)}
          />
        </div>
      ),
    },
  ];

  return (
    <PageContainer width="list">
      <div className="flex items-center justify-between mb-6">
        <PageTitle>{t('units.title')}</PageTitle>
        <Button onClick={() => unitForm.open()}>{t('units.add')}</Button>
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        label={t('units.search')}
        className="max-w-sm mb-4"
      />
      {unitsQuery.isRefetchError && <QueryError query={unitsQuery} />}
      <div role={unitsQuery.isLoadingError ? 'alert' : undefined}>
        <DataTable
          columns={columns}
          rows={pagination.paginatedItems}
          getRowKey={(unit) => unit.id}
          sort={sort}
          pagination={pagination}
          isLoading={unitsQuery.isPending}
          isError={unitsQuery.isLoadingError}
          onRetry={() => unitsQuery.refetch()}
          emptyLabel={t('common.noResults')}
          isFiltered={search.trim() !== ''}
        />
      </div>
      <UnitUsageDialog
        unit={usedUnit}
        unitName={usedUnit ? localize(usedUnit) : ''}
        reason={reason}
        onClose={() => setUsage(null)}
      />
      <Modal
        open={unitForm.isOpen}
        onClose={unitForm.requestClose}
        title={editing ? t('units.edit') : t('units.add')}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={save.isPending} className="space-y-4">
            <Field label={t('units.name')} required>
              <Input value={form.name} onChange={(event) => setField('name', event.target.value)} />
            </Field>
            <TranslationFields
              value={form.translations}
              onChange={(translations) => setField('translations', translations)}
              placeholder={form.name}
            />
            <Field label={t('units.pluralName')} hint={t('units.pluralNameHint')}>
              <Input
                value={form.pluralName}
                onChange={(event) => setField('pluralName', event.target.value)}
              />
            </Field>
            <TranslationFields
              label={t('units.pluralTranslations')}
              value={form.pluralTranslations}
              onChange={(translations) => setField('pluralTranslations', translations)}
              placeholder={form.pluralName}
            />
            <Field label={t('units.abbreviation')} required>
              <Input
                value={form.abbreviation}
                onChange={(event) => setField('abbreviation', event.target.value)}
              />
            </Field>
            <TranslationFields
              label={t('units.abbreviationTranslations')}
              value={form.abbreviationTranslations}
              onChange={(translations) => setField('abbreviationTranslations', translations)}
              placeholder={form.abbreviation}
            />
            <Field label={t('units.menuDisplay')} hint={t('units.menuDisplayHint')}>
              <Select
                value={form.menuDisplay}
                onChange={(event) =>
                  setField('menuDisplay', event.target.value as UnitForm['menuDisplay'])
                }
              >
                {!editing && <option value="">{t('units.menuDisplayAutomatic')}</option>}
                {UNIT_MENU_DISPLAYS.map((display) => (
                  <option key={display} value={display}>
                    {t(`units.menuDisplays.${display}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('units.conversionFactor')} hint={t('units.conversionFactorHint')}>
              <Input
                type="number"
                step="any"
                value={form.conversionFactorToMl}
                onInput={unitForm.onNumberInput}
                onChange={(event) => setField('conversionFactorToMl', event.target.value)}
                placeholder={t('units.notConvertible')}
              />
            </Field>
          </fieldset>
          <FormError mutation={save} />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="ghost" onClick={unitForm.requestClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={save.isSubmitting}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </PageContainer>
  );
}
