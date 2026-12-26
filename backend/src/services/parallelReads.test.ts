import { expect, it, vi } from 'vitest';
import { gate } from '../test/gate';
import { parallelReads } from './parallelReads';

it('starts lazy reads together, executes each once and keeps the first error', async () => {
  const first = new Error('immediate');
  const slow = gate();
  const later = vi.fn(async () => {
    await slow.wait();
    throw new Error('late');
  });
  const immediate = vi.fn(async () => {
    throw first;
  });
  const result = parallelReads([
    { then: (_resolve: unknown, reject: (error: unknown) => void) => later().catch(reject) },
    { then: (_resolve: unknown, reject: (error: unknown) => void) => immediate().catch(reject) },
  ]);
  const failed = vi.fn();
  void result.catch(failed);
  try {
    await slow.held;
    await vi.waitFor(() => expect(immediate).toHaveBeenCalledOnce());
    expect(failed).not.toHaveBeenCalled();
  } finally {
    slow.release();
  }
  await expect(result).rejects.toBe(first);
  expect(later).toHaveBeenCalledOnce();
  expect(immediate).toHaveBeenCalledOnce();
});
