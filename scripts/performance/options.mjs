import { parseArgs } from 'node:util';

function parseCount(name, text, minimum) {
  const count = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(count) || count < minimum) {
    throw new Error(`--${name}: expected an integer of at least ${minimum}, got '${text}'`);
  }
  return count;
}

export function parseOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      recipes: { type: 'string', default: '10,60,120' },
      bottles: { type: 'string', default: '0,2000,10000' },
      warmup: { type: 'string', default: '10' },
      samples: { type: 'string', default: '50' },
      json: { type: 'string' },
    },
  });
  const list = (name, minimum) =>
    values[name].split(',').map((text) => parseCount(name, text, minimum));
  return {
    recipes: list('recipes', 1),
    bottles: list('bottles', 0),
    warmup: parseCount('warmup', values.warmup, 0),
    samples: parseCount('samples', values.samples, 1),
    json: values.json,
  };
}
