/**
 * The stock missing to reach the desired stock, not merely to clear the alert threshold.
 * Levels are summed whatever the capacities, so these are bottle equivalents. Rounded up to
 * a tenth: a gap of 1% still asks for something to buy, never "0 bottle".
 */
export function missingBottles(desiredStock: number, totalPercent: number): number {
  return Math.ceil((desiredStock * 100 - totalPercent) / 10) / 10;
}

/** The whole number of bottles to buy to reach the desired stock: nobody buys 0.8 bottle. */
export function suggestedBottles(desiredStock: number, totalPercent: number): number {
  return Math.ceil(missingBottles(desiredStock, totalPercent));
}
