import supertest from 'supertest';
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

  // Vitest also fails the run on an unhandled rejection, which the refused connection would be
  it('should report a request that never authenticates, once the ones sent before are answered', async () => {
    const answered: string[] = [];
    const unreachable = supertest('http://127.0.0.1:1').get('/');

    await expect(
      sendTogether(prisma, [createUnit('a', answered), unreachable, createUnit('c', answered)]),
    ).rejects.toThrow('to be called 2 times');

    expect(answered).toEqual(['a']);
    expect(isSpied()).toBe(false);
    expect(await prisma.unit.findMany()).toMatchObject([{ abbreviation: 'a' }]);
  });
});
