"""Score stem separations against the original parts of songs (#3084).

Compares separation models or settings before one is chosen. Give it songs
whose parts are known and the stems each candidate made from the same mixes:

    references/<song>/<part>.wav            the original parts
    <candidate>/<song>/<part>.wav           what a candidate separated

    python3 tools/score_separation.py references out/current out/candidate

Prints the signal-to-distortion ratio (SDR, dB, higher is better) per song and
part, the mean per part, and the `clarity` the worker would store. Candidates
that split guitar and piano are also scored with both folded into `other`, so
they compare with candidates that do not. A `mix.wav` next to the parts is
ignored. Audio is not included: use recordings whose licence allows it.
"""

import argparse
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from separation_quality import measure_separation  # noqa: E402

FOUR_PARTS = ("vocals", "drums", "bass", "other")
FOLDED = ("other", "guitar", "piano")


def read_parts(directory: Path) -> dict[str, np.ndarray]:
    return {
        path.stem: sf.read(str(path), dtype="float32", always_2d=True)[0]
        for path in sorted(directory.glob("*.wav"))
        if path.stem != "mix"
    }


def fold(parts: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """The same song in four parts: guitar and piano join `other`."""
    folded = {name: parts[name] for name in FOUR_PARTS[:3] if name in parts}
    rest = [parts[name] for name in FOLDED if name in parts]
    if rest:
        folded["other"] = np.sum(rest, axis=0)
    return folded


def sdr(reference: np.ndarray, estimate: np.ndarray) -> float:
    error = float(((reference - estimate) ** 2).sum(dtype=np.float64))
    signal = float((reference**2).sum(dtype=np.float64))
    return 10 * float(np.log10((signal + 1e-9) / (error + 1e-9)))


def score_song(references: dict, estimates: dict) -> dict[str, float]:
    scores = {}
    folded_references, folded_estimates = fold(references), fold(estimates)
    for name in FOUR_PARTS:
        if name in folded_references and name in folded_estimates:
            scores[name] = sdr(folded_references[name], folded_estimates[name])
    for name in ("guitar", "piano"):
        if name in references and name in estimates:
            scores[name] = sdr(references[name], estimates[name])
    return scores


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("references", type=Path)
    parser.add_argument("candidates", type=Path, nargs="+")
    args = parser.parse_args()

    for candidate in args.candidates:
        totals: dict[str, list[float]] = {}
        print(f"\n{candidate}")
        for song in sorted(path for path in args.references.iterdir() if path.is_dir()):
            estimate_dir = candidate / song.name
            if not estimate_dir.is_dir():
                print(f"  {song.name}: missing")
                continue
            scores = score_song(read_parts(song), read_parts(estimate_dir))
            clarity = measure_separation(
                {path.stem: path for path in sorted(estimate_dir.glob("*.wav")) if path.stem != "mix"}
            )
            for name, value in scores.items():
                totals.setdefault(name, []).append(value)
            print(f"  {song.name}: " + "  ".join(f"{name} {value:.1f}" for name, value in scores.items()))
            print("    clarity: " + "  ".join(f"{name} {value['clarity']:.2f}" for name, value in clarity.items() if value))
        print("  mean: " + "  ".join(f"{name} {np.mean(values):.2f}" for name, values in totals.items()))


if __name__ == "__main__":
    main()
