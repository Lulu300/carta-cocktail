import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError, simulateEvening } from '../services/api';
import type { EveningPlan } from '../types';

// Keep this admin-only request out of the public menu's availability hook.
// Each submission needs a fresh snapshot and leaves the stock cache untouched.
export function useEveningSimulation() {
  const { t } = useTranslation();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (plan: EveningPlan) => {
      try {
        return await simulateEvening(plan);
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new Error(t('common.serverUnavailable'), { cause: error });
      }
    },
  });
}
