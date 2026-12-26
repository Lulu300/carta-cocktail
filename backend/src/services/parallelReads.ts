type Results<T extends readonly unknown[]> = { -readonly [K in keyof T]: Awaited<T[K]> };

/**
 * Run the queries together, but keep the caller's maintenance admission
 * until every sibling has finished, even when the first failure is early.
 */
export async function parallelReads<const T extends readonly unknown[]>(
  reads: T,
): Promise<Results<T>> {
  // Prisma queries are lazy thenables. Normalize once so draining them
  // cannot submit the same query a second time.
  const pending = reads.map((read) => Promise.resolve(read));
  try {
    // Array.map preserves tuple order but loses the individual element types.
    return (await Promise.all(pending)) as Results<T>;
  } catch (error) {
    await Promise.allSettled(pending);
    throw error;
  }
}
