# Demucs GPU Worker

AI-powered audio stem separation worker using Facebook's [Demucs](https://github.com/facebookresearch/demucs) model.

This directory is the source of truth for the Demucs worker image used in local development.
You should be able to build, run, inspect, rebuild, and troubleshoot the worker from this repo
without switching to `resonate-iac`.

## Overview

This worker separates audio files into 6 stems:

- **vocals** - Lead and backing vocals
- **drums** - Drum kit and percussion
- **bass** - Bass instruments
- **guitar** - Electric and acoustic guitars
- **piano** - Piano and keyboard instruments
- **other** - Everything else (synths, strings, etc.)

## Processing Modes

The worker supports two processing modes, controlled by `PROCESSING_MODE`:

| Mode     | Description                                                   | Use Case                          |
| -------- | ------------------------------------------------------------- | --------------------------------- |
| `http`        | Legacy HTTP endpoint — backend sends file, waits for response       | Simple local dev without Pub/Sub  |
| `pubsub`      | Long-running Pub/Sub pull worker                                    | Local dev (emulator)              |
| `pubsub-once` | Pull exactly one Pub/Sub message, process it, then exit             | Cloud Run Job / on-demand GPU     |

In **pubsub** and **pubsub-once** modes, the worker:

1. Reads a job from the `stem-separate-worker` subscription
2. Downloads audio from GCS or the backend HTTP URI in the message
3. Runs Demucs separation + ffmpeg compression
4. Uploads stems to GCS (or local `/outputs` volume)
5. Publishes results to `stem-results` topic
6. POSTs real-time progress callbacks to `{callbackUrl}/ingestion/progress/{releaseId}/{trackId}`

Replacement jobs may include an `audioRevision` UUID. The worker echoes it in progress,
fingerprint, and result payloads, and stores that attempt under its own output directory.
Jobs without the token keep the legacy output paths.

Cloud deployments should prefer `pubsub-once` on a Cloud Run Job. The backend
publishes the Pub/Sub message and then starts one job execution, so GPU capacity
exists only while a track is being separated.

> **Local dev:** Run `make dev-up` from the repo root to start Postgres, Redis, and the Pub/Sub
> emulator defined in [`docker/docker-compose.local.yml`](../../docker/docker-compose.local.yml).
> Then run the Demucs worker container directly from this repo using the commands below.

## Quick Start

If you just want the normal repo-local worker flow, from the repo root:

```bash
make dev-up
make worker-up
make worker-health
```

`make worker-up` auto-builds the CPU image if it does not exist yet.
Use the manual Docker commands below when you want finer control over image builds,
GPU mode, or direct container debugging.

### 1. Start local dependencies

From the repo root:

```bash
make dev-up
```

This starts:

- Postgres on `localhost:5432`
- Redis on `localhost:6379`
- Pub/Sub emulator on `localhost:8085`

`make dev-up` already calls `make pubsub-init` internally, so you normally do not need to run it
separately. Use `make pubsub-init` by itself only as a recovery step if the Pub/Sub emulator was
reset and lost the `stem-separate` / `stem-results` topics or subscriptions.

### 2. Backend env for Pub/Sub mode

The backend publishes jobs to the worker through Pub/Sub in local dev. Make sure
`backend/.env` includes:

```bash
PUBSUB_EMULATOR_HOST=localhost:8085
GCP_PROJECT_ID=resonate-local
STEM_PROCESSING_MODE=pubsub
DEMUCS_WORKER_URL=http://localhost:8000
```

Notes:

- `DEMUCS_WORKER_URL` is only used in legacy `sync` HTTP mode, but keeping it set is harmless.
- In pubsub mode, the backend-side worker integration already falls back to
  `http://host.docker.internal:3000` when `BACKEND_URL` is unset.
- That fallback is usually better for local dev than setting `BACKEND_URL` globally in
  `backend/.env`, because `BACKEND_URL` is also used in browser-facing URL generation.

### 3. Build the worker image locally

From the repo root, build the CPU image:

```bash
docker build \
  -f workers/demucs/Dockerfile \
  -t resonate-demucs:cpu \
  workers/demucs
```

For the GPU image:

```bash
docker build \
  -f workers/demucs/Dockerfile.gpu \
  -t resonate-demucs:gpu \
  workers/demucs
```

### Dependency lock maintenance

