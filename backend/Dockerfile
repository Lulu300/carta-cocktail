# Literal tags in every FROM: Dependabot does not update a tag built from an ARG.

# Compiles the application on the platform of the machine that runs the build
# ($BUILDPLATFORM): the compiled JavaScript and the generated Prisma client do
# not depend on the CPU, so the multi-platform release build compiles once,
# natively, instead of once per platform under QEMU emulation.
FROM --platform=$BUILDPLATFORM node:26.13-alpine AS build
WORKDIR /app
COPY package*.json ./
# The postinstall script generates the Prisma client from prisma/schema.prisma
# into src/generated/, which `npm run build` compiles with the sources. The
# schema alone is enough: a new migration does not invalidate this layer.
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
# Also compiles src/scripts/ (seed, integrity check): the image has no tsx
RUN npm run build
# The Prisma CLI config, bundled with its one local import (src/lib/databasePath.ts)
# into dist/lib/, the folder that file expects to sit in: the runtime image needs
# no src/ and no TypeScript loader. docker/prisma.config.js loads it from /app.
COPY prisma.config.ts ./
RUN node_modules/.bin/esbuild prisma.config.ts --bundle --platform=node --packages=external \
    --outfile=dist/lib/prisma.config.js

# QEMU reads QEMU_CPU before the first RUN shell starts. On arm64 hosts
# emulating amd64, qemu-x86_64 rejects cortex-a53, so leave QEMU_CPU unset.
FROM node:26.13-alpine AS deps-amd64

FROM node:26.13-alpine AS deps-arm64
# The release builds arm64 dependencies under QEMU, which emulates by default
# its "max" CPU, with the memory copy instructions of FEAT_MOPS. V8 14 (Node 26)
# compiles WebAssembly memory.copy to them when the CPU has them, and under QEMU
# 9.2 and 10.2 the Prisma schema module then returns corrupted JSON: prisma
# generate fails with "Unable to parse JSON". The Cortex-A53 (Raspberry Pi 3),
# the oldest 64-bit core the images support, has no MOPS, and the native module
# checks below then also run on it. Native builds ignore QEMU_CPU and the
# runtime stage does not inherit it.
ENV QEMU_CPU=cortex-a53

# Runtime dependencies only, installed for the target platform: they hold the
# native better-sqlite3 binary and the Prisma schema engine. The first steps
# repeat those of the build stage so BuildKit can reuse matching layers.
# Pruning keeps what `npm ci` installed and built without a second download.
# No --omit=optional: sharp gets its libvips binary from an optional dependency, one
# per platform. The optional peers that only the dev tooling uses are cut below instead.
FROM deps-${TARGETARCH} AS prod-deps
ARG BUILDARCH
ARG TARGETARCH
RUN node -e 'const { BUILDARCH, TARGETARCH, QEMU_CPU } = process.env; \
    console.log({ BUILDARCH, TARGETARCH, arch: process.arch, version: process.version, QEMU_CPU }); \
    const assert = require("node:assert/strict"); \
    assert.equal(process.arch, { amd64: "x64", arm64: "arm64" }[TARGETARCH]); \
    assert.equal(QEMU_CPU, TARGETARCH === "arm64" ? "cortex-a53" : undefined)'
WORKDIR /app
COPY package*.json ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci
RUN npm prune --omit=dev
# The entrypoint and the documented recovery commands need the Prisma CLI
# (migrate deploy, diff, resolve, status) and its schema engine. The CLI also
# brings what only `prisma studio` (a web UI built with React) and `prisma dev`
# (a local Postgres server) use. Whatever the command, it loads at startup the
# data modules of @prisma/studio-core and dist/state.cjs of @prisma/dev, which
# need none of the dependencies cut below. Only Studio imports the MySQL and
# Postgres drivers.
# better-sqlite3 only runs prebuild-install during `npm ci`, to get its binary.
# typescript and magicast (with its Babel parser) are optional peers, installed for
# the dev tooling: nothing in the image loads them.
COPY docker/prune-unused-deps.mjs /tmp/
RUN node /tmp/prune-unused-deps.mjs \
    '@prisma/studio-core:*' \
    @prisma/dev:@electric-sql/pglite \
    @prisma/dev:@electric-sql/pglite-socket \
    @prisma/dev:@electric-sql/pglite-tools \
    @prisma/dev:@prisma/get-platform \
    @prisma/dev:@prisma/query-plan-executor \
    @prisma/dev:@prisma/streams-local \
    @prisma/dev:find-my-way \
    @prisma/dev:foreground-child \
    prisma:mysql2 \
    prisma:postgres \
    better-sqlite3:prebuild-install \
    @prisma/client:typescript \
    i18next:typescript \
    prisma:typescript \
    valibot:typescript \
    c12:magicast
