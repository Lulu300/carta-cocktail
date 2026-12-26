import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { menus as menusApi } from '../services/api';
import type { MenuDetail, MenuOverview } from '../types';
import { qk } from './keys';
import { isNotFoundError } from './public';

export function useMenus(): UseQueryResult<MenuOverview[], Error> {
  return useQuery({ queryKey: qk.menus, queryFn: ({ signal }) => menusApi.list(signal) });
}

export function useMenu(id: number): UseQueryResult<MenuDetail | null, Error> {
  return useQuery({
    queryKey: qk.menu(id),
    queryFn: async ({ signal }) => {
      try {
        return await menusApi.get(id, signal);
      } catch (error) {
        // Replace a deleted menu in the cache so a later outage cannot reopen it.
        if (isNotFoundError(error)) return null;
        throw error;
      }
    },
  });
}
