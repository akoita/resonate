from fastapi import FastAPI, UploadFile, File, HTTPException, Query
import os
import sys
import shutil
import asyncio
import subprocess
import hashlib
import re
from pathlib import Path
import tempfile
import logging
import httpx
import json
import threading
import time
from typing import Optional, Tuple
from concurrent.futures import ThreadPoolExecutor

from audio_features import extract_stem_features
from separation_quality import measure_separation

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Resonate Demucs Worker")

# Processing mode: 'http' (Phase 1 legacy) or 'pubsub' (Phase 2 event-driven)
PROCESSING_MODE = os.getenv("PROCESSING_MODE", "pubsub")

# Storage mode: 'local' (shared volume) or 'gcs' (Google Cloud Storage)
STORAGE_MODE = os.getenv("STORAGE_MODE", "local")
GCS_BUCKET = os.getenv("GCS_BUCKET", "")

# Local output directory (used when STORAGE_MODE=local)
OUTPUT_BASE_DIR = Path(os.getenv("OUTPUT_DIR", "/outputs"))
OUTPUT_BASE_DIR.mkdir(parents=True, exist_ok=True)

# Pub/Sub config
PUBSUB_PROJECT = os.getenv("GCP_PROJECT_ID", "")
SUBSCRIPTION_NAME = os.getenv("PUBSUB_SUBSCRIPTION", "stem-separate-worker")
RESULTS_TOPIC = os.getenv("PUBSUB_RESULTS_TOPIC", "stem-results")
DEMUCS_MODEL = "htdemucs_6s"
DEMUCS_DEVICE = os.getenv("DEMUCS_DEVICE", "auto").strip().lower()

# Models the worker can separate with: the name recorded on every stem (backend
# `Stem.separationModel`) and the stems each one produces.
SEPARATION_MODELS = {
    DEMUCS_MODEL: ("demucs-htdemucs-6s", ("vocals", "drums", "bass", "other", "piano", "guitar")),
    "scnet_large": ("scnet-large", ("vocals", "drums", "bass", "other")),
}


def separation_model(raw: Optional[str] = None) -> str:
    """Model that separates tracks: `htdemucs_6s` (default) or `scnet_large`."""
    raw = os.getenv("SEPARATION_MODEL", "") if raw is None else raw
    model = raw.strip().lower().replace("-", "_") or DEMUCS_MODEL
    if model not in SEPARATION_MODELS:
        raise ValueError("SEPARATION_MODEL must be htdemucs_6s or scnet_large")
    return model

def demucs_shifts(raw: Optional[str] = None) -> int:
    """Prediction passes averaged per track (1 = one pass). GPU time grows with it."""
    raw = os.getenv("DEMUCS_SHIFTS", "") if raw is None else raw
    if not raw.strip():
        return 1
    try:
        shifts = int(raw)
    except ValueError:
        shifts = 0
    if not 1 <= shifts <= 5:
        raise ValueError("DEMUCS_SHIFTS must be a whole number from 1 to 5")
    return shifts


def demucs_overlap(raw: Optional[str] = None) -> float:
    """Overlap between the windows Demucs works on, as a fraction."""
    raw = os.getenv("DEMUCS_OVERLAP", "") if raw is None else raw
    if not raw.strip():
        return 0.25
    try:
        overlap = float(raw)
    except ValueError:
        overlap = -1.0
    if not 0 <= overlap <= 0.9:
        raise ValueError("DEMUCS_OVERLAP must be a number from 0 to 0.9")
    return overlap


def stem_output_format(raw: Optional[str] = None) -> str:
    """Format stems are stored in: `mp3` (320 kbps) or `flac` (lossless, 16-bit)."""
    raw = os.getenv("STEM_OUTPUT_FORMAT", "") if raw is None else raw
    output_format = raw.strip().lower() or "mp3"
    if output_format not in STEM_ENCODERS:
        raise ValueError("STEM_OUTPUT_FORMAT must be mp3 or flac")
    return output_format


# ffmpeg output options and Content-Type per stem format. 16-bit FLAC with
# dither: the separation error is far above the 16-bit noise floor, and 24-bit
# files would mostly store that error.
STEM_ENCODERS = {
    "mp3": (["-b:a", "320k"], "audio/mpeg"),
    "flac": (
        ["-af", "aresample=osf=s16:dither_method=triangular", "-c:a", "flac"],
        "audio/flac",
    ),
}

# Read once at startup so a wrong value stops the worker, not a track.
SEPARATION_MODEL = separation_model()
SEPARATION_MODEL_ID, SEPARATION_STEMS = SEPARATION_MODELS[SEPARATION_MODEL]
DEMUCS_SHIFTS = demucs_shifts()
DEMUCS_OVERLAP = demucs_overlap()
STEM_OUTPUT_FORMAT = stem_output_format()

# Upload ceiling for /separate and /analyze (#1184 review): librosa/demucs
# load whole files into memory, so an unbounded upload is an OOM lever even
# on a deployment-protected service. 200 MiB covers multi-minute lossless WAVs.
MAX_UPLOAD_BYTES = int(os.getenv("WORKER_MAX_UPLOAD_BYTES", str(200 * 1024 * 1024)))

# Revisions become output path segments. Accept only canonical UUID-shaped
# tokens so message data can never add path separators or traversal segments.
AUDIO_REVISION_PATTERN = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
    re.IGNORECASE,
)
OUTPUT_PATH_SEGMENT_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,128}")
# Max stems per analysis-only Pub/Sub message (#2013 audio-feature backfill).
MAX_ANALYSIS_STEMS = 50
STEM_FILENAME_PATTERN = re.compile(r"(?:vocals|drums|bass|other|piano|guitar)\.(?:mp3|flac)")

