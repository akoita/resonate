"""How cleanly a separation split a track into stems (#3084).

Two numbers per stem, measured on the worker's lossless output without the
original parts, which nobody has for an uploaded mix:

- `levelDb`: the stem's energy relative to the sum of all stems.
- `clarity`: 0 to 1. Of the energy in this stem, how much sits at moments and
  frequencies where the stem is what sounds. Low when the stem only holds
  leftovers of the others, as when a track has no piano and the model still
  writes a piano file.

They describe a separation; nothing is hidden, ranked or priced from them here.
"""

from pathlib import Path
from typing import Optional, Union

FRAME = 2048
HOP = 1024
# Frames per read: about 24 s at 44.1 kHz, so a long track is never held whole.
FRAMES_PER_BLOCK = 1024
FLOOR_DB = -100.0


def measure_separation(paths: dict[str, Union[str, Path]]) -> dict[str, Optional[dict]]:
    """Measure stems of one separation together: `{stem name: file}` in, one dict per stem out.

    The files must come from one separation (same length, rate and channels).
    A silent separation gives `None` for every stem.
    """
    import numpy as np
    import soundfile as sf

    names = list(paths)
    energy = np.zeros(len(names))
    owned = np.zeros(len(names))
    window = np.hanning(FRAME).astype(np.float32)[None, :, None]

    readers = [
        sf.blocks(
            str(paths[name]),
            blocksize=HOP * (FRAMES_PER_BLOCK - 1) + FRAME,
            overlap=FRAME - HOP,
            dtype="float32",
            always_2d=True,
        )
        for name in names
    ]
    for blocks in zip(*readers):
        if len({block.shape for block in blocks}) != 1:
            raise ValueError("stems of one separation must have the same length and channels")
        if len(blocks[0]) < FRAME:
            blocks = [np.pad(block, ((0, FRAME - len(block)), (0, 0))) for block in blocks]
        power = np.stack([_power(np, block, window) for block in blocks])
        total = power.sum(axis=0)
        energy += power.sum(axis=(1, 2), dtype=np.float64)
        owned += (power * power / np.maximum(total, 1e-20)).sum(axis=(1, 2), dtype=np.float64)

    everything = float(energy.sum())
    if not everything > 0:
        return {name: None for name in names}
    result: dict[str, Optional[dict]] = {}
    for index, name in enumerate(names):
        share = float(energy[index]) / everything
        level = 10 * float(np.log10(share)) if share > 0 else FLOOR_DB
        clarity = float(owned[index] / energy[index]) if energy[index] > 0 else 0.0
        result[name] = {
            "levelDb": round(max(FLOOR_DB, level), 1),
            "clarity": round(min(1.0, max(0.0, clarity)), 3),
        }
    return result


def _power(np, block, window):
    """Power spectrogram (frames x bins) of one block, summed over its channels."""
    frames = np.lib.stride_tricks.sliding_window_view(block, FRAME, axis=0)[::HOP]
    spectrum = np.fft.rfft(frames.transpose(0, 2, 1) * window, axis=1)
    return (spectrum.real**2 + spectrum.imag**2).sum(axis=2)
