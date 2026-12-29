import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEveningSimulation } from '../../../queries/evening';
import { MAX_EVENING_GLASSES, type CocktailRef } from '../../../types';
import Button from '../../ui/Button';
import Field from '../../ui/Field';
import Input from '../../ui/Input';
import Modal from '../../ui/Modal';
import FormError from '../FormError';
import EveningResults from './EveningResults';

function validCount(text: string) {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= MAX_EVENING_GLASSES;
}

export default function EveningPlanner({ cocktails }: { cocktails: CocktailRef[] }) {
  const { t } = useTranslation();
  // Keep the submitted selection stable if the list refreshes while the dialog is open.
  const [selection, setSelection] = useState<CocktailRef[]>([]);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const simulation = useEveningSimulation();
  const orders = selection.map(({ id, name }) => ({ id, name, count: counts[id] ?? '1' }));
  const ready = orders.length > 0 && orders.every(({ count }) => validCount(count));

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
            if (!ready || simulation.isPending) return;
            simulation.mutate({
              recipes: orders.map(({ id, count }) => ({ cocktailId: id, glasses: Number(count) })),
            });
          }}
        >
          <p className="text-small text-fg-muted">{t('cocktails.evening.explanation')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {orders.map(({ id, name, count }) => (
              <Field
                key={id}
                label={t('cocktails.evening.glasses', { name })}
                error={
                  validCount(count)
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
                    simulation.reset();
                    setCounts({ ...counts, [id]: event.target.value });
                  }}
                />
              </Field>
            ))}
          </div>
          <Button type="submit" disabled={!ready} loading={simulation.isPending}>
            {t('cocktails.evening.simulate')}
          </Button>
          <FormError mutation={simulation} />
          <div role="status">
            {simulation.isPending && t('common.loading')}
            {simulation.data && <EveningResults result={simulation.data} cocktails={selection} />}
          </div>
        </form>
      </Modal>
    </>
  );
}
