import { useContext, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { UnsavedChangesContext } from '../../../hooks/useUnsavedChanges';
import type { Bottle, Category } from '../../../types';
import type { EntityForm } from '../useEntityForm';
import type { BottleForm } from './bottleForm';

const BOTTLES_PATH = '/admin/bottles';
const EDIT_PARAM = 'edit';
const NEW_IN_CATEGORY_PARAM = 'newInCategory';
const CATEGORY_FILTER_PARAM = 'categoryId';

/** The bottles page with the form of one bottle open: a bottle has no page of its own. */
export function bottleEditPath(bottleId: number): string {
  return `${BOTTLES_PATH}?${EDIT_PARAM}=${bottleId}`;
}

/** The bottles page with the form of a new bottle open, in this category. */
export function newBottlePath(categoryId: number): string {
  return `${BOTTLES_PATH}?${NEW_IN_CATEGORY_PARAM}=${categoryId}`;
}

/** The bottles page filtered on one category. */
export function bottlesInCategoryPath(categoryId: number): string {
  return `${BOTTLES_PATH}?${CATEGORY_FILTER_PARAM}=${categoryId}`;
}

function readId(value: string | null): number | null {
  const id = Number(value);
  return value !== null && Number.isInteger(id) && id > 0 ? id : null;
}

/** The category the bottles page is filtered on, read from the query of its address. */
export function readCategoryFilter(search: string): number | null {
  return readId(new URLSearchParams(search).get(CATEGORY_FILTER_PARAM));
}

/** The query of the address with the category filter set, or removed for `null`. */
export function withCategoryFilter(search: string, categoryId: number | null): string {
  const params = new URLSearchParams(search);
  if (categoryId === null) params.delete(CATEGORY_FILTER_PARAM);
  else params.set(CATEGORY_FILTER_PARAM, String(categoryId));
  return params.toString();
}

/** Only for query changes made by this page that keep its drafts mounted. */
export function useReplaceBottleQuery() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const guard = useContext(UnsavedChangesContext);
  return (search: string) => {
    const replace = () => void navigate({ pathname, search }, { replace: true });
    if (guard) guard.preserveDraft(replace);
    else replace();
  };
}

interface BottleLinkTargets {
  /** `undefined` while loading. */
  bottles: Bottle[] | undefined;
  /** `undefined` while loading. */
  categories: Category[] | undefined;
  bottleForm: EntityForm<Bottle, BottleForm>;
}

/**
 * Opens the bottle form that a link from another page asks for (`bottleEditPath`,
 * `newBottlePath`), once the bottles and categories are loaded, then removes the request
 * from the address so that closing the form, or going back, does not open it again.
 * An unknown bottle or category opens nothing.
 *
 * Reads the query with `useLocation`: `useSearchParams` would add its code to the
 * react-router chunk of the public menu's first load.
 */
export function useOpenBottleFromLink({ bottles, categories, bottleForm }: BottleLinkTargets) {
  const { key: locationKey, search } = useLocation();
  const replaceQuery = useReplaceBottleQuery();
  // The functions of the form change at each render: a request is handled once per navigation.
  const handledLocation = useRef<string | null>(null);
  const { open, isOpen } = bottleForm;

  useEffect(() => {
    const params = new URLSearchParams(search);
    const hasRequest = params.has(EDIT_PARAM) || params.has(NEW_IN_CATEGORY_PARAM);
    if (!hasRequest || handledLocation.current === locationKey) return;
    // A manual opening supersedes the request even if closed before stock loads.
    if (!isOpen && (!bottles || !categories)) return;
    handledLocation.current = locationKey;

    const editId = readId(params.get(EDIT_PARAM));
    const newInCategoryId = readId(params.get(NEW_IN_CATEGORY_PARAM));
    const bottle = bottles?.find((candidate) => candidate.id === editId);
    const category = categories?.find((candidate) => candidate.id === newInCategoryId);
    if (!isOpen && bottle) {
      open(bottle);
    } else if (!isOpen && category) {
      open(undefined, { categoryId: category.id });
    }
    params.delete(EDIT_PARAM);
    params.delete(NEW_IN_CATEGORY_PARAM);
    replaceQuery(params.toString());
  }, [search, locationKey, bottles, categories, open, isOpen, replaceQuery]);
}
