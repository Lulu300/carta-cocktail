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
 * Sends `requests` in order while a transaction is open on `client`, and ends it once they all wait
 * for the database. Their queries then alternate, where requests sent to an idle database run one
 * after the other: two routes that check then write outside a transaction both pass their check.
 * Every request must be authenticated by a session: reading its user tells that it has arrived.
 */
export async function sendTogether(client: PrismaClient, requests: Test[]): Promise<Response[]> {
  const hold = gate();
  const authentication = vi.spyOn(client.user, 'findUnique');
  const transaction = client.$transaction(hold.wait);
  const responses: Promise<Response>[] = [];
  try {
    await hold.held;
    for (const request of requests) {
      responses.push(request.then((response) => response));
      await vi.waitFor(() => expect(authentication).toHaveBeenCalledTimes(responses.length), {
        interval: 5,
      });
    }
  } finally {
    hold.release();
    await transaction;
    authentication.mockRestore();
  }
  return Promise.all(responses);
}
