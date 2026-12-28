import { describe, it, expect, afterEach, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { ApiError } from '../services/api';
import { createQueryClient, shouldRetryQuery } from './queryClient';

describe('shouldRetryQuery', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('does not retry a client error such as a 404', () => {
    expect(shouldRetryQuery(0, new ApiError(404, 'Not found'))).toBe(false);
  });

  it('does not retry an expired session (401)', () => {
    expect(shouldRetryQuery(0, new ApiError(401, 'Unauthorized'))).toBe(false);
  });

  it('retries a network error twice, then stops', () => {
    const networkError = new TypeError('Failed to fetch');
    expect(shouldRetryQuery(0, networkError)).toBe(true);
    expect(shouldRetryQuery(1, networkError)).toBe(true);
    expect(shouldRetryQuery(2, networkError)).toBe(false);
  });

  it('retries a server error (5xx)', () => {
    expect(shouldRetryQuery(0, new ApiError(503, 'Unavailable'))).toBe(true);
  });

  it('does not retry offline, where a retry would only pause', () => {
    onlineManager.setOnline(false);
    expect(shouldRetryQuery(0, new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('createQueryClient', () => {
  it('sends a refused modification once and still retries a read twice on 503', async () => {
    const client = createQueryClient();
    const busy = new ApiError(503, 'Database busy');
    const write = vi.fn().mockRejectedValue(busy);
    const read = vi.fn().mockRejectedValue(busy);
    try {
      const mutation = client
        .getMutationCache()
        .build(client, { mutationFn: write, retryDelay: 0 });
      await expect(mutation.execute(undefined)).rejects.toBe(busy);
      expect(write).toHaveBeenCalledOnce();
      await expect(
        client.fetchQuery({ queryKey: ['units'], queryFn: read, retryDelay: 0 }),
      ).rejects.toBe(busy);
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      client.clear();
    }
  });

  it('caches data for 30 seconds, ignores window focus and uses the retry rule', () => {
    const queries = createQueryClient().getDefaultOptions().queries;
    expect(queries?.staleTime).toBe(30_000);
    expect(queries?.refetchOnWindowFocus).toBe(false);
    expect(queries?.retry).toBe(shouldRetryQuery);
  });

  it('returns a new client on each call', () => {
    expect(createQueryClient()).not.toBe(createQueryClient());
  });
});
