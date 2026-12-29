import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEveningSimulation } from '../../../queries/evening';
import { MAX_EVENING_GLASSES, type CocktailRef } from '../../../types';
import { isValidGlassCount } from '../../../utils/glassCount';
import Button from '../../ui/Button';
import Field from '../../ui/Field';
import Input from '../../ui/Input';
import Modal from '../../ui/Modal';
import Spinner from '../../ui/Spinner';
import FormError from '../FormError';
import EveningResults from './EveningResults';

export default function EveningPlanner({ cocktails }: { cocktails: CocktailRef[] }) {
  const { t } = useTranslation();
  // Keep the submitted selection stable if the list refreshes while the dialog is open.
  const [selection, setSelection] = useState<CocktailRef[]>([]);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const simulation = useEveningSimulation();
  const submit = useRef<HTMLButtonElement>(null);
  // Two submit events can precede the pending render. Editing or closing detaches
  // the old request and its callbacks so the next plan can run immediately.
  const submitting = useRef(false);
  const { error, isError, reset } = simulation;
  // The previous error can still be clicked before a retry renders as pending.
  // Acknowledging it must not detach the retry or lose its onSettled callback.
  const dismissError = () => {
    if (!submitting.current) reset();
  };
  const detach = useCallback(() => {
    submitting.current = false;
    reset();
  }, [reset]);
  const orders = selection.map(({ id, name }) => ({ id, name, count: counts[id] ?? '1' }));
  const ready =
    orders.length > 0 && orders.every(({ count }) => isValidGlassCount(count, MAX_EVENING_GLASSES));

  return (
    <>
      <Button disabled={!cocktails.length} onClick={() => setSelection(cocktails)}>
        {t('cocktails.evening.choose', { count: cocktails.length })}
      </Button>
      <Modal
        open={selection.length > 0}
        title={t('cocktails.evening.title')}
        size="xl"
        onClose={() => setSelection([])}
      >
        <form
          className="space-y-4 [overflow-wrap:anywhere]"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready || submitting.current) return;
            submitting.current = true;
            simulation.mutate(
              {
                recipes: orders.map(({ id, count }) => ({
                  cocktailId: id,
                  glasses: Number(count),
                })),
              },
              {
                onSettled: () => {
                  submitting.current = false;
                },
              },
            );
          }}
        >
          <p className="text-small text-fg-muted">{t('cocktails.evening.explanation')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {orders.map(({ id, name, count }) => (
              <Field
                key={id}
                label={t('cocktails.evening.glasses', { name })}
                error={
                  isValidGlassCount(count, MAX_EVENING_GLASSES)
                    ? undefined
                    : t('public.invalidGlassCount', { max: MAX_EVENING_GLASSES })
                }
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={MAX_EVENING_GLASSES}
                  step="1"
                  className="min-h-11 tabular-nums"
                  value={count}
                  onClick={(event) => event.currentTarget.select()}
                  onChange={(event) => {
                    detach();
                    setCounts({ ...counts, [id]: event.target.value });
                  }}
                />
              </Field>
            ))}
          </div>
          {/* Native disabling during a request drops keyboard focus and breaks Page Down. */}
          <Button
            ref={submit}
            type="submit"
            disabled={!ready}
            aria-busy={simulation.isPending || undefined}
            aria-disabled={simulation.isPending || undefined}
            className={simulation.isPending ? 'cursor-wait' : undefined}
          >
            {simulation.isPending && <Spinner aria-hidden="true" />}
            {t('cocktails.evening.simulate')}
          </Button>
          <FormError
            mutation={{ error, isError, reset: dismissError }}
            detach={detach}
            focusErrorFrom={submit}
          />
          <div role="status">
            {simulation.isPending && t('common.loading')}
            {simulation.data && <EveningResults result={simulation.data} cocktails={selection} />}
          </div>
        </form>
      </Modal>
    </>
  );
}