# Lazy-loaded GCS client (only imported when needed)
_gcs_client = None


def internal_service_headers() -> dict:
    internal_key = os.getenv("INTERNAL_SERVICE_KEY")
    if not internal_key:
        return {}
    return {"x-internal-service-key": internal_key}


def validate_audio_revision(audio_revision: Optional[str]) -> Optional[str]:
    """Validate the optional replacement token before using it in a path."""
    if audio_revision is None:
        return None
    if not isinstance(audio_revision, str) or not AUDIO_REVISION_PATTERN.fullmatch(audio_revision):
        raise ValueError("audioRevision must be a UUID")
    return audio_revision


def validate_output_path_segment(value: str, name: str) -> str:
    """Reject values that cannot safely be used as one output path segment."""
    if not isinstance(value, str) or not OUTPUT_PATH_SEGMENT_PATTERN.fullmatch(value):
        raise ValueError(f"{name} must be a safe path segment")
    return value


def validate_stem_filename(stem_filename: str) -> str:
    if not isinstance(stem_filename, str) or not STEM_FILENAME_PATTERN.fullmatch(stem_filename):
        raise ValueError("Invalid stem filename")
    return stem_filename


def output_namespace_parts(
    release_id: str,
    track_id: str,
    audio_revision: Optional[str] = None,
) -> tuple[str, ...]:
    """Build track output path segments, retaining legacy paths without a token."""
    release_id = validate_output_path_segment(release_id, "releaseId")
    track_id = validate_output_path_segment(track_id, "trackId")
    validated_revision = validate_audio_revision(audio_revision)
    parts = [release_id, track_id]
    if validated_revision is not None:
        parts.append(validated_revision)
    return tuple(parts)


def local_stem_directory(
    base_dir: Path,
    release_id: str,
    track_id: str,
    audio_revision: Optional[str] = None,
) -> Path:
    return base_dir.joinpath(*output_namespace_parts(release_id, track_id, audio_revision))


def local_stem_uri(
    release_id: str,
    track_id: str,
    stem_filename: str,
    audio_revision: Optional[str] = None,
) -> str:
    stem_filename = validate_stem_filename(stem_filename)
    return str(Path(*output_namespace_parts(release_id, track_id, audio_revision), stem_filename))


def gcs_stem_key(
    release_id: str,
    track_id: str,
    stem_filename: str,
    audio_revision: Optional[str] = None,
) -> str:
    stem_filename = validate_stem_filename(stem_filename)
    return "/".join(("stems", *output_namespace_parts(release_id, track_id, audio_revision), stem_filename))


def add_audio_revision(payload: dict, audio_revision: object) -> dict:
    """Include a string token in a protocol payload without using it as a path."""
    if isinstance(audio_revision, str):
        payload["audioRevision"] = audio_revision
    return payload


def audio_file_extension(mime_type: str) -> str:
    """Choose a harmless local suffix for common source audio MIME types."""
    media_type = (mime_type or "audio/mpeg").split(";", 1)[0].strip().lower()
    return {
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
        "audio/flac": ".flac",
        "audio/x-flac": ".flac",
        "audio/wav": ".wav",
        "audio/x-wav": ".wav",
        "audio/wave": ".wav",
    }.get(media_type, ".wav")


def gpu_available() -> bool:
    """Return True when the runtime can use CUDA."""
    try:
        import torch
    except Exception as exc:
        logger.warning(f"PyTorch import failed, falling back to CPU Demucs: {exc}")
        return False

    try:
        return bool(torch.cuda.is_available())
    except Exception as exc:
        logger.warning(f"CUDA availability check failed, falling back to CPU Demucs: {exc}")
        return False


def demucs_devices_to_try() -> list[str]:
    """Prefer GPU when it is healthy, but always keep CPU as the safe fallback."""
    if DEMUCS_DEVICE == "cpu":
        return ["cpu"]

    if DEMUCS_DEVICE in ("cuda", "gpu"):
        if gpu_available():
            return ["cuda", "cpu"]
        logger.warning("DEMUCS_DEVICE=%s requested, but CUDA is unavailable; using CPU", DEMUCS_DEVICE)
        return ["cpu"]

    if DEMUCS_DEVICE not in ("", "auto"):
        logger.warning("Invalid DEMUCS_DEVICE=%s; expected auto, cpu, or cuda. Using auto.", DEMUCS_DEVICE)

    if gpu_available():
        return ["cuda", "cpu"]
    return ["cpu"]


def separation_devices_to_try() -> list[str]:
    """Devices for the selected model, in order.

    SCNet-large takes several times the length of a track on CPU, past the time
    limits around the worker, so it never falls back to CPU: it runs there only
    when `DEMUCS_DEVICE=cpu` asks for it.
    """
    devices = demucs_devices_to_try()
    if SEPARATION_MODEL != "scnet_large" or DEMUCS_DEVICE == "cpu":
        return devices
    if "cuda" not in devices:
        raise RuntimeError(
            "SEPARATION_MODEL=scnet_large needs a GPU; set DEMUCS_DEVICE=cpu to run it on CPU anyway"
        )
    return ["cuda"]


def should_retry_demucs_on_cpu(device: str, stderr: str) -> bool:
    """Retry once on CPU when a CUDA Demucs attempt fails.

    CUDA failures often surface as low-level cuFFT/cuDNN/cuBLAS errors, but
    Torch and Demucs do not guarantee stable wording across versions. Default
    to a CPU rescue attempt for any CUDA subprocess failure so a transient GPU
    runtime fault does not permanently fail a release.
    """
    return device == "cuda"


