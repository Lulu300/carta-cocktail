# Cost of a public menu

Measures what `GET /api/public/menus/:slug` costs as the recipes, the bottles
outside the recipes and the photos grow. It changes no product code and sets no
time limit: the figures help to choose an optimization, never to fail a build.

Install the backend packages (`npm ci` in `backend/`), then run from the root
with Node 26:

```sh
node scripts/performance/run.mjs --json "$dir/report.json" > "$dir/report.md"
```

`$dir` is a folder of yours outside the checkout. The Markdown report goes to
stdout, `--json` also keeps every timed sample. An existing file is refused.

| Option      | Default        | Meaning                                        |
| ----------- | -------------- | ---------------------------------------------- |
| `--recipes` | `10,60,120`    | Menu sizes, each in a new process and database |
| `--bottles` | `0,2000,10000` | Bottles in categories that no recipe names     |
| `--warmup`  | `10`           | Requests before the timed ones, at each step   |
| `--samples` | `50`           | Timed requests at each step                    |

For a quick check of the tool itself use
`--recipes 1,10 --bottles 0,5 --warmup 1 --samples 3`.

## Method

- The [rows](dataset.mjs) are synthetic and follow from their index. The useful
  cellar (36 bottles, 12 categories, 16 free ingredients) is the same for every
  menu size. A recipe has five lines and four steps. Among the first ten, four
  are unavailable, each for a different reason.
- Every menu size goes through all the bottle counts, then back to the first
  one. A gap between the first and last steps is noise or drift, not the stock.
- Every response must have the same SHA-256 as the first one of its menu size.
  A difference stops the run with an error.
- The report has one section each for the rows created, the SQL reads, the
  response, the photos and the times, and states the method above each table.

The application runs in production mode with its real migrations, WAL journal
and upload code, on a random loopback port. It does not cover nginx, the
network, concurrent guests, memory, the rows SQLite scans without returning
them or the size of a recipe. Run it on a quiet machine and compare
runs from the same machine only.

## Files and cleanup

Everything lives in one `carta.XXXXXX` folder of the system temporary folder,
printed at the start: databases, photos and loader cache. The tool never opens
another database, whatever `backend/.env` says. It removes the folder on
success, on failure and on SIGINT, SIGTERM or SIGHUP, after the worker has
stopped. After a SIGKILL the worker stops by itself: remove that exact folder
by hand.

`node --test 'scripts/performance/test/*.test.mjs'` checks the options, the
rows, the report and the cleanup without the backend packages.
`backend/src/routes/public.test.ts` runs the whole tool on a tiny menu.
