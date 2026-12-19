# Ahead-of-time compiled backend (Bun)

Status: **in evaluation** (#3015). The default backend image still runs
`node dist/main.js`. The compiled image is opt-in and nothing deploys it by
default.

## What it is

[Bun 1.5](https://bun.com/blog/bun-v1.5) can compile a TypeScript program into
one native executable (`bun compile`, short for `bun build --compile --aot`).
For the backend, that means:

- faster start;
- less memory;
- on our routes, more requests per second than Node.

Bun's own Express benchmark showed lower throughput once warm, but our
measurements didn't.

Local spike, 4-core Linux, near-empty database. These are not Cloud Run
numbers:

| | Node | Bun (JIT) | Bun (compiled) |
|---|---|---|---|
| Ready to serve | ~3.0 s | ~2.8 s | ~0.45 s |
| Memory after start | ~500 MB | ~460 MB | ~300 MB |
| `GET /catalog/published`, 16 concurrent | ~505 req/s | ~660 req/s | ~875–1,100 req/s |

The Remix time-stretch (Signalsmith WASM, in a worker) gives byte-identical
output under Node and the compiled build. Full results are on #3015.

## Building it

```bash
cd backend
npm run build:aot          # needs bun >= 1.5 on PATH; writes dist-aot/resonate-backend
docker build --target aot --build-arg BUILD_AOT=true -t resonate-backend:aot .   # the image
```

The Docker `aot-build` stage downloads a pinned Bun release and checks its
SHA-256. It only does so with `BUILD_AOT=true`. Otherwise it does nothing, so
the default image never fetches Bun, even on a builder without BuildKit (those
run every stage). To upgrade Bun, change `BUN_VERSION` and `BUN_SHA256` together, using
the release's `SHASUMS256.txt`.

The `aot` image is the normal runtime image plus `/app/resonate-backend`.
Node, `node_modules` and `dist/` stay in it, so these still work:

- `prisma migrate deploy` at start;
- one-off `node dist/scripts/...` jobs.

## Rules for code that must compile

`bun compile` resolves every module at build time. Code that loads modules or
code at run time behaves differently. The `Backend AOT Image Smoke` workflow
builds and boots the compiled image when the image, its dependencies or the
tracing code change.

- **No load-time patching.** Hooks that wrap modules as `require()` loads them
  (OpenTelemetry auto-instrumentation, `require-in-the-middle`) record nothing.
  Use explicit hooks: Express middleware or diagnostics channels (see
  [request tracing](../operations/request_tracing.md)). Bun 1.5 publishes the
  same `undici:*` and `http.client.*` diagnostics channels as Node, including
  in a compiled binary. The spike checked this: the undici instrumentation's
  client spans and `traceparent` work in the executable.
- **Constant module names.** Write `require("pkg/subpath")` or `import`, never
  a path built from `process.cwd()` or a variable. A computed path is missing
  from the executable and throws `MODULE_NOT_FOUND`.
- **Workers start from `__filename`.** Start worker threads with
  `new Worker(__filename, ...)`. The ts-node bootstrap (`eval: true`) is only
  for Node running `.ts` sources (Jest, ts-node), never under Bun.
- **Dependencies that hide a `require`.** `@lighthouse-web3/kavach` calls
  `eval("require")("bls-eth-wasm")`. `build:aot` passes
  `node_modules/bls-eth-wasm/src/index.js` as an extra entry point so the
  executable contains it. Add any similar package the same way.
- **Files read at run time** (assets, fixtures) are not embedded. The runtime
  image copies them to `/app`, where the code already looks for them.
- **Same platform.** AOT does not cross-compile. Build on linux x64 for the
  linux x64 service.
- **No debugger.** Breakpoints don't work in the executable. Debug with the
  Node image.

## Remaining work

The deployment comparison on staging is tracked in resonate-iac#369. The
decision to switch the default image waits on those numbers.