The CPU and GPU images intentionally use different reviewed inputs and locks:

- `requirements-cpu.in` / `requirements-cpu.lock` target the digest-pinned
  Python 3.10 CPU image and contain checksum-bound CPU-only Torch wheels.
- `requirements-gpu.in` / `requirements-gpu.lock` target the CUDA 12.1 image.
  `constraints-gpu.txt` keeps its preinstalled Torch 2.1.0, torchaudio 2.1.0,
  and torchvision 0.16.0 ABI; those packages are excluded from the compiled
  GPU graph. `soundfile` is an explicit GPU input.
- `requirements-test.in` / `requirements-test.lock` are the minimal Python
  3.12/Linux graph for `test_main.py`; CI must not install floating FastAPI or
  httpx releases directly.
- `requirements-build.in` / `requirements-build.lock` pin Hatchling and its
  build-time graph. Both images install this lock first and disable PEP 517
  build isolation, preventing an untracked backend download while preparing
  the Demucs archive.
- Both runtime images install the complete compiled lock with `--no-deps`.
  Dependency resolution belongs to `uv pip compile`; image builds consume only
  the reviewed, hash-bound closure and cannot re-resolve optional transitive
  dependencies after a new release appears on an index.

The Demucs source archive is commit-addressed and independently SHA-256
verified before its checksum is placed in either input. Refresh both locks
with `uv 0.11.24`:

```bash
cd workers/demucs
uv pip compile requirements-build.in \
  --python-version 3.10 --python-platform x86_64-manylinux_2_31 \
  --generate-hashes --no-emit-index-url \
  --output-file requirements-build.lock \
  --custom-compile-command 'uv pip compile requirements-build.in --python-version 3.10 --python-platform x86_64-manylinux_2_31 --generate-hashes --no-emit-index-url --output-file requirements-build.lock'
uv pip compile requirements-cpu.in \
  --python-version 3.10 --python-platform x86_64-manylinux_2_40 \
  --generate-hashes --no-emit-index-url \
  --output-file requirements-cpu.lock \
  --custom-compile-command 'uv pip compile requirements-cpu.in --python-version 3.10 --python-platform x86_64-manylinux_2_40 --generate-hashes --no-emit-index-url --output-file requirements-cpu.lock'
uv pip compile requirements-gpu.in \
  --python-version 3.10 --python-platform x86_64-manylinux_2_31 \
  --constraints constraints-gpu.txt --excludes constraints-gpu.txt \
  --generate-hashes --no-emit-index-url \
  --output-file requirements-gpu.lock \
  --custom-compile-command 'uv pip compile requirements-gpu.in --python-version 3.10 --python-platform x86_64-manylinux_2_31 --constraints constraints-gpu.txt --excludes constraints-gpu.txt --generate-hashes --no-emit-index-url --output-file requirements-gpu.lock'
uv pip compile requirements-test.in \
  --python-version 3.12 --python-platform x86_64-manylinux_2_39 \
  --generate-hashes --no-emit-index-url \
  --output-file requirements-test.lock \
  --custom-compile-command 'uv pip compile requirements-test.in --python-version 3.12 --python-platform x86_64-manylinux_2_39 --generate-hashes --no-emit-index-url --output-file requirements-test.lock'
```

The CPU base uses glibc 2.41, while this uv release exposes target names only
through manylinux 2.40. The lock is therefore cross-resolved at the newest
available compatible target and must be install-tested in the exact
digest-pinned base. Independently download and hash both direct PyTorch wheels
when refreshing their URL fragments; do not rely on version text alone.

```bash
docker build --build-arg CACHE_MODEL=0 -t resonate-demucs:cpu-lock -f workers/demucs/Dockerfile workers/demucs
docker build --build-arg CACHE_MODEL=0 -t resonate-demucs:gpu-lock -f workers/demucs/Dockerfile.gpu workers/demucs
python scripts/check-python-worker-locks.py
```

The CI unit-test install command, run from `workers/demucs`, is:

```bash
python -m pip install --require-hashes -r requirements-test.lock
```

To force a clean rebuild when you suspect a stale or invalid image:

```bash
docker build --no-cache \
  -f workers/demucs/Dockerfile \
  -t resonate-demucs:cpu \
  workers/demucs
```

### 4. Run the worker locally

