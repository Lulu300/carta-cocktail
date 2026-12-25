import express from 'express';
import supertest from 'supertest';
import { expect, it } from 'vitest';
import { withRestore } from '../services/maintenance';
import { gate } from '../test/gate';
import { maintenance, trackHandlers } from './maintenance';

it('waits for the handler promise even after a successful HTTP response', async () => {
  const app = express();
  const router = express.Router();
  const work = gate();
  const order: string[] = [];
  router.post('/write', async (_req, res) => {
    res.status(202).end();
    await work.wait();
    order.push('written');
  });
  app.use('/api', maintenance, router);
  trackHandlers(app);

  await supertest(app).post('/api/write').expect(202);
  await work.held;
  const restore = withRestore(async () => {
    order.push('restoring');
  });
  work.release();
  await restore;
  expect(order).toEqual(['written', 'restoring']);
});
