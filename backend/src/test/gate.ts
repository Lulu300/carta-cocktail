import type { Response, Test } from 'supertest';
import { expect, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';

export interface Hold {
  held: Promise<void>;
  release: () => void;
}

/** `held` resolves once `wait()` is called; `wait()` resolves once `release()` is called. */
export function gate(): Hold & { wait: () => Promise<void> } {
  let markHeld!: () => void;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    markHeld = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    held,
    release,
    wait: () => {
      markHeld();
      return released;
    },
  };
}

/**
 * Sends `requests` in order while a transaction is open on `client`, each one once the one before
 * has asked for its user, and then ends the transaction. That first query of a session waits for
 * the transaction: the queries of the requests then alternate, where requests sent to an idle
 * database run one after the other. Two routes that check then write outside a transaction both
 * pass their check. The spy sees the call to Prisma, not the place in the queue of the database.
 *
 * On an error, the transaction and the requests already sent end before it is thrown, so nothing
 * runs on into the next test.
 */
export async function sendTogether(client: PrismaClient, requests: Test[]): Promise<Response[]> {
  const hold = gate();
  const responses: Promise<Response>[] = [];
  const authentication = vi.spyOn(client.user, 'findUnique');
  try {
    const transaction = client.$transaction(hold.wait);
    try {
      // The transaction comes first only when it cannot start: `held` would then never resolve
      await Promise.race([hold.held, transaction]);
      for (const request of requests) {
        const response = request.then((answer) => answer);
        // Read below. Until then, a failed request must not count as an unhandled rejection
        response.catch(() => {});
        responses.push(response);
        await vi.waitFor(() => expect(authentication).toHaveBeenCalledTimes(responses.length), {
          interval: 5,
        });
      }
    } finally {
      hold.release();
      await Promise.allSettled([transaction, ...responses]);
    }
    await transaction;
    return await Promise.all(responses);
  } finally {
    authentication.mockRestore();
  }
}