The worker is not part of `docker/docker-compose.local.yml`, so run it explicitly.

#### CPU mode

```bash
docker run --rm -d \
  --name resonate-demucs-local \
  -p 8000:8000 \
  --add-host=host.docker.internal:host-gateway \
  -e PROCESSING_MODE=pubsub \
  -e STORAGE_MODE=local \
  -e OUTPUT_DIR=/outputs \
  -e GCP_PROJECT_ID=resonate-local \
  -e PUBSUB_EMULATOR_HOST=host.docker.internal:8085 \
  -e PUBSUB_SUBSCRIPTION=stem-separate-worker \
  -e PUBSUB_RESULTS_TOPIC=stem-results \
  -e DEMUCS_DEVICE=auto \
  -e TORCHAUDIO_USE_BACKEND_DISPATCHER=1 \
  -v "$(pwd)/backend/uploads/stems:/outputs" \
  resonate-demucs:cpu
```

#### GPU mode

```bash
docker run --rm -d \
  --name resonate-demucs-local \
  --gpus all \
  -p 8000:8000 \
  --add-host=host.docker.internal:host-gateway \
  -e PROCESSING_MODE=pubsub \
  -e STORAGE_MODE=local \
  -e OUTPUT_DIR=/outputs \
  -e GCP_PROJECT_ID=resonate-local \
  -e PUBSUB_EMULATOR_HOST=host.docker.internal:8085 \
  -e PUBSUB_SUBSCRIPTION=stem-separate-worker \
  -e PUBSUB_RESULTS_TOPIC=stem-results \
  -e DEMUCS_DEVICE=auto \
  -e NVIDIA_VISIBLE_DEVICES=all \
  -e NVIDIA_DRIVER_CAPABILITIES=compute,utility \
  -e TORCHAUDIO_USE_BACKEND_DISPATCHER=1 \
  -v "$(pwd)/backend/uploads/stems:/outputs" \
  resonate-demucs:gpu
```

`DEMUCS_DEVICE` defaults to `auto`. In auto mode, the worker tries CUDA first when available and
retries once on CPU for GPU runtime failures such as `cuFFT`/CUDA/cuDNN errors. Set
`DEMUCS_DEVICE=cpu` to bypass CUDA entirely when a staging GPU node is unhealthy.

Separation settings (all optional, read once at startup):

| Variable | Default | Effect |
| --- | --- | --- |
| `SEPARATION_MODEL` | `htdemucs_6s` | `htdemucs_6s` (six stems) or `scnet_large` (vocals, drums, bass, other; needs a GPU) |
| `STEM_OUTPUT_FORMAT` | `mp3` | `mp3` (320 kbps) or `flac` (lossless, 16-bit) |
| `DEMUCS_SHIFTS` | `1` | Passes averaged per track; separation time grows in proportion, so check the job or HTTP time limit first |
| `DEMUCS_OVERLAP` | `0.25` | Overlap between windows; higher is slower |

### 5. Verify the worker

```bash
make worker-health
docker logs -f resonate-demucs-local
```

Expected health response:

```json
{
  "status": "ok",
  "storage_mode": "local",
  "processing_mode": "pubsub",
  "demucs_device": "auto"
}
```

### 6. Optional HTTP smoke test

If you want to verify the image itself before involving Pub/Sub, run the worker in HTTP mode:

```bash
docker rm -f resonate-demucs-local 2>/dev/null || true

docker run --rm -d \
  --name resonate-demucs-local \
  -p 8000:8000 \
  -e PROCESSING_MODE=http \
  -e STORAGE_MODE=local \
  -e OUTPUT_DIR=/outputs \
  -e TORCHAUDIO_USE_BACKEND_DISPATCHER=1 \
  -v "$(pwd)/backend/uploads/stems:/outputs" \
  resonate-demucs:cpu
```

Then send a test file:

```bash
curl -X POST \
  -F "file=@/absolute/path/to/test-audio.mp3" \
  "http://localhost:8000/separate/rel_local_test/trk_local_test"
```

If this succeeds, the image is good and any remaining issue is usually Pub/Sub wiring,
backend callbacks, or stale containers rather than Demucs itself.

**Performance:**
| Hardware | 3-min song | Speedup |
|----------|------------|---------|
| CPU (8 cores) | ~10 min | 1x |
| NVIDIA RTX 3080 | ~45 sec | ~15x |
| NVIDIA RTX A2000 | ~30 sec | ~20x |

