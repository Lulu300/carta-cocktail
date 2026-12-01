import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { units as unitsApi } from '../services/api';
import type { UnitListItem } from '../types';
import { qk } from './keys';

/** The units, each with the cocktails that use it. */
export function useUnits(): UseQueryResult<UnitListItem[], Error> {
  return useQuery({ queryKey: qk.units, queryFn: ({ signal }) => unitsApi.list(signal) });
}
