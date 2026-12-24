"""Tests for the SCNet-large runner (#3084).

They use a stand-in model, so no checkpoint is needed. Requires torch, like the
worker image; not part of the dependency-light CI test graph.
"""

import hashlib
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import torch

import scnet_separate
from scnet_separate import CHUNK, SOURCES, STEP, separate


class Copies(torch.nn.Module):
    """Returns the mix as every source, halved for the second one."""

    def forward(self, x):
        gains = torch.tensor([1.0, 0.5, 1.0, 1.0]).view(1, 4, 1, 1)
        return x.unsqueeze(1) * gains


class SeparateTest(unittest.TestCase):
    def _mix(self, samples: int) -> torch.Tensor:
        return torch.randn(2, samples, generator=torch.Generator().manual_seed(3084)) * 0.1

    def test_overlapping_windows_rebuild_the_track(self):
        for samples in (1000, CHUNK - 1, 2 * (CHUNK - STEP) + 5, 3 * CHUNK + 777):
            mix = self._mix(samples)
            calls = []
            stems = separate(Copies(), mix, "cpu", batch_size=3, progress=lambda done, total: calls.append((done, total)))
            self.assertEqual(stems.shape, (len(SOURCES), 2, samples))
            self.assertTrue(torch.allclose(stems[0], mix, atol=1e-5), samples)
            self.assertEqual(calls[-1][0], calls[-1][1])

    def test_sources_keep_their_own_level_and_order(self):
        mix = self._mix(CHUNK + 100)
        stems = separate(Copies(), mix, "cpu", batch_size=1)
        mean = mix.mean(0).mean()
        self.assertTrue(torch.allclose(stems[1] - mean, (mix - mean) * 0.5, atol=1e-5))

    def test_silence_stays_silent(self):
        stems = separate(Copies(), torch.zeros(2, 5000), "cpu", batch_size=1)
        self.assertEqual(float(stems.abs().max()), 0.0)


class ClippingTest(unittest.TestCase):
    def test_loud_stems_are_lowered_together_and_quiet_ones_left_alone(self):
        quiet = torch.full((4, 2, 10), 0.5)
        self.assertTrue(torch.equal(scnet_separate.prevent_clipping(quiet.clone()), quiet))
        loud = torch.tensor([[[1.2, -0.6]], [[0.3, 0.3]]])
        lowered = scnet_separate.prevent_clipping(loud.clone())
        self.assertLess(float(lowered.abs().max()), 1.0)
        self.assertTrue(torch.allclose(lowered[1] / lowered[0], loud[1] / loud[0]))


class CheckpointTest(unittest.TestCase):
    def test_a_file_with_another_hash_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "model.ckpt"
            path.write_bytes(b"not the model")
            with patch.dict(os.environ, {"SCNET_CHECKPOINT": str(path)}):
                with self.assertRaises(RuntimeError):
                    scnet_separate.ensure_checkpoint()
                with patch.object(scnet_separate, "CHECKPOINT_SHA256", hashlib.sha256(b"not the model").hexdigest()):
                    self.assertEqual(scnet_separate.ensure_checkpoint(), path)

    def test_a_download_with_another_hash_is_not_kept(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cache" / "model.ckpt"

            def fake_download(url, timeout):
                self.assertEqual(timeout, scnet_separate.DOWNLOAD_TIMEOUT_SECONDS)
                return io.BytesIO(b"tampered")

            with (
                patch.dict(os.environ, {"SCNET_CHECKPOINT": str(path)}),
                patch.object(scnet_separate.urllib.request, "urlopen", fake_download),
            ):
                with self.assertRaises(RuntimeError):
                    scnet_separate.ensure_checkpoint()
            self.assertEqual(list(path.parent.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
