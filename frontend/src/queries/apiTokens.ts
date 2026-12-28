import { CancelledError, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiTokens as apiTokensApi } from '../services/api';
import { readSessionToken, sessionGeneration } from '../services/sessionToken';
import type { ApiToken, ApiTokenInput, CreatedApiToken } from '../types';
import { useEntityMutation, type EntityMutation } from './crud';
import { qk } from './keys';

export function currentTokenSession(): number {
  readSessionToken();
  return sessionGeneration;
}

// A write can resume after sign-out, or its response can reach a different
// session. Neither should send a request or deliver feedback there.
async function writeInSession<T>(session: number, write: () => Promise<T>): Promise<T> {
  if (session !== currentTokenSession()) throw new CancelledError();
  return write().finally(() => {
    if (session !== currentTokenSession()) throw new CancelledError();
  });
}

export function useApiTokens(session: number): UseQueryResult<ApiToken[], Error> {
  return useQuery({
    queryKey: qk.apiTokens(session),
    gcTime: 0,
    queryFn: ({ signal }) => apiTokensApi.list(signal),
  });
}

/** No success toast: the page shows the new token instead. */
export function useCreateApiToken(session: number): EntityMutation<ApiTokenInput, CreatedApiToken> {
  return useEntityMutation<ApiTokenInput, CreatedApiToken>({
    mutationFn: (data) => writeInSession(session, () => apiTokensApi.create(data)),
    invalidates: [qk.apiTokens(session)],
    ignoreWhilePending: true,
  });
}

export function useRevokeApiToken(session: number): EntityMutation<number> {
  return useEntityMutation<number>({
    mutationFn: (id) => writeInSession(session, () => apiTokensApi.revoke(id)),
    invalidates: [qk.apiTokens(session)],
    successMessage: 'settings.apiTokens.revoked',
  });
}
