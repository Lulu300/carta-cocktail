/**
 * A copy of the list with the item at `from` moved to `to`. An index outside the
 * list leaves the order unchanged.
 */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const result = [...list];
  if (!isIndexOf(result, from) || !isIndexOf(result, to)) return result;

  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

function isIndexOf(list: unknown[], index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < list.length;
}