# Files of the kept packages that nothing loads at runtime. Each path is removed
# without -f and the maps are searched first, so the build stops when an update
# renames or drops one of them and this list is stale.
# - @prisma/studio-core/dist/ui: the web interface, served by `prisma studio` only
#   (the CLI imports it from build/studio.js, which no kept command loads);
# - @prisma/studio-core/dist/metafile-*.json: esbuild bundle reports, never read;
# - better-sqlite3/deps: the SQLite sources, compiled only by `npm ci` when no
#   prebuilt binary exists (the binary stays in build/Release);
# - *.map: read only under --enable-source-maps, which neither the entrypoint nor
#   this image sets (NODE_OPTIONS is empty).
RUN set -eu; \
    studio=node_modules/@prisma/studio-core/dist; \
    test -n "$(find node_modules -name '*.map' -print -quit)"; \
    rm -r "$studio/ui" $studio/metafile-*.json node_modules/better-sqlite3/deps; \
    find node_modules -name '*.map' -delete
# Fails the build, on every platform, when a Prisma update makes the CLI load at
# startup a package cut above: otherwise only the first container start would show it.
# Without network, as in a container that cannot reach the registry.
RUN --network=none CHECKPOINT_DISABLE=1 node_modules/.bin/prisma --version
# Fails the build when npm skipped the install script of better-sqlite3 (npm 12
# blocks the scripts missing from allowScripts in package.json): otherwise the
# image builds and only fails at the first database access.
RUN node -e "new (require('better-sqlite3'))(':memory:').close()"
# Same for sharp, whose libvips binary comes in a platform package (@img/sharp-linuxmusl-*):
# encodes a WebP and a JPEG, the formats of the photo copies, so a missing codec fails here too.
RUN node -e "const sharp = require('sharp'); \
    const pixel = () => sharp({ create: { width: 1, height: 1, channels: 3, background: '#000' } }); \
    Promise.all([pixel().webp().toBuffer(), pixel().jpeg().toBuffer()]).catch((error) => { \
      console.error(error); process.exit(1); })"
# Same for the sandbox of Code Mode (MCP server), QuickJS compiled to WebAssembly: no native
# binary, but its .wasm file must be in the image and run on the platform.
RUN node -e "require('quickjs-emscripten-core').newQuickJSWASMModuleFromVariant( \
      require('@jitl/quickjs-wasmfile-release-sync').default).then((quickjs) => { \
      if (quickjs.evalCode('6 * 7') !== 42) throw new Error('QuickJS answered wrong'); }) \
    .catch((error) => { console.error(error); process.exit(1); })"

FROM node:26.13-alpine AS runtime
# tini forwards SIGTERM to the entrypoint, then to Node once the entrypoint has exec'd it
RUN apk add --no-cache tini
ENV NODE_ENV=production
# Keeps the startup logs to the entrypoint, migrations and API lines. The
# entrypoint runs the Prisma CLI through npx at each start: without these, npx
# prints an npm update notice (the node user's npm cache is new), and the CLI
# calls checkpoint.prisma.io (telemetry) and may print a Prisma update box.
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
  CHECKPOINT_DISABLE=1
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY docker/prisma.config.js ./
COPY prisma ./prisma
COPY docker-entrypoint.sh ./
# The executable bit can be lost on checkouts that do not keep file modes.
# The code stays owned by root: the node user only writes to the two data folders.
RUN chmod +x docker-entrypoint.sh \
  && mkdir -p /app/data /app/uploads \
  && chown node:node /app/data /app/uploads

# Release notes, whose front matter the in-app upgrade guide reads. They sit
# outside this build context (./backend): the build gets docs/releases as the
# named context "releases" (docker-compose.yml, ci.yml, release.yml). A plain
# `docker build ./backend` needs --build-context releases=./docs/releases.
COPY --from=releases . ./releases

# Compiled code runs from /app/dist, so the default paths would miss the volume and the notes
ENV UPLOAD_DIR=/app/uploads \
  RELEASES_DIR=/app/releases

USER node

EXPOSE 3001

# Version of the running backend, read by the application. The release workflow
# passes the tag version (e.g. 1.12.0 or 1.12.0-rc.1); local and other builds
# keep "dev". Declared last so a new version only rebuilds this layer.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

# Checks that the data folders are writable, backs up the database, applies the
# Prisma migrations, seeds, then runs Node. A command given to `docker run`
# replaces those steps.
ENTRYPOINT ["/sbin/tini", "--", "/app/docker-entrypoint.sh"]
