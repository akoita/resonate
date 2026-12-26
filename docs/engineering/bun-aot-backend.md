# Bun and AOT for the backend

**Bun is the default backend runtime and compiler. Node is the fallback**
(#3015). Local development runs on Bun, and a production-style build is a Bun
ahead-of-time (AOT) compiled executable. Every command still has a Node
equivalent, and the code must keep working on both.

Deployed images: the release pipeline (Publish Deployable Images) builds the
compiled `aot` target for the backend. To fall back to the Node image, set the
repository variable `BACKEND_IMAGE_TARGET=node`; the next release then builds
the default target. The deployed comparison that led to this is on #3015 and
in resonate-iac#369. Compiled, the backend started about 2.4 times faster and
used about 16% less memory, with the same request latency.

## Commands

Run these in `backend/`. Bun 1.5 or later must be on `PATH`. Install it from
[bun.com/docs/installation](https://bun.com/docs/installation); on Windows,
use WSL.

| Task | Bun (default) | Node (fallback) |
|---|---|---|
| Dev server, restarts on change | `npm run start:dev` (`make backend-dev`) | `npm run start:dev:node` (`make backend-dev-node`) |
| Build | `npm run build:aot` → `dist-aot/resonate-backend` | `npm run build` → `dist/` |
| Run the build | `npm start` | `npm run start:node` |
| Docker image | `docker build --target aot --build-arg BUILD_AOT=true .` | `docker build .` |
| Type check | `npm run lint` (same for both) | |
| Tests | `npm test` (Jest on Node) | |

Notes:

- `npm run start:dev` runs `bun --watch src/main.ts`. Bun reads the
  TypeScript sources directly, so there is no build step.
- `build:aot` takes about 25 s and type-checks the whole program. A type error
  fails the build.
- Tests stay on Jest and Node. Moving them to `bun test` is optional work on
  #3015.

## Why

[Bun 1.5](https://bun.com/blog/bun-v1.5) compiles a TypeScript program into
one native executable (`bun compile`, short for `bun build --compile --aot`).

Local spike, 4-core Linux, near-empty database. These are not Cloud Run
numbers:

| | Node | Bun (JIT) | Bun (compiled) |
|---|---|---|---|
| Ready to serve | ~3.0 s | ~2.8 s | ~0.45 s |
| Memory after start | ~500 MB | ~460 MB | ~300 MB |
| `GET /catalog/published`, 16 concurrent | ~505 req/s | ~660 req/s | ~875–1,100 req/s |

The Remix time-stretch (Signalsmith WASM, in a worker) gives byte-identical
output under Node and the compiled build. Full results are on #3015.

## The Docker image

The `aot-build` stage downloads a pinned Bun release and checks its SHA-256.
It only does so with `BUILD_AOT=true`. Otherwise it only
writes a placeholder that exits 1, so the default image never fetches Bun. The
release's Cloud Build runs without BuildKit and so runs every stage: each stage
must build without `BUILD_AOT`. Backend Image Smoke checks this. To upgrade Bun, change `BUN_VERSION` and `BUN_SHA256` together,
using the release's `SHASUMS256.txt`.

The `aot` image is the normal runtime image plus `/app/resonate-backend`.
Node, `node_modules` and `dist/` stay in it, so these still work:

- `prisma migrate deploy` at start;
- one-off `node dist/scripts/...` jobs.

## Rules for backend code

The code must run in three ways:

- Bun from source;
- the compiled executable;
- Node.

`npm run lint` and the `Backend AOT Image Smoke` workflow enforce the main
rules.

- **Type-only imports carry `type`.** Write `import { type Foo, Bar } from "..."`
  when `Foo` is only a type. Bun strips types one file at a time. With
  `emitDecoratorMetadata`, an unmarked type in a decorated constructor becomes
  a runtime reference that fails to load ("Export named 'Foo' not found").
  `npm run lint` (`scripts/typecheck.mjs`) fails on unmarked ones, and
  `isolatedModules` is on.
- **No load-time patching.** Hooks that wrap modules as `require()` loads them
  (OpenTelemetry auto-instrumentation, `require-in-the-middle`) record nothing
  in the executable. Use explicit hooks: Express middleware or diagnostics
  channels (see [request tracing](../operations/request_tracing.md)). Bun 1.5
  publishes the same `undici:*` and `http.client.*` channels as Node, also in
  the executable.
- **Constant module names.** Write `require("pkg/subpath")` or `import`, never
  a path built from `process.cwd()` or a variable. A computed path is missing
  from the executable and throws `MODULE_NOT_FOUND`.
- **Workers start from `__filename`.** Start worker threads with
  `new Worker(__filename, ...)`. The ts-node bootstrap (`eval: true`) is only
  for Node running `.ts` sources (Jest, ts-node), never under Bun.
- **Dependencies that hide a `require`.** A package that calls
  `eval("require")("some-package")` hides that module from the compiler. Pass
  the hidden module's entry file to `bun compile` as an extra entry point in
  `build:aot` so the executable contains it. No current dependency needs this.
- **Files read at run time** (assets, fixtures) are not embedded. The runtime
  image copies them to `/app`, where the code already looks for them.
- **Same platform.** AOT does not cross-compile. Build on linux x64 for the
  linux x64 service.
- **No debugger in the executable.** Breakpoints don't work there. Debug with
  `npm run start:dev` or the Node fallback.

## Remaining work

- Watch the first compiled releases, including worker mode
  (`BACKEND_RUNTIME_MODE=worker`): resonate-iac#369.
- Optional `bun test` and `bun check` trials: #3015.
