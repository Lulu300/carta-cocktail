import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import { sendTogether } from './gate';
import {
  authHeader,
  cleanDatabase,
  prisma,
  request,
  seedRequiredData,
  setupTestDatabase,
  teardownTestDatabase,
} from './helpers';

beforeAll(async () => {
  await setupTestDatabase();
});
afterAll(async () => {
  await teardownTestDatabase();
});
beforeEach(async () => {
  await cleanDatabase();
  await seedRequiredData();
});

/** The test client, whose transactions are those of `transaction`. */
function clientWith(transaction: (run: () => Promise<void>) => Promise<unknown>): PrismaClient {
  return { user: prisma.user, $transaction: transaction } as unknown as PrismaClient;
}

/** A creation of a unit, whose abbreviation joins `answered` once the response is there. */
function createUnit(abbreviation: string, answered: string[]) {
  return request
    .post('/api/units')
    .set(authHeader())
    .send({ name: 'Unit', abbreviation })
    .on('response', () => answered.push(abbreviation));
}

const isSpied = () => vi.isMockFunction(prisma.user.findUnique);

describe('sendTogether', () => {
  it('should return the responses in the order of the requests, and restore the spy', async () => {
    const answered: string[] = [];
    const responses = await sendTogether(prisma, [
      createUnit('a', answered),
      createUnit('b', answered),
    ]);

    expect(responses.map(({ body }) => body.abbreviation)).toEqual(['a', 'b']);
    expect(isSpied()).toBe(false);
  });

  it('should fail at once when the transaction cannot start, and send nothing', async () => {
    const answered: string[] = [];
    const client = clientWith(() => Promise.reject(new Error('cannot begin')));

    await expect(sendTogether(client, [createUnit('a', answered)])).rejects.toThrow('cannot begin');

    expect(isSpied()).toBe(false);
    expect(await prisma.unit.count()).toBe(0);
  });

  it('should report a transaction that fails at its end, once the requests are answered', async () => {
    const answered: string[] = [];
    const client = clientWith(async (run) => {
      await prisma.$transaction(run);
      throw new Error('cannot commit');
    });

    await expect(sendTogether(client, [createUnit('a', answered)])).rejects.toThrow(
      'cannot commit',
    );

    expect(answered).toEqual(['a']);
    expect(isSpied()).toBe(false);
  });

  it('should preserve the authentication wait failure after a request rejects', async () => {
    const answered: string[] = [];
    // This local request never looks up a user. Reject it while the first write is still held.
    const failure = new Error('rejected by Supertest');
    const reject = vi.fn(() => {
      throw failure;
    });
    const second = request.get('/api/units').expect(401).expect(reject);
    const thirdSent = vi.fn();
    const third = createUnit('c', answered).on('request', thirdSent);

    await expect(sendTogether(prisma, [createUnit('a', answered), second, third])).rejects.toThrow(
      'to be called 2 times',
    );

    expect(answered).toEqual(['a']);
    expect(reject).toHaveBeenCalledOnce();
    expect(thirdSent).not.toHaveBeenCalled();
    expect(isSpied()).toBe(false);
    // Supertest reuses the settled promise. Vitest also fails on any unhandled rejection.
    await expect(second).rejects.toBe(failure);
    expect(await prisma.unit.findMany()).toMatchObject([{ abbreviation: 'a' }]);
  });
});
