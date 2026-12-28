import { useEffect, useState } from 'react';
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

export interface TokenSession {
  generation: number;
  onChange: () => void;
}

export function useTokenSession() {
  const [generation, setGeneration] = useState<number | 'changed' | 'signedOut'>(
    currentTokenSession,
  );

  // Hide even an already displayed secret when another tab signs out or signs in.
  useEffect(() => {
    if (typeof generation !== 'number') return;
    const check = () => {
      if (currentTokenSession() !== generation) setGeneration('changed');
    };
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, [generation]);

  return {
    session:
      typeof generation === 'number'
        ? {
            generation,
            // A late response cannot close a section the user has since reopened.
            onChange: () =>
              setGeneration((current) => (current === generation ? 'changed' : current)),
          }
        : null,
    signedOut: generation === 'signedOut',
    reopen: () => setGeneration(readSessionToken() ? sessionGeneration : 'signedOut'),
  };
}

// A request can resume after sign-out, or its response can reach a different
// session. Neither should send a request or deliver data or feedback there.
async function requestInSession<T>(session: TokenSession, request: () => Promise<T>): Promise<T> {
  const check = () => {
    if (session.generation !== currentTokenSession()) {
      session.onChange();
      throw new CancelledError();
    }
  };
  check();
  return request().finally(check);
}

export function useApiTokens(session: TokenSession): UseQueryResult<ApiToken[], Error> {
  return useQuery({
    queryKey: qk.apiTokens(session.generation),
    gcTime: 0,
    queryFn: ({ signal }) => requestInSession(session, () => apiTokensApi.list(signal)),
  });
}

/** No success toast: the page shows the new token instead. */
export function useCreateApiToken(
  session: TokenSession,
): EntityMutation<ApiTokenInput, CreatedApiToken> {
  return useEntityMutation<ApiTokenInput, CreatedApiToken>({
    mutationFn: (data) => requestInSession(session, () => apiTokensApi.create(data)),
    invalidates: [qk.apiTokens(session.generation)],
    ignoreWhilePending: true,
  });
}

export function useRevokeApiToken(session: TokenSession): EntityMutation<number> {
  return useEntityMutation<number>({
    mutationFn: (id) => requestInSession(session, () => apiTokensApi.revoke(id)),
    invalidates: [qk.apiTokens(session.generation)],
    successMessage: 'settings.apiTokens.revoked',
  });
}