def demucs_attempt_env(device: str) -> dict:
    """Build a subprocess environment for a Demucs attempt."""
    env = os.environ.copy()
    if device == "cpu":
        # Make the CPU rescue path independent from a broken CUDA runtime.
        # Demucs receives -d cpu, and hiding CUDA here prevents Torch/audio
        # helpers from touching GPU FFT libraries during model execution.
        env["CUDA_VISIBLE_DEVICES"] = ""
        env["NVIDIA_VISIBLE_DEVICES"] = ""
    return env


def save_upload_capped(upload_file, dest_path: Path) -> None:
    """Stream a multipart upload to disk, aborting past MAX_UPLOAD_BYTES."""
    written = 0
    with open(dest_path, "wb") as buffer:
        while True:
            chunk = upload_file.file.read(1024 * 1024)
            if not chunk:
                break
            written += len(chunk)
            if written > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"Upload exceeds the {MAX_UPLOAD_BYTES} byte limit",
                )
            buffer.write(chunk)


def separation_command(input_path: Path, output_dir: Path, device: str) -> list[str]:
    """Command that writes `<output_dir>/<model>/<input name>/<stem>.wav`."""
    if SEPARATION_MODEL == "scnet_large":
        return [
            sys.executable,
            str(Path(__file__).with_name("scnet_separate.py")),
            "--device", device,
            "--out", str(output_dir),
            str(input_path),
        ]
    return [
        "demucs",
        "-n", DEMUCS_MODEL,
        "-d", device,
        "--shifts", str(DEMUCS_SHIFTS),
        "--overlap", str(DEMUCS_OVERLAP),
        "--out", str(output_dir),
        str(input_path),
    ]


async def run_demucs_attempt(
    input_path: Path,
    temp_dir: str,
    device: str,
    release_id: str,
    track_id: str,
    callback_url: Optional[str] = None,
    audio_revision: Optional[str] = None,
) -> Tuple[int, str, Path]:
    """Run one Demucs attempt on a specific device."""
    release_id = validate_output_path_segment(release_id, "releaseId")
    track_id = validate_output_path_segment(track_id, "trackId")
    audio_revision = validate_audio_revision(audio_revision)
    attempt_output_dir = Path(temp_dir) / f"demucs-{device}"
    attempt_output_dir.mkdir(parents=True, exist_ok=True)
    logger.info(f"Running {SEPARATION_MODEL} on {input_path} with device={device}")
    process = await asyncio.create_subprocess_exec(
        *separation_command(input_path, attempt_output_dir, device),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=demucs_attempt_env(device),
    )

    # Results storage
    stdout_data = []
    stderr_data = []

    async def read_stdout(stream):
        while True:
            line = await stream.readline()
            if not line: break
            stdout_data.append(line.decode())

    async def read_stderr(stream):
        buffer = ""
        last_progress = -1
        while True:
            chunk = await stream.read(256)
            if not chunk: break
            decoded = chunk.decode(errors='ignore')
            stderr_data.append(decoded)
            buffer += decoded

            import re
            matches = re.findall(r'(\d+)%\|', buffer)
            if matches:
                try:
                    percentage = int(matches[-1])
                    if percentage != last_progress:
                        last_progress = percentage
                        logger.info(f"Progress: {percentage}%")
                        if callback_url:
                            try:
                                progress_payload = {"progress": percentage}
                                add_audio_revision(progress_payload, audio_revision)
                                async with httpx.AsyncClient() as client:
                                    await client.post(
                                        f"{callback_url}/ingestion/progress/{release_id}/{track_id}",
                                        json=progress_payload,
                                        headers=internal_service_headers(),
                                    )
                            except Exception as cb_err:
                                logger.debug(f"Failed to send progress callback: {cb_err}")
                except Exception as e:
                    logger.debug(f"Failed to parse progress: {e}")

            if len(buffer) > 1000:
                buffer = buffer[-500:]

    await asyncio.gather(
        read_stdout(process.stdout),
        read_stderr(process.stderr),
        process.wait()
    )

    stderr_str = "".join(stderr_data)
    combined_output = "".join(stdout_data) + stderr_str

    return process.returncode, combined_output, attempt_output_dir


class FingerprintCheckError(RuntimeError):
    """The upload's audio check could not run, so the job must not continue (#3010)."""


def fingerprint_required() -> bool:
    """Audio checks are required unless FINGERPRINT_REQUIRED=false (local development only)."""
    return os.getenv("FINGERPRINT_REQUIRED", "true").strip().lower() != "false"


def generate_fingerprint(audio_path: Path) -> Tuple[float, str, str]:
    """Generate a Chromaprint fingerprint for an audio file.

    Returns (duration, raw_fingerprint, fingerprint_hash).
    The fingerprint_hash is a SHA-256 of the raw fingerprint for fast DB comparison.
    """
    try:
        result = subprocess.run(
            ["fpcalc", "-raw", "-json", str(audio_path)],
            capture_output=True, text=True, timeout=120
        )
        if result.returncode != 0:
            logger.error(f"fpcalc failed: {result.stderr}")
            raise RuntimeError(f"fpcalc failed with exit code {result.returncode}")

        data = json.loads(result.stdout)
        duration = data.get("duration", 0.0)
        raw_fingerprint = ",".join(str(v) for v in data.get("fingerprint", []))
        fingerprint_hash = hashlib.sha256(raw_fingerprint.encode()).hexdigest()

        logger.info(f"Fingerprint generated: duration={duration:.1f}s, hash={fingerprint_hash[:16]}...")
        return duration, raw_fingerprint, fingerprint_hash
    except FileNotFoundError:
        logger.warning("fpcalc not found — skipping fingerprint generation")
        return 0.0, "", ""
    except subprocess.TimeoutExpired:
        logger.warning("fpcalc timed out — skipping fingerprint generation")
        return 0.0, "", ""


