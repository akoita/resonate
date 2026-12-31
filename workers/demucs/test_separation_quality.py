"""Tests for the separation measurement (#3084).

Fixtures are generated in memory. Requires the worker requirements installed
(numpy and soundfile), like test_audio_features.py.
"""

import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

from separation_quality import FLOOR_DB, measure_separation

SR = 44100


def _tone(hz: float, seconds: float = 2.0, gain: float = 0.5) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    return np.stack([np.sin(2 * np.pi * hz * t) * gain] * 2, axis=1)


class MeasureSeparationTest(unittest.TestCase):
    def _measure(self, stems: dict) -> dict:
        with tempfile.TemporaryDirectory() as directory:
            paths = {}
            for name, samples in stems.items():
                paths[name] = Path(directory) / f"{name}.wav"
                sf.write(str(paths[name]), samples, SR, subtype="FLOAT")
            return measure_separation(paths)

    def test_separate_sounds_are_clear(self):
        result = self._measure({"bass": _tone(80), "vocals": _tone(1000)})
        self.assertGreater(result["bass"]["clarity"], 0.99)
        self.assertGreater(result["vocals"]["clarity"], 0.99)
        self.assertAlmostEqual(result["bass"]["levelDb"], -3.0, delta=0.1)

    def test_leftovers_of_another_stem_are_not(self):
        vocals = _tone(1000)
        result = self._measure({"vocals": vocals, "piano": vocals * 0.03})
        self.assertGreater(result["vocals"]["clarity"], 0.99)
        self.assertLess(result["piano"]["clarity"], 0.01)
        self.assertLess(result["piano"]["levelDb"], -30)

    def test_silent_stem_and_silent_separation(self):
        silence = np.zeros((SR, 2))
        result = self._measure({"vocals": _tone(1000, 1.0), "drums": silence})
        self.assertEqual(result["drums"], {"levelDb": FLOOR_DB, "clarity": 0.0})
        self.assertEqual(self._measure({"a": silence, "b": silence}), {"a": None, "b": None})

    def test_long_and_very_short_files(self):
        long = self._measure({"a": _tone(80, 60), "b": _tone(1000, 60)})
        self.assertGreater(long["a"]["clarity"], 0.99)
        short = self._measure({"a": _tone(80, 0.01), "b": _tone(8000, 0.01)})
        self.assertGreater(short["b"]["clarity"], 0.9)

    def test_mismatched_files_are_refused(self):
        with self.assertRaises(ValueError):
            self._measure({"a": _tone(80, 1.0), "b": _tone(80, 1.5)})


if __name__ == "__main__":
    unittest.main()
