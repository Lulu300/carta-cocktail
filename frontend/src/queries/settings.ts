import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { settings } from '../services/api';
import { readSessionToken } from '../services/sessionToken';
import type { AdminSiteSettings } from '../types';
import { qk } from './keys';

/** Each visit needs a fresh snapshot. Once editing starts, never reload the forms in the background. */
export function useInitialSettings(): UseQueryResult<AdminSiteSettings, Error> {
  return useQuery({
    queryKey: qk.initialSettings,
    queryFn: async ({ signal }) => {
      // A password change or a sign-in in another tab can replace the token without unmounting.
      const token = readSessionToken();
      const data = await settings.get(signal);
      if (token !== readSessionToken()) throw new Error('Session changed');
      return data;
    },
    refetchOnMount: 'always',
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
    networkMode: 'always',
    retry: false,
  });
}