async def submit_fingerprint(callback_url: str, release_id: str, track_id: str,
                              duration: float, fingerprint: str, fingerprint_hash: str,
                              audio_revision: Optional[str] = None) -> dict:
    """Submit fingerprint to the backend and check for duplicate/quarantine."""
    audio_revision = validate_audio_revision(audio_revision)
    url = f"{callback_url}/ingestion/fingerprint/{release_id}/{track_id}"
    payload = {
        "duration": duration,
        "fingerprint": fingerprint,
        "fingerprintHash": fingerprint_hash,
    }
    add_audio_revision(payload, audio_revision)
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(url, json=payload, headers=internal_service_headers())
            if response.status_code == 200 or response.status_code == 201:
                return response.json()
            raise FingerprintCheckError(
                f"Fingerprint submission returned {response.status_code}"
            )
    except FingerprintCheckError:
        raise
    except Exception as e:
        # Fail closed (#3010): an upload whose audio could not be checked is
        # not separated or published. The job fails and can be retried.
        raise FingerprintCheckError(f"Failed to submit fingerprint: {e}") from e


def get_gcs_client():
    global _gcs_client
    if _gcs_client is None:
        from google.cloud import storage
        _gcs_client = storage.Client()
    return _gcs_client


def ensure_output_base_dir() -> None:
    """Recreate the local output directory if it was removed after startup."""
    if STORAGE_MODE == "local":
        OUTPUT_BASE_DIR.mkdir(parents=True, exist_ok=True)


def upload_to_gcs(local_path: Path, gcs_key: str, content_type: str = "audio/mpeg") -> str:
    """Upload a file to GCS and return its HTTPS address.

    The address is not public: the bucket may refuse anonymous reads, so the
    backend fetches it with its own credentials.
    """
    client = get_gcs_client()
    bucket = client.bucket(GCS_BUCKET)
    blob = bucket.blob(gcs_key)
    blob.upload_from_filename(str(local_path), content_type=content_type)
    return f"https://storage.googleapis.com/{GCS_BUCKET}/{gcs_key}"


def download_from_gcs(gcs_uri: str, dest_path: Path) -> Path:
    """Download a file from GCS (gs:// or https://) to local path."""
    import re
    if gcs_uri.startswith("gs://"):
        # gs://bucket/key format
        match = re.match(r"gs://([^/]+)/(.+)", gcs_uri)
        if not match:
            raise ValueError(f"Invalid GCS URI: {gcs_uri}")
        bucket_name, key = match.groups()
        client = get_gcs_client()
        bucket = client.bucket(bucket_name)
        blob = bucket.blob(key)
        blob.download_to_filename(str(dest_path))
    elif gcs_uri.startswith("https://storage.googleapis.com/"):
        # HTTPS URL format — extract bucket/key
        parts = gcs_uri.replace("https://storage.googleapis.com/", "").split("/", 1)
        if len(parts) < 2:
            raise ValueError(f"Invalid GCS URL: {gcs_uri}")
        bucket_name, key = parts
        client = get_gcs_client()
        bucket = client.bucket(bucket_name)
        blob = bucket.blob(key)
        blob.download_to_filename(str(dest_path))
    else:
        raise ValueError(f"Unsupported URI scheme: {gcs_uri}")
    return dest_path


def measure_separation_or_none(output_dir: Path, filenames: list[str]) -> dict:
    """How cleanly the track was split, per stem (#3084); empty when it cannot be measured."""
    paths = {
        filename.removesuffix(".wav"): output_dir / filename
        for filename in filenames
        if (output_dir / filename).exists()
    }
    try:
        return measure_separation(paths)
    except Exception as error:
        logger.warning(f"[separation] measurement failed: {error}")
        return {}


