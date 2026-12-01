import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { Bottle, Category } from '../../../types';
import type { EntityForm } from '../useEntityForm';
import type { BottleForm } from './bottleForm';

const BOTTLES_PATH = '/admin/bottles';
const EDIT_PARAM = 'edit';
const NEW_IN_CATEGORY_PARAM = 'newInCategory';

/** The bottles page with the form of one bottle open: a bottle has no page of its own. */
export function bottleEditPath(bottleId: number): string {
  return `${BOTTLES_PATH}?${EDIT_PARAM}=${bottleId}`;
}

/** The bottles page with the form of a new bottle open, in this category. */
export function newBottlePath(categoryId: number): string {
  return `${BOTTLES_PATH}?${NEW_IN_CATEGORY_PARAM}=${categoryId}`;
}

function readId(value: string | null): number | null {
  const id = Number(value);
  return value !== null && Number.isInteger(id) && id > 0 ? id : null;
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
 */
export function useOpenBottleFromLink({ bottles, categories, bottleForm }: BottleLinkTargets) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { key: locationKey } = useLocation();
  // The functions of the form change at each render: a request is handled once per navigation.
  const handledLocation = useRef<string | null>(null);
  const editId = readId(searchParams.get(EDIT_PARAM));
  const newInCategoryId = readId(searchParams.get(NEW_IN_CATEGORY_PARAM));
  const hasRequest = searchParams.has(EDIT_PARAM) || searchParams.has(NEW_IN_CATEGORY_PARAM);
  const { open, setField } = bottleForm;

  useEffect(() => {
    if (!hasRequest || bottles === undefined || categories === undefined) return;
    if (handledLocation.current === locationKey) return;
    handledLocation.current = locationKey;

    const bottle = bottles.find((candidate) => candidate.id === editId);
    const category = categories.find((candidate) => candidate.id === newInCategoryId);
    if (bottle) {
      open(bottle);
    } else if (category) {
      open();
      setField('categoryId', category.id);
    }
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(EDIT_PARAM);
        next.delete(NEW_IN_CATEGORY_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [
    hasRequest,
    bottles,
    categories,
    editId,
    newInCategoryId,
    locationKey,
    open,
    setField,
    setSearchParams,
  ]);
}
