import { useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { useDiscardChanges } from '../../hooks/useUnsavedChanges';

export interface EntityForm<T, F> {
  isOpen: boolean;
  /** The entity being edited, or null when creating one. */
  editing: T | null;
  form: F;
  /**
   * Changes on every `open()`. Give it as `key` to a form that stays mounted
   * between two openings, so that the state of its controls is reset too.
   */
  formKey: number;
  setField: <K extends keyof F>(key: K, value: F[K]) => void;
  /** Opens the form on an entity to edit, or empty to create one. */
  open: (item?: T, defaults?: Partial<F>) => void;
  /** Text an input cannot yet submit, such as a partial date. */
  setPendingText: (text: string) => void;
  onNumberInput: (event: SyntheticEvent<HTMLInputElement>) => void;
  discard: (action: () => void) => void;
  requestClose: () => void;
  /** Only after success or confirmed abandonment. */
  close: () => void;
}

/**
 * State of a create/edit form. Every `open()` rebuilds the whole form from
 * `toForm`, so nothing typed for one entity carries over to the next. State
 * kept inside the form controls (such as an expanded translations block) is
 * reset too: a `Modal` remounts its content on each opening, and a form that
 * stays mounted uses `formKey`.
 */
export function useEntityForm<T, F>(
  toForm: (item?: T) => F,
  initiallyOpen = false,
): EntityForm<T, F> {
  const [isOpen, setIsOpen] = useState(initiallyOpen);
  const [editing, setEditing] = useState<T | null>(null);
  const [form, setForm] = useState<F>(() => toForm());
  const [formKey, setFormKey] = useState(0);
  const [baseline, setBaseline] = useState(form);
  const [pendingText, setPendingText] = useState('');
  const [partialNumber, setPartialNumber] = useState<symbol>();
  const onNumberInput = ({ currentTarget }: SyntheticEvent<HTMLInputElement>) => {
    // A partial exponent can change without changing value (still empty).
    // Check the other numbers too, so clearing one cannot unguard another.
    const fields = currentTarget.form?.querySelectorAll<HTMLInputElement>('input[type=number]');
    setPartialNumber(
      Array.from(fields ?? []).some((field) => field.validity.badInput) ? Symbol() : undefined,
    );
  };
  // These forms contain primitives and fixed-key translation pairs. Compare
  // the displayed values before trimming and converting them for the API.
  const dirty =
    isOpen &&
    (!!partialNumber || !!pendingText || JSON.stringify(form) !== JSON.stringify(baseline));
  const revision = useMemo(
    () => ({ form, pendingText, partialNumber }),
    [form, pendingText, partialNumber],
  );
  const discard = useDiscardChanges(dirty, revision);
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (isOpen) return;
    const trigger = opener.current;
    opener.current = null;
    // A successful save can close the form before its discard question.
    // Let both native dialogs restore focus first.
    if (trigger instanceof HTMLElement)
      queueMicrotask(() => {
        if (document.activeElement === document.body) trigger.focus({ preventScroll: true });
      });
  }, [isOpen]);

  const setField = <K extends keyof F>(key: K, value: F[K]) => {
    setForm((current) => (current[key] === value ? current : { ...current, [key]: value }));
  };

  const open = (item?: T, defaults?: Partial<F>) => {
    if (!isOpen) opener.current = document.activeElement;
    const initial = { ...toForm(item), ...defaults };
    setEditing(item ?? null);
    setForm(initial);
    setBaseline(initial);
    setPendingText('');
    setPartialNumber(undefined);
    setFormKey((key) => key + 1);
    setIsOpen(true);
  };

  const close = () => setIsOpen(false);

  return {
    isOpen,
    editing,
    form,
    formKey,
    setField,
    open,
    close,
    setPendingText,
    onNumberInput,
    discard,
    requestClose: () => discard(close),
  };
}