async def run_demucs_separation(
    input_path: Path,
    temp_dir: str,
    release_id: str,
    track_id: str,
    callback_url: Optional[str] = None,
    audio_revision: Optional[str] = None,
) -> tuple[dict, dict]:
    """Run Demucs separation; returns (stems uri map, stemFeatures map).

    Both maps are keyed by stem type. Feature extraction failure for one
    stem records None for that stem and never fails separation (#1184).
    `stem_features` also carries an `original` entry measured on the full-mix
    input file (#1959); `original` is never added to the stem URI map.
    """
    release_id = validate_output_path_segment(release_id, "releaseId")
    track_id = validate_output_path_segment(track_id, "trackId")
    audio_revision = validate_audio_revision(audio_revision)
    ensure_output_base_dir()

    # Output directory for this specific track
    if STORAGE_MODE == "local":
        final_output_dir = local_stem_directory(
            OUTPUT_BASE_DIR, release_id, track_id, audio_revision
        )
        final_output_dir.mkdir(parents=True, exist_ok=True)
    else:
        final_output_dir = Path(temp_dir) / "final"
        final_output_dir.mkdir(parents=True, exist_ok=True)

    selected_output_dir: Optional[Path] = None
    selected_device: Optional[str] = None
    attempt_errors: list[str] = []

    for device in separation_devices_to_try():
        returncode, stderr_str, attempt_output_dir = await run_demucs_attempt(
            input_path=input_path,
            temp_dir=temp_dir,
            device=device,
            release_id=release_id,
            track_id=track_id,
            callback_url=callback_url,
            audio_revision=audio_revision,
        )

        if returncode == 0:
            selected_output_dir = attempt_output_dir
            selected_device = device
            break

        logger.error(f"Demucs failed with exit code {returncode} on device={device}")
        attempt_errors.append(f"{device}: {stderr_str}")

        if should_retry_demucs_on_cpu(device, stderr_str):
            logger.warning("Demucs GPU attempt failed, retrying once on CPU")
            continue

        raise RuntimeError(f"Demucs processing failed on {device}: {stderr_str}")

    if selected_output_dir is None or selected_device is None:
        joined_errors = "\n\n".join(attempt_errors)
        raise RuntimeError(f"Demucs processing failed after retry attempts: {joined_errors}")

    logger.info(f"Demucs finished successfully on device={selected_device}")

    # Process output stems
    track_stem = input_path.stem
    demucs_out_path = selected_output_dir / SEPARATION_MODEL / track_stem

    if not demucs_out_path.exists():
        raise RuntimeError(f"Demucs output directory {demucs_out_path} not found")

    stems_list = [f"{stem}.wav" for stem in SEPARATION_STEMS]
    encoder_args, content_type = STEM_ENCODERS[STEM_OUTPUT_FORMAT]
    results = {}
    stem_features = {}
    separation = measure_separation_or_none(demucs_out_path, stems_list)
    for stem in stems_list:
        stem_src = demucs_out_path / stem
        if stem_src.exists():
            stem_filename = stem.replace(".wav", f".{STEM_OUTPUT_FORMAT}")
            stem_dest = final_output_dir / stem_filename

            logger.info(f"Encoding {stem} to {STEM_OUTPUT_FORMAT.upper()}...")
            ffmpeg_proc = await asyncio.create_subprocess_exec(
                "ffmpeg", "-y", "-i", str(stem_src),
                *encoder_args, str(stem_dest),
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL
            )
            await ffmpeg_proc.wait()

            if ffmpeg_proc.returncode == 0 and stem_dest.exists():
                stem_name = stem.replace(".wav", "")

                # Measured musical features from the lossless WAV (#1184).
                # Failure degrades to None for this stem only.
                try:
                    feature_start = time.monotonic()
                    stem_features[stem_name] = extract_stem_features(stem_src)
                    if separation.get(stem_name):
                        stem_features[stem_name]["separation"] = separation[stem_name]
                    logger.info(
                        f"[features] {stem_name} extracted in "
                        f"{time.monotonic() - feature_start:.2f}s"
                    )
                except Exception as feature_error:
                    logger.warning(
                        f"[features] extraction failed for {stem_name}: {feature_error}"
                    )
                    stem_features[stem_name] = None

                if STORAGE_MODE == "gcs" and GCS_BUCKET:
                    gcs_key = gcs_stem_key(
                        release_id, track_id, stem_filename, audio_revision
                    )
                    url = upload_to_gcs(stem_dest, gcs_key, content_type)
                    results[stem_name] = url
                    logger.info(f"Uploaded stem to GCS: {url}")
                else:
                    results[stem_name] = local_stem_uri(
                        release_id, track_id, stem_filename, audio_revision
                    )
                    logger.info(f"Generated stem: {stem_dest}")
            else:
                logger.warning(f"FFmpeg failed or output missing for {stem}")
        else:
            logger.warning(f"Stem {stem} not found in output")

    # Full-mix features (#1959): tempo/key/energy are most reliable on the
    # complete mix. Failure degrades to None and never fails separation.
    try:
        feature_start = time.monotonic()
        stem_features["original"] = extract_stem_features(input_path)
        logger.info(
            f"[features] original extracted in "
            f"{time.monotonic() - feature_start:.2f}s"
        )
    except Exception as feature_error:
        logger.warning(
            f"[features] extraction failed for original: {feature_error}"
        )
        stem_features["original"] = None

    return results, stem_features


# ─── HTTP endpoint (Phase 1 legacy) ───────────────────────────────────

@app.post("/separate/{release_id}/{track_id}")
async def separate_audio(
    release_id: str,
    track_id: str,
    file: UploadFile = File(...),
    callback_url: Optional[str] = Query(None, description="Backend URL for progress reporting"),
    audio_revision: Optional[str] = Query(
        None,
        alias="audioRevision",
        description="UUID identifying a same-track replacement attempt",
    ),
):
    try:
        release_id = validate_output_path_segment(release_id, "releaseId")
        track_id = validate_output_path_segment(track_id, "trackId")
        audio_revision = validate_audio_revision(audio_revision)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    logger.info(f"[HTTP] Processing separation for release={release_id}, track={track_id}")

    with tempfile.TemporaryDirectory() as temp_dir:
        # Basename only: the multipart filename is client-controlled and a
        # path like ../../x would escape the temp dir (#1184 review).
        input_path = Path(temp_dir) / (Path(file.filename or "audio").name or "audio")
        save_upload_capped(file, input_path)

        try:
            results, stem_features = await run_demucs_separation(
                input_path,
                temp_dir,
                release_id,
                track_id,
                callback_url,
                audio_revision,
            )
            response = {
                "status": "success",
                "release_id": release_id,
                "track_id": track_id,
                "storage_mode": STORAGE_MODE,
                "stems": results,
                "separationModel": SEPARATION_MODEL_ID,
                "stemFeatures": stem_features,
            }
            add_audio_revision(response, audio_revision)
            return response
        except Exception as e:
            logger.error(f"Unexpected error: {str(e)}")
            raise HTTPException(status_code=500, detail=str(e))


