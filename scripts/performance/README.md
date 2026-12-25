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
- [Descriptions and steps](texts.mjs) are invented French sentences, combined by
  the index of the recipe. A recipe keeps the same texts in every menu size.
- Every menu size goes through all the bottle counts, then back to the first
  one. A gap between the first and last steps is noise or a warmer process.
  Even a time above both of them can be noise. Before blaming the stock, check
  that the same trend (0, 2,000, 10,000, then back) repeats over several runs.
  No time limit applies.
- The first response must list every recipe of the menu, and every later one
  must have its SHA-256. A difference stops the run with an error.
- The report has one section each for the rows created, the SQL reads, the
  response, the photos and the times, and states the method above each table.

Two sizes describe the synthetic data more than a real bar:

- **Gzip.** Sentences come from short lists and names are numbered, so the body
  compresses better than real texts would. Take the gzip size as a low estimate
  and compare body sizes instead.
- **Photos.** Four distinct photos are encoded by the upload code, then copied
  under one name per recipe. Their total grows with the recipes by construction
  and says nothing about the weight of real photos. The `-og.jpg` copy is for
  link previews: the menu itself never loads it.

The application runs in production mode with its real migrations, WAL journal
and upload code, on a random loopback port. It does not cover nginx, the
network, concurrent guests, memory, the rows SQLite scans without returning
them or the size of a recipe. Run it on a quiet machine and compare
runs from the same machine only.

## Files and cleanup

Everything lives in a new `build/performance/carta.XXXXXX` folder of this
checkout, which Git ignores: databases, photos and loader cache. Neither the
working directory nor `TMPDIR` changes that, and a `build` that links elsewhere
is refused. Keep the checkout on a local disk, as WAL needs one. The tool never
opens another database, whatever `backend/.env` says.

The folder is printed at the start, with the process ID of each worker. It is
removed on success, on failure and on SIGINT, SIGTERM or SIGHUP, once no process
of the worker is left. A worker that does not stop is killed after 10 seconds.
After a SIGKILL the worker stops by itself: check that its process is gone, then
remove that exact folder by hand. The empty `build/performance` folder stays.

`node --test 'scripts/performance/test/*.test.mjs'` checks the options, the
rows, the report and the cleanup without the backend packages, with a fake
worker. `backend/src/routes/public.test.ts` runs the whole tool on a tiny menu,
interrupts it and kills it.
