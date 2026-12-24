"""Separate one track with SCNet-large (#3084): drums, bass, other, vocals.

Run as a command, like `demucs`, so the worker starts it the same way:

    python scnet_separate.py --device cuda --out <dir> <input file>

writes `<dir>/scnet_large/<input name>/<stem>.wav` (44.1 kHz stereo, 32-bit
float) and prints progress as `NN%|` on stderr, which the worker reads.

The checkpoint is looked up at `SCNET_CHECKPOINT`, or in the torch hub cache.
When it is not there it is downloaded once; either way it is used only if its
SHA-256 matches. `--fetch-only` stores it and exits, for image builds.
"""

import argparse
import hashlib
import os
import subprocess
import sys
import shutil
import tempfile
import urllib.request
from pathlib import Path

MODEL_NAME = "scnet_large"
SOURCES = ("drums", "bass", "other", "vocals")
SAMPLE_RATE = 44100
# One 11 s window, moved a quarter at a time; overlapping results are averaged
# with a short fade at each end, as the model's authors run it.
CHUNK = 485100
STEP = CHUNK // 4
FADE = CHUNK // 10

CHECKPOINT_URL = (
    "https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/"
    "v1.0.9/SCNet-large_starrytong_fixed.ckpt"
)
DOWNLOAD_TIMEOUT_SECONDS = 60
CHECKPOINT_SHA256 = "65900dfa07d6b6e5d784c0f143920200a4bd281d6e78a806c549d0b912d5885e"
MODEL_CONFIG = dict(
    sources=list(SOURCES),
    audio_channels=2,
    dims=[4, 64, 128, 256],
    nfft=4096,
    hop_size=1024,
    win_size=4096,
    normalized=True,
    band_SR=[0.225, 0.372, 0.403],
    band_stride=[1, 4, 16],
    band_kernel=[3, 4, 16],
    conv_depths=[3, 2, 1],
    compress=4,
    conv_kernel=3,
    num_dplayer=6,
    expand=1,
)


def checkpoint_path() -> Path:
    configured = os.getenv("SCNET_CHECKPOINT", "").strip()
    if configured:
        return Path(configured)
    hub = Path(os.getenv("TORCH_HOME", str(Path.home() / ".cache" / "torch"))) / "hub" / "checkpoints"
    return hub / f"scnet_large-{CHECKPOINT_SHA256[:8]}.ckpt"


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def ensure_checkpoint() -> Path:
    """The verified checkpoint file, downloaded first when it is missing."""
    path = checkpoint_path()
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading the SCNet-large checkpoint to {path}", file=sys.stderr)
        handle, partial = tempfile.mkstemp(dir=path.parent, suffix=".part")
        os.close(handle)
        try:
            # The timeout is per read, so a stalled connection fails the track
            # instead of holding the worker.
            with urllib.request.urlopen(CHECKPOINT_URL, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:
                with open(partial, "wb") as target:
                    shutil.copyfileobj(response, target, 1024 * 1024)
            if sha256_of(Path(partial)) != CHECKPOINT_SHA256:
                raise RuntimeError("the downloaded SCNet-large checkpoint does not match its SHA-256")
            os.replace(partial, path)
        finally:
            if os.path.exists(partial):
                os.unlink(partial)
    elif sha256_of(path) != CHECKPOINT_SHA256:
        raise RuntimeError(f"{path} does not match the SCNet-large checkpoint SHA-256")
    return path


def read_audio(path: Path):
    """Decode any input ffmpeg reads to 44.1 kHz stereo float32, shape (2, samples)."""
    import numpy as np
    import torch

    decoded = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SAMPLE_RATE), "-"],
        capture_output=True,
    )
    if decoded.returncode != 0:
        raise RuntimeError(f"ffmpeg could not decode the input: {decoded.stderr.decode(errors='ignore')[-500:]}")
    samples = np.frombuffer(decoded.stdout, dtype=np.float32).reshape(-1, 2)
    if len(samples) == 0:
        raise RuntimeError("the input has no audio")
    return torch.from_numpy(samples.T.copy())