## GPU Requirements

1. **NVIDIA GPU** with CUDA 12.1+ support
2. **NVIDIA Container Toolkit** installed and configured

### Install NVIDIA Container Toolkit (Ubuntu/Debian)

```bash
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | \
  sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg

curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | \
  sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' | \
  sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list

sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker
```

### Verify GPU Access

```bash
docker run --rm --gpus all nvidia/cuda:12.1.0-base-ubuntu22.04 nvidia-smi
```

## Configuration

### Environment Variables

| Variable                            | Default                | Description                                        |
| ----------------------------------- | ---------------------- | -------------------------------------------------- |
| `PROCESSING_MODE`                   | `pubsub`               | `http`, `pubsub`, or `pubsub-once`                 |
| `STORAGE_MODE`                      | `local`                | `local` (shared volume) or `gcs` (Cloud Storage)   |
| `GCS_BUCKET`                        |                        | GCS bucket for stem storage (required in gcs mode) |
| `OUTPUT_DIR`                        | `/outputs`             | Directory for generated stems (local mode)         |
| `GCP_PROJECT_ID`                    |                        | GCP project ID (required in pubsub mode)           |
| `PUBSUB_SUBSCRIPTION`               | `stem-separate-worker` | Pub/Sub subscription for job intake                |
| `PUBSUB_RESULTS_TOPIC`              | `stem-results`         | Pub/Sub topic for publishing results               |
| `PUBSUB_JOB_WAIT_SECONDS`           | `60`                   | How long `pubsub-once` waits for a message         |
| `PUBSUB_EMULATOR_HOST`              |                        | Pub/Sub emulator address for local dev             |
| `TORCHAUDIO_USE_BACKEND_DISPATCHER` | `1`                    | Enable torchaudio 2.x backend                      |

### Local Dev Topology

In repo-local development:

- The backend usually runs on the host at `http://localhost:3000`
- The web app usually runs on the host at `http://localhost:3001`
- The Pub/Sub emulator usually runs on the host at `localhost:8085`
- The Demucs worker usually runs in Docker at `http://localhost:8000`
- The worker writes separated MP3s to `/outputs`, which should be mounted to
  `backend/uploads/stems`

That is why the local worker flow relies on both:

- `--add-host=host.docker.internal:host-gateway`
- the backend fallback URL `http://host.docker.internal:3000` used by the Pub/Sub publisher

### Dockerfile.gpu Features

The GPU Dockerfile includes several compatibility fixes:

1. **DEBIAN_FRONTEND=noninteractive** - Prevents interactive prompts during build
2. **soundfile backend** - Provides audio I/O for torchaudio 2.x
3. **patch_demucs.py** - Fixes deprecated `encoding` parameter in `ta.save()`
4. **Model pre-caching** - Downloads htdemucs_6s model during build

## API Endpoints

### POST /separate/{release_id}/{track_id}

Separate audio file into stems (HTTP mode only).

**Request:** Multipart form with audio file
**Optional query:** `audioRevision=<UUID>` identifies a same-track replacement attempt.
The worker validates the UUID, echoes it in the response, and writes stems under
`{release_id}/{track_id}/{audioRevision}/`. Omitting it retains the legacy path.
**Response:**

```json
{
  "status": "success",
  "release_id": "rel_xxx",
  "track_id": "trk_xxx",
  "audioRevision": "550e8400-e29b-41d4-a716-446655440000",
  "stems": {
    "vocals": "rel_xxx/trk_xxx/550e8400-e29b-41d4-a716-446655440000/vocals.mp3",
    "drums": "rel_xxx/trk_xxx/550e8400-e29b-41d4-a716-446655440000/drums.mp3",
    "bass": "rel_xxx/trk_xxx/550e8400-e29b-41d4-a716-446655440000/bass.mp3",
    "guitar": "rel_xxx/trk_xxx/550e8400-e29b-41d4-a716-446655440000/guitar.mp3",
    "piano": "rel_xxx/trk_xxx/550e8400-e29b-41d4-a716-446655440000/piano.mp3",
    "other": "rel_xxx/trk_xxx/550e8400-e29b-41d4-a716-446655440000/other.mp3"
  }
}
```

The `audioRevision` field and revision path segment are omitted when the query parameter is absent.