@app.post("/analyze")
async def analyze_audio(file: UploadFile = File(...)):
    """Extract stem audio features from one uploaded file (#1184).

    Backfill/diagnostic surface. Inbound auth posture deliberately matches
    /separate: no in-app auth, the worker relies on deployment-level
    protection (Cloud Run IAM / private networking).
    """
    with tempfile.TemporaryDirectory() as temp_dir:
        # Basename only: the multipart filename is client-controlled (#1184 review).
        input_path = Path(temp_dir) / (Path(file.filename or "audio").name or "audio")
        save_upload_capped(file, input_path)
        try:
            features = extract_stem_features(input_path)
        except Exception as e:
            logger.warning(f"[analyze] extraction failed: {e}")
            raise HTTPException(status_code=422, detail=f"Could not analyze audio: {e}")
        return {"status": "success", "features": features}


# ─── Pub/Sub consumer (Phase 2 event-driven) ──────────────────────────


async def download_audio(uri: str, dest_path: Path):
    """Download audio from GCS, HTTP URL, or shared volume."""
    ensure_output_base_dir()

    if uri.startswith("gs://") or uri.startswith("https://storage.googleapis.com/"):
        # GCS download (production)
        download_from_gcs(uri, dest_path)
    elif uri.startswith("http://") or uri.startswith("https://"):
        # HTTP download (local dev — fetch from backend API)
        # Replace localhost with host.docker.internal for Docker networking
        download_url = uri.replace("localhost", "host.docker.internal").replace("127.0.0.1", "host.docker.internal")
        logger.info(f"[PubSub] HTTP download from {download_url}")
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.get(download_url)
            response.raise_for_status()
            dest_path.write_bytes(response.content)
    else:
        # Try as a local file path (shared volume /outputs)
        local_candidates = [
            Path(uri),
            OUTPUT_BASE_DIR / uri,
            OUTPUT_BASE_DIR / Path(uri).name,
        ]
        for candidate in local_candidates:
            if candidate.exists():
                shutil.copy2(str(candidate), str(dest_path))
                return
        raise FileNotFoundError(f"Could not find audio at any of: {[str(c) for c in local_candidates]}")

def validate_analysis_message(message_data: dict) -> Tuple[str, list]:
    """Validate an analysis-only message; returns (job_id, normalized stems)."""
    job_id = message_data.get("jobId")
    if not isinstance(job_id, str) or not job_id:
        raise ValueError("analysis message requires a string jobId")
    stems = message_data.get("stems")
    if not isinstance(stems, list) or not 1 <= len(stems) <= MAX_ANALYSIS_STEMS:
        raise ValueError(
            f"analysis message requires 1..{MAX_ANALYSIS_STEMS} stems"
        )
    normalized = []
    for entry in stems:
        if not isinstance(entry, dict):
            raise ValueError("analysis stem entries must be objects")
        stem_id = entry.get("stemId")
        if not isinstance(stem_id, str) or not OUTPUT_PATH_SEGMENT_PATTERN.fullmatch(stem_id):
            raise ValueError("analysis stem has an invalid stemId")
        uri = entry.get("uri")
        if not isinstance(uri, str) or not uri:
            raise ValueError("analysis stem requires a non-empty uri")
        mime_type = entry.get("mimeType", "audio/mpeg")
        if not isinstance(mime_type, str):
            raise ValueError("analysis stem mimeType must be a string")
        normalized.append({"stemId": stem_id, "uri": uri, "mimeType": mime_type})
    return job_id, normalized


async def process_analysis_message(message_data: dict):
    """Extract audio features for a batch of stems and publish one analysis result (#2013)."""
    job_id, stems = validate_analysis_message(message_data)
    logger.info(f"[PubSub] Processing analysis job {job_id}: {len(stems)} stems")

    results = []
    for stem in stems:
        stem_id = stem["stemId"]
        try:
            with tempfile.TemporaryDirectory() as temp_dir:
                input_path = Path(temp_dir) / f"analyze{audio_file_extension(stem['mimeType'])}"
                await download_audio(stem["uri"], input_path)
                if input_path.stat().st_size > MAX_UPLOAD_BYTES:
                    raise ValueError("audio exceeds upload limit")
                features = extract_stem_features(input_path)
            results.append({"stemId": stem_id, "features": features})
            logger.info(f"[PubSub] Analysis {job_id} stem {stem_id}: ok")
        except Exception as e:
            results.append({"stemId": stem_id, "features": None, "error": str(e)[:300]})
            logger.warning(f"[PubSub] Analysis {job_id} stem {stem_id}: error ({type(e).__name__})")

    from google.cloud import pubsub_v1
    publisher = pubsub_v1.PublisherClient()
    topic_path = publisher.topic_path(PUBSUB_PROJECT, RESULTS_TOPIC)
    result_message = {
        "kind": "analysis",
        "jobId": job_id,
        "status": "completed",
        "results": results,
    }
    future = publisher.publish(
        topic_path,
        json.dumps(result_message).encode("utf-8"),
        jobId=job_id,
        kind="analysis",
    )
    msg_id = future.result()
    logger.info(f"[PubSub] Published analysis result for job {job_id} (messageId={msg_id})")