def window(first: bool, last: bool):
    import torch

    weights = torch.ones(CHUNK)
    if not first:
        weights[:FADE] = torch.linspace(0, 1, FADE)
    if not last:
        weights[-FADE:] = torch.linspace(1, 0, FADE)
    return weights


def separate(model, mix, device: str, batch_size: int, progress=None):
    """Stems of `mix` (2, samples) as a tensor (sources, 2, samples), on the CPU."""
    import torch
    import torch.nn.functional as F

    mono = mix.mean(0)
    mean, std = mono.mean(), mono.std().clamp_min(1e-8)
    mix = (mix - mean) / std

    length = mix.shape[1]
    border = CHUNK - STEP
    padded = length > 2 * border
    if padded:
        mix = F.pad(mix, (border, border), mode="reflect")
    total = mix.shape[1]

    result = torch.zeros(len(SOURCES), 2, total)
    weight = torch.zeros(total)
    starts = list(range(0, total, STEP))
    for index in range(0, len(starts), batch_size):
        batch_starts = starts[index : index + batch_size]
        parts = []
        for start in batch_starts:
            part = mix[:, start : start + CHUNK]
            missing = CHUNK - part.shape[1]
            if missing:
                mode = "reflect" if part.shape[1] > CHUNK // 2 + 1 else "constant"
                part = F.pad(part, (0, missing), mode=mode)
            parts.append(part)
        with torch.no_grad():
            stems = model(torch.stack(parts).to(device)).float().cpu()
        for start, estimate in zip(batch_starts, stems):
            kept = min(CHUNK, total - start)
            weights = window(first=start == 0, last=start + CHUNK >= total)[:kept]
            result[:, :, start : start + kept] += estimate[:, :, :kept] * weights
            weight[start : start + kept] += weights
        if progress:
            progress(min(len(starts), index + batch_size), len(starts))

    # In place from here on: a long track's stems are several gigabytes.
    result /= weight.clamp_min(1e-8)
    if padded:
        result = result[:, :, border : border + length]
    return result.mul_(std).add_(mean)


def prevent_clipping(stems):
    """Lower all stems together when one would clip, so they still add up to the mix."""
    peak = float(stems.abs().max())
    if peak > 1.0:
        stems /= peak * 1.01
    return stems


def load_model(device: str):
    import torch

    from scnet import SCNet

    model = SCNet(**MODEL_CONFIG)
    state = torch.load(ensure_checkpoint(), map_location="cpu", weights_only=True)
    model.load_state_dict(state)
    return model.eval().to(device)


def main() -> None:
    parser = argparse.ArgumentParser(description="Separate one track with SCNet-large.")
    parser.add_argument("input", nargs="?", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--device", default="cpu", choices=("cpu", "cuda"))
    parser.add_argument("--fetch-only", action="store_true", help="store the checkpoint and exit")
    args = parser.parse_args()

    if args.fetch_only:
        print(ensure_checkpoint())
        return
    if args.input is None or args.out is None:
        parser.error("an input file and --out are required")

    import soundfile as sf

    mix = read_audio(args.input)
    model = load_model(args.device)

    def progress(done: int, total: int) -> None:
        print(f"{100 * done // total:3d}%|", file=sys.stderr, flush=True)

    stems = separate(model, mix, args.device, batch_size=4 if args.device == "cuda" else 1, progress=progress)
    del mix
    prevent_clipping(stems)
    output = args.out / MODEL_NAME / args.input.stem
    output.mkdir(parents=True, exist_ok=True)
    for name, audio in zip(SOURCES, stems):
        sf.write(str(output / f"{name}.wav"), audio.numpy().T, SAMPLE_RATE, subtype="FLOAT")


if __name__ == "__main__":
    main()