### GET /health

Health check endpoint. Returns processing mode and storage mode.

## Pub/Sub Message Schema

### Input (stem-separate topic)

```json
{
  "jobId": "sep_rel_xxx_trk_yyy",
  "releaseId": "rel_xxx",
  "artistId": "art_zzz",
  "trackId": "trk_yyy",
  "originalStemUri": "gs://bucket/originals/...",
  "mimeType": "audio/flac",
  "audioRevision": "550e8400-e29b-41d4-a716-446655440000",
  "originalStemMeta": {
    "mimeType": "audio/flac",
    "storageProvider": "gcs"
  }
}
```

`audioRevision` is optional and must be a UUID when present. The worker includes it in
progress and fingerprint callback JSON, then echoes it on completed, quarantined, and
failed results. The original stem metadata, including `mimeType`, is passed through to
the result. Tokenized local outputs use `{releaseId}/{trackId}/{audioRevision}/`; GCS
outputs use `stems/{releaseId}/{trackId}/{audioRevision}/`. Tokenless jobs keep the
existing paths.

### Output (stem-results topic)

```json
{
  "jobId": "sep_rel_xxx_trk_yyy",
  "releaseId": "rel_xxx",
  "trackId": "trk_yyy",
  "audioRevision": "550e8400-e29b-41d4-a716-446655440000",
  "status": "completed",
  "stems": {
    "vocals": "https://storage.googleapis.com/bucket/stems/.../vocals.mp3",
    "drums": "https://storage.googleapis.com/bucket/stems/.../drums.mp3"
  }
}
```

### Analysis-only message (audio-feature backfill)

The same `stem-separate` topic also carries analysis-only messages, so the audio-feature
backfill works in `pubsub` and `pubsub-once` (Cloud Run Job) modes as well as through
`POST /analyze`. The worker downloads each stem, runs feature extraction (no separation,
no fingerprinting) and publishes one result for the whole batch.

Input (`kind: "analyze"`, 1 to 50 stems; `stemId` must match `[A-Za-z0-9_-]{1,128}`,
`mimeType` is optional and defaults to `audio/mpeg`):

```json
{
  "kind": "analyze",
  "jobId": "analyze_1700000000000_ab12cd34",
  "stems": [
    { "stemId": "stem_123", "uri": "https://storage.googleapis.com/bucket/obj", "mimeType": "audio/mpeg" }
  ]
}
```

Output (`stem-results` topic, attributes `jobId` and `kind=analysis`). A stem that cannot
be downloaded or analyzed gets `features: null` and a short `error` (at most 300
characters) without failing the batch:

```json
{
  "kind": "analysis",
  "jobId": "analyze_1700000000000_ab12cd34",
  "status": "completed",
  "results": [
    { "stemId": "stem_123", "features": { "...": "..." } },
    { "stemId": "stem_456", "features": null, "error": "Could not decode audio" }
  ]
}
```

A malformed message (empty or oversized `stems`, unsafe `stemId`, missing `uri`) publishes
`{"kind": "analysis", "jobId": "...", "status": "failed", "error": "..."}` instead.

## Troubleshooting

### Track stuck at "Separating..."

If the UI stays on "Separating..." and no stems appear, walk through this checklist:

1. Confirm the worker is healthy:

   ```bash
   make worker-health
   ```

2. Confirm the worker is actually running the expected local image:

   ```bash
   docker ps --filter name=resonate-demucs-local
   docker images | grep resonate-demucs
   docker inspect resonate-demucs-local --format '{{.Config.Image}}'
   ```

3. Check worker logs for Pub/Sub startup and job consumption:

   ```bash
   docker logs --tail=200 resonate-demucs-local
   ```

   You want to see log lines similar to:

   - `[PubSub] Starting consumer thread`
   - `[PubSub] Consumer listening`
   - `[PubSub] Received message: jobId=...`

4. Recreate Pub/Sub topics/subscriptions if the emulator state was reset:

   ```bash
   make pubsub-init
   ```

5. If the image may be stale, fully rebuild and restart it:

   ```bash
   docker rm -f resonate-demucs-local 2>/dev/null || true
   docker rmi resonate-demucs:cpu 2>/dev/null || true

   docker build --no-cache \
     -f workers/demucs/Dockerfile \
     -t resonate-demucs:cpu \
     workers/demucs
   ```