async def process_pubsub_message(message_data: dict):
    """Process a single Pub/Sub separation job."""
    if message_data.get("kind") == "analyze":
        await process_analysis_message(message_data)
        return

    release_id = validate_output_path_segment(message_data["releaseId"], "releaseId")
    track_id = validate_output_path_segment(message_data["trackId"], "trackId")
    audio_revision = validate_audio_revision(message_data.get("audioRevision"))
    job_id = message_data.get("jobId", "unknown")
    artist_id = message_data.get("artistId", "")
    original_stem_uri = message_data["originalStemUri"]
    mime_type = message_data.get("mimeType", "audio/mpeg")
    original_stem_meta = message_data.get("originalStemMeta", {})
    callback_url = message_data.get("callbackUrl")

    logger.info(f"[PubSub] Processing job {job_id}: release={release_id}, track={track_id}, callback={callback_url}")

    with tempfile.TemporaryDirectory() as temp_dir:
        # Download original audio
        ext = audio_file_extension(mime_type)
        input_path = Path(temp_dir) / f"track_{track_id}{ext}"
        logger.info(f"[PubSub] Downloading audio from {original_stem_uri}")
        await download_audio(original_stem_uri, input_path)

        # ─── Fingerprint full track BEFORE separation ─────────────────
        duration, fingerprint, fingerprint_hash = generate_fingerprint(input_path)
        if not fingerprint and callback_url and fingerprint_required():
            # Fail closed (#3010): no fingerprint means no audio check, so the
            # track is not separated or published.
            raise FingerprintCheckError("The audio check could not run for this track")
        if fingerprint and callback_url:
            logger.info(f"[PubSub] Submitting fingerprint for {track_id}")
            fp_result = await submit_fingerprint(
                callback_url, release_id, track_id,
                duration, fingerprint, fingerprint_hash,
                audio_revision,
            )
            if fp_result.get("quarantined"):
                logger.warning(f"[PubSub] Track {track_id} QUARANTINED — skipping separation")
                # Publish quarantine result instead of stems
                from google.cloud import pubsub_v1
                publisher = pubsub_v1.PublisherClient()
                topic_path = publisher.topic_path(PUBSUB_PROJECT, RESULTS_TOPIC)
                quarantine_msg = {
                    "jobId": job_id,
                    "releaseId": release_id,
                    "artistId": artist_id,
                    "trackId": track_id,
                    "status": "quarantined",
                    "reason": fp_result.get("reason", "Duplicate fingerprint detected"),
                }
                add_audio_revision(quarantine_msg, audio_revision)
                future = publisher.publish(
                    topic_path,
                    json.dumps(quarantine_msg).encode("utf-8"),
                    jobId=job_id,
                    releaseId=release_id,
                )
                future.result()
                logger.info(f"[PubSub] Published quarantine result for job {job_id}")
                return  # Skip Demucs entirely

        # Run separation (with progress callbacks if callbackUrl provided)
        results, stem_features = await run_demucs_separation(
            input_path,
            temp_dir,
            release_id,
            track_id,
            callback_url,
            audio_revision=audio_revision,
        )

        # Publish result to stem-results topic
        from google.cloud import pubsub_v1
        publisher = pubsub_v1.PublisherClient()
        topic_path = publisher.topic_path(PUBSUB_PROJECT, RESULTS_TOPIC)

        result_message = {
            "jobId": job_id,
            "releaseId": release_id,
            "artistId": artist_id,
            "trackId": track_id,
            "trackTitle": message_data.get("trackTitle"),
            "trackPosition": message_data.get("trackPosition"),
            "status": "completed",
            "stems": results,
            "separationModel": SEPARATION_MODEL_ID,
            "stemFeatures": stem_features,
            "originalStemMeta": {
                **original_stem_meta,
                "uri": original_stem_uri,
            },
        }
        add_audio_revision(result_message, audio_revision)

        future = publisher.publish(
            topic_path,
            json.dumps(result_message).encode("utf-8"),
            jobId=job_id,
            releaseId=release_id,
        )
        msg_id = future.result()
        logger.info(f"[PubSub] Published result for job {job_id} (messageId={msg_id})")


def pubsub_consumer_loop():
    """Blocking consumer loop that runs in a background thread."""
    from google.cloud import pubsub_v1

    subscriber = pubsub_v1.SubscriberClient()
    subscription_path = subscriber.subscription_path(PUBSUB_PROJECT, SUBSCRIPTION_NAME)

    logger.info(f"[PubSub] Starting consumer on {subscription_path}")

    def callback(message):
        try:
            data = json.loads(message.data.decode("utf-8"))
            logger.info(f"[PubSub] Received message: jobId={data.get('jobId')}")

            # Run async processing in the event loop
            loop = asyncio.new_event_loop()
            try:
                loop.run_until_complete(process_pubsub_message(data))
                message.ack()
                logger.info(f"[PubSub] Acked message for job {data.get('jobId')}")
            except Exception as e:
                logger.error(f"[PubSub] Processing failed for job {data.get('jobId')}: {e}")
                # Publish failure result
                published_failure = publish_failure_result(data, e)
                if published_failure:
                    message.ack()
                    logger.info(f"[PubSub] Acked failed message for job {data.get('jobId')} after publishing failure result")
                else:
                    message.nack()  # Retry only when we couldn't publish the failure result
            finally:
                loop.close()
        except Exception as e:
            logger.error(f"[PubSub] Failed to parse message: {e}")
            message.ack()  # Don't retry malformed messages

    # Subscribe with flow control (1 message at a time for GPU memory safety)
    from google.cloud.pubsub_v1.types import FlowControl
    flow_control = FlowControl(max_messages=1)
    streaming_pull_future = subscriber.subscribe(
        subscription_path, callback=callback, flow_control=flow_control
    )

    logger.info(f"[PubSub] Consumer listening on {subscription_path}")

    try:
        streaming_pull_future.result()  # Blocks forever
    except Exception as e:
        logger.error(f"[PubSub] Consumer error: {e}")
        streaming_pull_future.cancel()
        try:
            streaming_pull_future.result(timeout=5)
        except Exception:
            pass
        raise  # Re-raise so retry wrapper can catch and retry


