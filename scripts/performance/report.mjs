/** Median and 95th percentile (nearest rank) of the samples of one step. */
export function summarize(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    min: sorted[0],
    max: sorted.at(-1),
  };
}

export function totalReads(reads) {
  const total = { statements: 0, rows: 0, bytes: 0 };
  for (const read of Object.values(reads)) {
    for (const key of Object.keys(total)) total[key] += read[key];
  }
  return total;
}

const integer = (value) => Math.round(value).toLocaleString('en-US');
const ms = (value) => value.toFixed(1);
const kB = (bytes) => (bytes / 1000).toFixed(1);
const sum = (values) => Object.values(values).reduce((total, value) => total + value, 0);

function table(header, rows) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(header), `|${' ---: |'.repeat(header.length)}`, ...rows.map(line)].join('\n');
}

function section(title, method, header, rows) {
  return `## ${title}\n\nMethod: ${method}\n\n${table(header, rows)}`;
}

/** The report as Markdown. Each section measures one thing and says how. */
export function markdown({ environment, options, results }) {
  const steps = results.flatMap(({ recipes, measures }) =>
    measures.map((measure) => ({
      ...measure,
      label: [recipes, `${integer(measure.bottles)}${measure.back ? ' (back)' : ''}`],
    })),
  );
  const copies = Object.keys(results[0].images.bytes);
  const { sha, dirty, date, node, platform, cpu, loadAverage } = environment;
  const { sqlite, journalMode } = results[0];

  return [
    '# Cost of a public menu',
    [
      `- Commit ${sha} (${dirty ? 'dirty' : 'clean'}), ${date}`,
      `- Node ${node}, SQLite ${sqlite} (${journalMode}), ${platform}, ${cpu}`,
      `- Load average ${loadAverage.map((load) => load.toFixed(1)).join(', ')} at the start`,
      `- ${options.warmup} warm-up requests, then ${options.samples} timed ones per step`,
      '- “Foreign” bottles belong to categories that no recipe names. “(back)” is the first size again, on a warmer process. Even a time above both of them can be noise: look for the same trend at every size and back, over several runs.',
    ].join('\n'),
    section(
      '1. Rows created',
      'bulk inserts in one transaction, not the API. Database size read on disk after a WAL checkpoint; SQLite keeps the pages of deleted rows, so the last step stays large.',
      ['Recipes', 'Foreign bottles', 'Menu rows', 'Foreign rows', 'Foreign insert (ms)', 'DB (kB)'],
      steps.map(({ label, created, databaseBytes }) => {
        const menu = results.find(({ recipes }) => recipes === label[0]);
        const menuRows = integer(sum(menu.created.rows));
        return [...label, menuRows, integer(created.rows), ms(created.ms), kB(databaseBytes)];
      }),
    ),
    section(
      '2. SQL reads of one request',
      'results that SQLite returns to the driver, counted on one request outside the timed ones. Volume estimated from the values: UTF-8 length of a text, 8 bytes for a number. Rows scanned and not returned are not counted.',
      [
        'Recipes',
        'Foreign bottles',
        'Queries',
        'Rows',
        'of Bottle',
        'Volume (kB)',
        'of Bottle (kB)',
      ],
      steps.map(({ label, reads }) => {
        const { statements, rows, bytes } = totalReads(reads);
        const bottle = reads.Bottle;
        return [
          ...label,
          statements,
          integer(rows),
          integer(bottle.rows),
          kB(bytes),
          kB(bottle.bytes),
        ];
      }),
    ),
    section(
      '3. Response of the menu',
      'body of GET /api/public/menus/:slug for a guest, without the photos. Its SHA-256 is checked on every request: one row per menu size, since it is the same for every number of foreign bottles. Parts: bytes the JSON loses without the field. Gzip: zlib at the level of nginx, not a transfer through nginx. The texts are combined from a short list of sentences and the names are numbered, so they compress better than those of a real bar: read the gzip size as a low estimate, and rely on the body size.',
      [
        'Recipes',
        'Available',
        'Body (kB)',
        'Lines (kB)',
        'Steps (kB)',
        'Rest (kB)',
        'Gzip (kB)',
        'SHA-256',
      ],
      results.map(({ recipes, response: { available, bytes, parts, gzipBytes, sha256 } }) => [
        recipes,
        available,
        ...[bytes, parts.lines, parts.instructions, parts.rest, gzipBytes].map(kB),
        `\`${sha256.slice(0, 12)}\``,
      ]),
    ),
    section(
      '4. Weight of the photos',
      'body bytes of every file received once from /uploads, by copy, never with the JSON. Four distinct synthetic photos encoded by the upload code, then copied under one name per recipe: the total grows with the recipes by construction and says nothing about the weight of real photos. A browser picks one WebP copy per photo and loads those near the screen. The menu never loads `-og.jpg`, which is for link previews.',
      ['Recipes', ...copies.map((copy) => `All \`${copy}\` (kB)`)],
      results.map(({ recipes, images }) => [
        recipes,
        ...copies.map((copy) => kB(images.bytes[copy])),
      ]),
    ),
    section(
      '5. Response time',
      'sequential requests over the loopback with client and server in one process, from the request to the last byte. No nginx, network or concurrent guest. A trend on a shared machine, never a threshold.',
      ['Recipes', 'Foreign bottles', 'Median (ms)', 'p95 (ms)', 'Min (ms)', 'Max (ms)'],
      steps.map(({ label, timesMs }) => {
        const { median, p95, min, max } = summarize(timesMs);
        return [...label, ms(median), ms(p95), ms(min), ms(max)];
      }),
    ),
  ].join('\n\n');
}