This is the most common root cause of the recurring "invalid worker image" problem:
the backend and emulator are healthy, but the worker container is either not running,
running an old image, or missing a dependency baked into a newer Docker layer.

### "No module named 'google'"

The PubSub consumer fails with `No module named 'google'` when the Docker image was built
from a cached layer that predates the addition of `google-cloud-pubsub` to `requirements.txt`.

**Symptoms:**

- Worker logs show: `[PubSub] Consumer failed (attempt N/30): No module named 'google'`
- Tracks stuck at "Separating..." with no progress percentage
- Health check still returns OK (the HTTP server runs fine, only the PubSub thread fails)

**Quick fix** (hotfix into the running container):

```bash
docker exec resonate-demucs-local pip install google-cloud-pubsub
docker restart resonate-demucs-local
```

**Permanent fix** (rebuild the image from this repo so deps are baked in):

```bash
docker rm -f resonate-demucs-local 2>/dev/null || true
docker build --no-cache \
  -f workers/demucs/Dockerfile \
  -t resonate-demucs:cpu \
  workers/demucs
```

> **Why this happens:** Docker caches the `pip install -r requirements.txt` layer by
> content hash. If `requirements.txt` was modified but the image was built before that
> change, the old cached layer (without the new package) is reused. Force a no-cache
> rebuild locally to refresh the image.

### "No audio I/O backend is available"

The soundfile package is required for torchaudio 2.x. Rebuild the container:

```bash
docker rm -f resonate-demucs-local 2>/dev/null || true
docker build --no-cache \
  -f workers/demucs/Dockerfile \
  -t resonate-demucs:cpu \
  workers/demucs
```

### "got an unexpected keyword argument 'encoding'"

The patch_demucs.py script fixes this. If you see this error, rebuild the container.

### GPU not detected

1. Verify NVIDIA drivers: `nvidia-smi`
2. Verify container toolkit: `docker run --rm --gpus all nvidia/cuda:12.1.0-base-ubuntu22.04 nvidia-smi`
3. Re-run the worker with `--gpus all`
4. Confirm you built `workers/demucs/Dockerfile.gpu`, not the CPU Dockerfile

### `CUFFT_INTERNAL_ERROR` or other CUDA runtime failures

The worker now retries the same job once on CPU when the first Demucs attempt
fails with a GPU runtime error such as `CUFFT_INTERNAL_ERROR`. That keeps uploads
working even when the Cloud Run GPU runtime is unstable, while still preferring
GPU acceleration when it is healthy.

### Reset local worker state

When in doubt, this sequence gives you a clean local worker:

```bash
docker rm -f resonate-demucs-local 2>/dev/null || true
docker rmi resonate-demucs:cpu resonate-demucs:gpu 2>/dev/null || true
make dev-up
make pubsub-init
docker build --no-cache -f workers/demucs/Dockerfile -t resonate-demucs:cpu workers/demucs
```

### Build stuck during apt-get

The `DEBIAN_FRONTEND=noninteractive` env var should prevent this. If stuck, cancel and rebuild.

## Files

| File               | Description                                        |
| ------------------ | -------------------------------------------------- |
| `Dockerfile`       | CPU-only build                                     |
| `Dockerfile.gpu`   | GPU-enabled build with CUDA 12.1                   |
| `main.py`          | FastAPI + Pub/Sub consumer with progress reporting |
| `scnet_separate.py` | Runs SCNet-large when `SEPARATION_MODEL=scnet_large` |
| `scnet/` | SCNet model code, vendored unmodified (MIT, see `scnet/LICENSE`) |
| `separation_quality.py` | How cleanly a track was split, stored per stem |
| `tools/score_separation.py` | Scores separations against known parts (dev tool) |
| `patch_demucs.py`  | Fixes torchaudio 2.x compatibility                 |
| `requirements-cpu.in` / `requirements-cpu.lock` | CPU input and hashed graph |
| `requirements-gpu.in` / `requirements-gpu.lock` | GPU input and hashed graph |
| `requirements-test.in` / `requirements-test.lock` | Python 3.12 CI test graph |
| `requirements-build.in` / `requirements-build.lock` | Hashed PEP 517 backend graph |
| `constraints-gpu.txt` | Base-provided CUDA/Torch ABI constraints        |