def pubsub_consumer_with_retry():
    """Retry wrapper for pubsub_consumer_loop — handles startup race conditions."""
    max_retries = 30
    for attempt in range(max_retries):
        try:
            pubsub_consumer_loop()
            break  # If it returns cleanly, stop
        except Exception as e:
            wait = min(2 ** attempt, 30)
            logger.warning(f"[PubSub] Consumer failed (attempt {attempt + 1}/{max_retries}): {e}")
            logger.info(f"[PubSub] Retrying in {wait}s...")
            import time
            time.sleep(wait)


def publish_failure_result(message_data: dict, error: Exception) -> bool:
    """Publish a failed result message. Returns True only after Pub/Sub accepts it."""
    try:
        from google.cloud import pubsub_v1

        publisher = pubsub_v1.PublisherClient()
        topic_path = publisher.topic_path(PUBSUB_PROJECT, RESULTS_TOPIC)
        if message_data.get("kind") == "analyze":
            fail_msg = {
                "kind": "analysis",
                "jobId": message_data.get("jobId", "unknown"),
                "status": "failed",
                "error": str(error)[:300],
            }
        else:
            fail_msg = {
                "jobId": message_data.get("jobId", "unknown"),
                "releaseId": message_data.get("releaseId", ""),
                "artistId": message_data.get("artistId", ""),
                "trackId": message_data.get("trackId", ""),
                "status": "failed",
                "error": str(error),
            }
            add_audio_revision(fail_msg, message_data.get("audioRevision"))
        publisher.publish(topic_path, json.dumps(fail_msg).encode("utf-8")).result()
        return True
    except Exception as pub_err:
        logger.error(f"[PubSub] Failed to publish failure result: {pub_err}")
        return False


def extend_ack_deadline_until_stopped(subscriber, subscription_path: str, ack_id: str, stop_event: threading.Event):
    """Keep a long-running job message leased while Demucs is processing."""
    while not stop_event.wait(240):
        try:
            subscriber.modify_ack_deadline(
                request={
                    "subscription": subscription_path,
                    "ack_ids": [ack_id],
                    "ack_deadline_seconds": 600,
                }
            )
            logger.info("[PubSubJob] Extended ack deadline for active Demucs job")
        except Exception as exc:
            logger.warning(f"[PubSubJob] Failed to extend ack deadline: {exc}")


def process_one_pubsub_message(wait_seconds: Optional[int] = None) -> bool:
    """Pull, process, and ack one Pub/Sub message for Cloud Run Job execution."""
    from google.api_core import exceptions as google_exceptions
    from google.cloud import pubsub_v1

    wait_seconds = wait_seconds if wait_seconds is not None else int(os.getenv("PUBSUB_JOB_WAIT_SECONDS", "60"))
    subscriber = pubsub_v1.SubscriberClient()
    subscription_path = subscriber.subscription_path(PUBSUB_PROJECT, SUBSCRIPTION_NAME)
    deadline = time.monotonic() + wait_seconds

    logger.info(f"[PubSubJob] Waiting up to {wait_seconds}s for one message on {subscription_path}")
    received = None
    while time.monotonic() < deadline and not received:
        remaining = max(1, int(deadline - time.monotonic()))
        try:
            response = subscriber.pull(
                request={"subscription": subscription_path, "max_messages": 1},
                timeout=min(10, remaining),
            )
        except google_exceptions.DeadlineExceeded:
            continue
        if response.received_messages:
            received = response.received_messages[0]
            break
        time.sleep(1)

    if not received:
        logger.info("[PubSubJob] No message available; exiting cleanly")
        return False

    stop_event = threading.Event()
    extender = threading.Thread(
        target=extend_ack_deadline_until_stopped,
        args=(subscriber, subscription_path, received.ack_id, stop_event),
        daemon=True,
    )
    extender.start()

    try:
        data = json.loads(received.message.data.decode("utf-8"))
        logger.info(f"[PubSubJob] Processing message: jobId={data.get('jobId')}")
        asyncio.run(process_pubsub_message(data))
        subscriber.acknowledge(request={"subscription": subscription_path, "ack_ids": [received.ack_id]})
        logger.info(f"[PubSubJob] Acked message for job {data.get('jobId')}")
        return True
    except json.JSONDecodeError as exc:
        logger.error(f"[PubSubJob] Failed to parse message: {exc}")
        subscriber.acknowledge(request={"subscription": subscription_path, "ack_ids": [received.ack_id]})
        return True
    except Exception as exc:
        logger.error(f"[PubSubJob] Processing failed: {exc}")
        data = locals().get("data", {})
        if publish_failure_result(data, exc):
            subscriber.acknowledge(request={"subscription": subscription_path, "ack_ids": [received.ack_id]})
            logger.info(f"[PubSubJob] Acked failed message for job {data.get('jobId')} after publishing failure result")
            return True
        subscriber.modify_ack_deadline(
            request={"subscription": subscription_path, "ack_ids": [received.ack_id], "ack_deadline_seconds": 0}
        )
        return False
    finally:
        stop_event.set()
        extender.join(timeout=5)


@app.on_event("startup")
async def startup_event():
    """Start Pub/Sub consumer in background thread if in pubsub mode."""
    if PROCESSING_MODE == "pubsub":
        logger.info("[PubSub] Starting consumer thread (PROCESSING_MODE=pubsub)")
        executor = ThreadPoolExecutor(max_workers=1)
        executor.submit(pubsub_consumer_with_retry)
    else:
        logger.info("[HTTP] Running in HTTP-only mode (PROCESSING_MODE=http)")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "storage_mode": STORAGE_MODE,
        "processing_mode": PROCESSING_MODE,
        "demucs_device": DEMUCS_DEVICE or "auto",
        "separation_model": SEPARATION_MODEL_ID,
    }


if __name__ == "__main__":
    if PROCESSING_MODE in ("pubsub-once", "job"):
        process_one_pubsub_message()
