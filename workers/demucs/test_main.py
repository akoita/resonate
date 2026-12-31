import asyncio
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("OUTPUT_DIR", tempfile.mkdtemp(prefix="resonate-demucs-test-"))

# Shim only when the real package is absent: faking it while the real one is
# installed breaks starlette's `python_multipart.multipart` import.
try:
    import python_multipart  # noqa: F401
except ModuleNotFoundError:
    multipart_probe = types.ModuleType("python_multipart")
    multipart_probe.__version__ = "0.0.13"
    sys.modules.setdefault("python_multipart", multipart_probe)
sys.path.insert(0, str(Path(__file__).resolve().parent))

import main


class DemucsCpuFallbackTest(unittest.TestCase):
    def test_cufft_runtime_error_is_cpu_retry_candidate(self):
        self.assertTrue(
            main.should_retry_demucs_on_cpu(
                "cuda",
                "RuntimeError: cuFFT error: CUFFT_INTERNAL_ERROR",
            )
        )

    def test_cpu_attempt_is_not_retried_again(self):
        self.assertFalse(
            main.should_retry_demucs_on_cpu(
                "cpu",
                "RuntimeError: cuFFT error: CUFFT_INTERNAL_ERROR",
            )
        )

    def test_cuda_attempt_retries_cpu_for_any_demucs_failure(self):
        self.assertTrue(
            main.should_retry_demucs_on_cpu(
                "cuda",
                "RuntimeError: invalid audio stream",
            )
        )

    def test_cpu_attempt_hides_cuda_from_subprocess(self):
        env = main.demucs_attempt_env("cpu")
        self.assertEqual(env["CUDA_VISIBLE_DEVICES"], "")
        self.assertEqual(env["NVIDIA_VISIBLE_DEVICES"], "")

    def test_cuda_attempt_keeps_runtime_environment(self):
        with patch.dict(os.environ, {"CUDA_VISIBLE_DEVICES": "0", "NVIDIA_VISIBLE_DEVICES": "all"}):
            env = main.demucs_attempt_env("cuda")
        self.assertEqual(env["CUDA_VISIBLE_DEVICES"], "0")
        self.assertEqual(env["NVIDIA_VISIBLE_DEVICES"], "all")

    def test_device_override_can_force_cpu(self):
        with patch.object(main, "DEMUCS_DEVICE", "cpu"):
            self.assertEqual(main.demucs_devices_to_try(), ["cpu"])

    def test_run_demucs_separation_retries_cufft_failure_on_cpu(self):
        with tempfile.TemporaryDirectory() as temp_dir_name:
            temp_dir = Path(temp_dir_name)
            input_path = temp_dir / "track_test.wav"
            input_path.write_bytes(b"fake wav")
            output_dir = temp_dir / "outputs"
            attempts = []

            async def fake_run_demucs_attempt(
                input_path: Path,
                temp_dir: str,
                device: str,
                release_id: str,
                track_id: str,
                callback_url=None,
                audio_revision=None,
            ):
                attempts.append(device)
                attempt_output_dir = Path(temp_dir) / f"demucs-{device}"
                if device == "cuda":
                    return 1, "RuntimeError: cuFFT error: CUFFT_INTERNAL_ERROR", attempt_output_dir

                demucs_output = attempt_output_dir / main.DEMUCS_MODEL / input_path.stem
                demucs_output.mkdir(parents=True)
                (demucs_output / "vocals.wav").write_bytes(b"fake separated stem")
                return 0, "", attempt_output_dir

            class FakeFfmpegProcess:
                returncode = 0

                async def wait(self):
                    return None

            async def fake_create_subprocess_exec(*args, **kwargs):
                Path(args[-1]).write_bytes(b"fake mp3")
                return FakeFfmpegProcess()

            with (
                patch.object(main, "STORAGE_MODE", "local"),
                patch.object(main, "OUTPUT_BASE_DIR", output_dir),
                patch.object(main, "demucs_devices_to_try", return_value=["cuda", "cpu"]),
                patch.object(main, "run_demucs_attempt", fake_run_demucs_attempt),
                patch.object(main.asyncio, "create_subprocess_exec", fake_create_subprocess_exec),
            ):
                results, stem_features = asyncio.run(
                    main.run_demucs_separation(
                        input_path=input_path,
                        temp_dir=str(temp_dir),
                        release_id="rel_test",
                        track_id="trk_test",
                    )
                )

            self.assertEqual(attempts, ["cuda", "cpu"])
            self.assertEqual(results, {"vocals": "rel_test/trk_test/vocals.mp3"})
            # The fake stem is not decodable audio: feature extraction must
            # degrade to None for that stem without failing separation (#1184).
            # The full mix (#1959) is measured too and degrades the same way.
            self.assertEqual(stem_features, {"vocals": None, "original": None})


    def _run_separation_with_patched_features(self, fake_extract):
        """Runs a one-stem separation with `extract_stem_features` replaced."""
        with tempfile.TemporaryDirectory() as temp_dir_name:
            temp_dir = Path(temp_dir_name)
            input_path = temp_dir / "track_test.wav"
            input_path.write_bytes(b"fake wav")
            output_dir = temp_dir / "outputs"

            async def fake_run_demucs_attempt(
                input_path: Path,
                temp_dir: str,
                device: str,
                release_id: str,
                track_id: str,
                callback_url=None,
                audio_revision=None,
            ):
                attempt_output_dir = Path(temp_dir) / f"demucs-{device}"
                demucs_output = attempt_output_dir / main.DEMUCS_MODEL / input_path.stem
                demucs_output.mkdir(parents=True)
                (demucs_output / "vocals.wav").write_bytes(b"fake separated stem")
                return 0, "", attempt_output_dir

            class FakeFfmpegProcess:
                returncode = 0

                async def wait(self):
                    return None

            async def fake_create_subprocess_exec(*args, **kwargs):
                Path(args[-1]).write_bytes(b"fake mp3")
                return FakeFfmpegProcess()

            with (
                patch.object(main, "STORAGE_MODE", "local"),
                patch.object(main, "OUTPUT_BASE_DIR", output_dir),
                patch.object(main, "demucs_devices_to_try", return_value=["cpu"]),
                patch.object(main, "run_demucs_attempt", fake_run_demucs_attempt),
                patch.object(main.asyncio, "create_subprocess_exec", fake_create_subprocess_exec),
                patch.object(main, "extract_stem_features", fake_extract),
            ):
                results, stem_features = asyncio.run(
                    main.run_demucs_separation(
                        input_path=input_path,
                        temp_dir=str(temp_dir),
                        release_id="rel_test",
                        track_id="trk_test",
                    )
                )
            return input_path.name, results, stem_features

    def test_stem_features_include_original_measured_on_the_input_file(self):
        measured = []

        def fake_extract(path):
            measured.append(Path(path))
            return {"schemaVersion": "stem-audio-features/v1", "source": Path(path).name}

        input_name, results, stem_features = (
            self._run_separation_with_patched_features(fake_extract)
        )

        self.assertIn(input_name, [path.name for path in measured])
        self.assertEqual(
            stem_features["original"],
            {"schemaVersion": "stem-audio-features/v1", "source": input_name},
        )
        self.assertEqual(stem_features["vocals"]["source"], "vocals.wav")
        # `original` is a feature key only: it must never join the stem URI map.
        self.assertEqual(results, {"vocals": "rel_test/trk_test/vocals.mp3"})

    def test_original_feature_failure_degrades_to_none_without_failing_separation(self):
        def fake_extract(path):
            if Path(path).name.startswith("track_test"):
                raise RuntimeError("cannot decode full mix")
            return {"schemaVersion": "stem-audio-features/v1"}

        _, results, stem_features = self._run_separation_with_patched_features(
            fake_extract
        )

        self.assertIsNone(stem_features["original"])
        self.assertEqual(stem_features["vocals"], {"schemaVersion": "stem-audio-features/v1"})
        self.assertEqual(results, {"vocals": "rel_test/trk_test/vocals.mp3"})

    def test_separation_measurement_is_added_to_the_stem_only(self):
        measured = {"vocals": {"levelDb": -3.0, "clarity": 0.9}}
        with patch.object(main, "measure_separation", return_value=measured):
            _, _, stem_features = self._run_separation_with_patched_features(
                lambda path: {"schemaVersion": "stem-audio-features/v1"}
            )

        self.assertEqual(stem_features["vocals"]["separation"], measured["vocals"])
        self.assertNotIn("separation", stem_features["original"])

    def test_separation_measurement_failure_does_not_fail_the_track(self):
        with patch.object(main, "measure_separation", side_effect=ValueError("bad")):
            _, results, stem_features = self._run_separation_with_patched_features(
                lambda path: {"schemaVersion": "stem-audio-features/v1"}
            )

        self.assertNotIn("separation", stem_features["vocals"])
        self.assertEqual(results, {"vocals": "rel_test/trk_test/vocals.mp3"})


class SeparationSettingsTest(unittest.TestCase):
    def test_default_model_is_todays_and_the_other_one_is_opt_in(self):
        self.assertEqual(main.separation_model(""), "htdemucs_6s")
        self.assertEqual(main.separation_model(" SCNet-Large "), "scnet_large")
        with self.assertRaises(ValueError):
            main.separation_model("htdemucs_ft")
        self.assertEqual(main.SEPARATION_MODEL, "htdemucs_6s")
        self.assertEqual(main.SEPARATION_MODELS["scnet_large"], ("scnet-large", ("vocals", "drums", "bass", "other")))

    def test_scnet_never_falls_back_to_cpu_unless_asked(self):
        with patch.object(main, "demucs_devices_to_try", return_value=["cuda", "cpu"]):
            self.assertEqual(main.separation_devices_to_try(), ["cuda", "cpu"])
            with patch.object(main, "SEPARATION_MODEL", "scnet_large"):
                self.assertEqual(main.separation_devices_to_try(), ["cuda"])
        with (
            patch.object(main, "SEPARATION_MODEL", "scnet_large"),
            patch.object(main, "demucs_devices_to_try", return_value=["cpu"]),
        ):
            with self.assertRaises(RuntimeError):
                main.separation_devices_to_try()
            with patch.object(main, "DEMUCS_DEVICE", "cpu"):
                self.assertEqual(main.separation_devices_to_try(), ["cpu"])

    def test_separation_command_per_model(self):
        demucs = main.separation_command(Path("/in/track.wav"), Path("/out"), "cpu")
        self.assertEqual(demucs[:5], ["demucs", "-n", "htdemucs_6s", "-d", "cpu"])
        with patch.object(main, "SEPARATION_MODEL", "scnet_large"):
            scnet = main.separation_command(Path("/in/track.wav"), Path("/out"), "cuda")
        self.assertTrue(scnet[1].endswith("scnet_separate.py"))
        self.assertEqual(scnet[2:], ["--device", "cuda", "--out", "/out", "/in/track.wav"])
        self.assertNotIn("--shifts", scnet)

    def test_defaults_match_the_demucs_command_line(self):
        self.assertEqual(main.demucs_shifts(""), 1)
        self.assertEqual(main.demucs_overlap(""), 0.25)
        self.assertEqual(main.stem_output_format(""), "mp3")
        self.assertEqual(main.SEPARATION_MODEL_ID, "demucs-htdemucs-6s")

    def test_valid_values_are_read(self):
        self.assertEqual(main.demucs_shifts("4"), 4)
        self.assertEqual(main.demucs_overlap("0.5"), 0.5)
        self.assertEqual(main.stem_output_format(" FLAC "), "flac")

    def test_wrong_values_are_refused(self):
        for read, values in (
            (main.demucs_shifts, ("0", "6", "two", "1.5")),
            (main.demucs_overlap, ("-0.1", "1", "nan", "half")),
            (main.stem_output_format, ("wav", "ogg")),
        ):
            for value in values:
                with self.subTest(read=read.__name__, value=value):
                    with self.assertRaises(ValueError):
                        read(value)

    def test_settings_reach_the_demucs_command(self):
        commands = []

        async def fake_exec(*args, **_kwargs):
            commands.append(list(args))
            raise RuntimeError("stop here")

        with (
            tempfile.TemporaryDirectory() as temp_dir,
            patch.object(main, "DEMUCS_SHIFTS", 3),
            patch.object(main, "DEMUCS_OVERLAP", 0.5),
            patch.object(main.asyncio, "create_subprocess_exec", fake_exec),
        ):
            with self.assertRaises(RuntimeError):
                asyncio.run(
                    main.run_demucs_attempt(Path("in.wav"), temp_dir, "cpu", "rel_test", "trk_test")
                )
        command = commands[0]
        self.assertEqual(command[command.index("--shifts") + 1], "3")
        self.assertEqual(command[command.index("--overlap") + 1], "0.5")

    def test_flac_output_is_stored_and_uploaded_as_flac(self):
        uploads = []

        async def fake_attempt(input_path, temp_dir, device, **_kwargs):
            out = Path(temp_dir) / "demucs-cpu"
            stems = out / main.DEMUCS_MODEL / input_path.stem
            stems.mkdir(parents=True)
            (stems / "vocals.wav").write_bytes(b"fake")
            return 0, "", out

        class FakeFfmpegProcess:
            returncode = 0

            async def wait(self):
                return None

        async def fake_exec(*args, **_kwargs):
            self.assertIn("flac", args)
            Path(args[-1]).write_bytes(b"fake flac")
            return FakeFfmpegProcess()

        def fake_upload(local_path, gcs_key, content_type):
            uploads.append((local_path.name, gcs_key, content_type))
            return f"https://storage.googleapis.com/bucket/{gcs_key}"

        with (
            tempfile.TemporaryDirectory() as temp_dir,
            patch.object(main, "STEM_OUTPUT_FORMAT", "flac"),
            patch.object(main, "STORAGE_MODE", "gcs"),
            patch.object(main, "GCS_BUCKET", "bucket"),
            patch.object(main, "demucs_devices_to_try", return_value=["cpu"]),
            patch.object(main, "run_demucs_attempt", fake_attempt),
            patch.object(main, "upload_to_gcs", fake_upload),
            patch.object(main, "extract_stem_features", return_value={}),
            patch.object(main.asyncio, "create_subprocess_exec", fake_exec),
        ):
            input_path = Path(temp_dir) / "track_test.wav"
            input_path.write_bytes(b"fake")
            results, _ = asyncio.run(
                main.run_demucs_separation(input_path, temp_dir, "rel_test", "trk_test")
            )
        self.assertEqual(len(uploads), 1)
        self.assertEqual(uploads[0][0], "vocals.flac")
        self.assertEqual(uploads[0][2], "audio/flac")
        self.assertTrue(results["vocals"].endswith("/vocals.flac"))


class AudioRevisionTest(unittest.TestCase):
    REVISION_ONE = "11111111-1111-4111-8111-111111111111"
    REVISION_TWO = "22222222-2222-4222-8222-222222222222"

    def test_audio_revision_validation_rejects_unsafe_values(self):
        self.assertIsNone(main.validate_audio_revision(None))
        self.assertEqual(
            main.validate_audio_revision(self.REVISION_ONE), self.REVISION_ONE
        )
        for unsafe in ("../../escape", "not-a-uuid", "", 123, {"id": "x"}):
            with self.subTest(unsafe=unsafe), self.assertRaises(ValueError):
                main.validate_audio_revision(unsafe)
        with self.assertRaises(ValueError):
            main.local_stem_directory(
                Path("/outputs"), "../escape", "trk_test", self.REVISION_ONE
            )

    def test_audio_mime_types_keep_the_source_file_suffix(self):
        self.assertEqual(main.audio_file_extension("audio/mpeg"), ".mp3")
        self.assertEqual(main.audio_file_extension("audio/flac"), ".flac")
        self.assertEqual(main.audio_file_extension("audio/wav"), ".wav")
        self.assertEqual(main.audio_file_extension("audio/flac; codecs=lossless"), ".flac")

    def test_output_namespaces_isolate_revisions_and_preserve_legacy_paths(self):
        base_dir = Path("/outputs")
        first_dir = main.local_stem_directory(
            base_dir, "rel_test", "trk_test", self.REVISION_ONE
        )
        second_dir = main.local_stem_directory(
            base_dir, "rel_test", "trk_test", self.REVISION_TWO
        )

        self.assertEqual(first_dir, base_dir / "rel_test" / "trk_test" / self.REVISION_ONE)
        self.assertNotEqual(first_dir, second_dir)
        self.assertEqual(
            main.gcs_stem_key("rel_test", "trk_test", "vocals.mp3", self.REVISION_ONE),
            f"stems/rel_test/trk_test/{self.REVISION_ONE}/vocals.mp3",
        )
        self.assertEqual(
            main.local_stem_uri("rel_test", "trk_test", "vocals.mp3", self.REVISION_ONE),
            f"rel_test/trk_test/{self.REVISION_ONE}/vocals.mp3",
        )

        # Tokenless jobs keep the path shape used by existing workers.
        self.assertEqual(
            main.local_stem_directory(base_dir, "rel_test", "trk_test"),
            base_dir / "rel_test" / "trk_test",
        )
        self.assertEqual(
            main.gcs_stem_key("rel_test", "trk_test", "vocals.mp3"),
            "stems/rel_test/trk_test/vocals.mp3",
        )
        self.assertEqual(
            main.local_stem_uri("rel_test", "trk_test", "vocals.mp3"),
            "rel_test/trk_test/vocals.mp3",
        )

    def test_http_separate_accepts_optional_revision_and_echoes_it(self):
        seen_revisions = []

        async def fake_run_demucs_separation(
            input_path,
            temp_dir,
            release_id,
            track_id,
            callback_url=None,
            audio_revision=None,
        ):
            seen_revisions.append(audio_revision)
            return {"vocals": "rel_test/trk_test/vocals.mp3"}, {}

        operation = main.app.openapi()["paths"]["/separate/{release_id}/{track_id}"]["post"]
        query_parameters = {parameter["name"]: parameter for parameter in operation["parameters"]}
        self.assertEqual(query_parameters["audioRevision"]["in"], "query")

        fake_file = types.SimpleNamespace(filename="track.wav")
        with (
            patch.object(main, "save_upload_capped"),
            patch.object(main, "run_demucs_separation", fake_run_demucs_separation),
        ):
            tokenized = asyncio.run(
                main.separate_audio(
                    "rel_test", "trk_test", fake_file, None, self.REVISION_ONE
                )
            )
            legacy = asyncio.run(
                main.separate_audio("rel_test", "trk_test", fake_file, None, None)
            )
            with self.assertRaises(main.HTTPException) as error:
                asyncio.run(
                    main.separate_audio(
                        "rel_test", "trk_test", fake_file, None, "not-a-uuid"
                    )
                )

        self.assertEqual(tokenized["audioRevision"], self.REVISION_ONE)
        self.assertNotIn("audioRevision", legacy)
        self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(seen_revisions, [self.REVISION_ONE, None])

    def test_progress_callback_includes_audio_revision(self):
        callback_payloads = []

        class FakeStdout:
            async def readline(self):
                return b""

        class FakeStderr:
            def __init__(self):
                self.chunks = [b"42%|", b""]

            async def read(self, _size):
                return self.chunks.pop(0)

        class FakeProcess:
            returncode = 0
            stdout = FakeStdout()
            stderr = FakeStderr()

            async def wait(self):
                return None

        async def fake_create_subprocess_exec(*_args, **_kwargs):
            return FakeProcess()

        class FakeAsyncClient:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            async def post(self, _url, json=None, **_kwargs):
                callback_payloads.append(json)

        with (
            tempfile.TemporaryDirectory() as temp_dir,
            patch.object(main.asyncio, "create_subprocess_exec", fake_create_subprocess_exec),
            patch.object(main.httpx, "AsyncClient", FakeAsyncClient),
        ):
            asyncio.run(
                main.run_demucs_attempt(
                    Path(temp_dir) / "track.wav",
                    temp_dir,
                    "cpu",
                    "rel_test",
                    "trk_test",
                    "http://backend",
                    self.REVISION_ONE,
                )
            )

        self.assertEqual(
            callback_payloads,
            [{"progress": 42, "audioRevision": self.REVISION_ONE}],
        )

    def test_fingerprint_callback_includes_audio_revision(self):
        captured = {}

        class FakeResponse:
            status_code = 200
            text = ""

            def json(self):
                return {"quarantined": False}

        class FakeAsyncClient:
            def __init__(self, *_args, **_kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            async def post(self, url, json=None, **_kwargs):
                captured["url"] = url
                captured["payload"] = json
                return FakeResponse()

        with patch.object(main.httpx, "AsyncClient", FakeAsyncClient):
            result = asyncio.run(
                main.submit_fingerprint(
                    "http://backend",
                    "rel_test",
                    "trk_test",
                    1.25,
                    "123,456",
                    "fingerprint-hash",
                    self.REVISION_ONE,
                )
            )

        self.assertEqual(result, {"quarantined": False})
        self.assertEqual(
            captured["payload"]["audioRevision"], self.REVISION_ONE
        )

    def test_fingerprint_submission_failure_fails_closed(self):
        """#3010: a refused or unreachable audio check stops the job."""

        class RefusedResponse:
            status_code = 500
            text = "boom"

        class FakeAsyncClient:
            def __init__(self, *_args, **_kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            async def post(self, *_args, **_kwargs):
                return RefusedResponse()

        class UnreachableClient(FakeAsyncClient):
            async def post(self, *_args, **_kwargs):
                raise OSError("connection refused")

        for client in (FakeAsyncClient, UnreachableClient):
            with self.subTest(client=client.__name__):
                with patch.object(main.httpx, "AsyncClient", client):
                    with self.assertRaises(main.FingerprintCheckError):
                        asyncio.run(
                            main.submit_fingerprint(
                                "http://backend", "rel_test", "trk_test", 1.0, "1,2", "hash"
                            )
                        )

    def test_missing_fingerprint_fails_closed_unless_turned_off(self):
        """#3010: no fingerprint means no audio check, so no separation."""
        separated = []

        async def fake_download(_uri, dest_path):
            dest_path.write_bytes(b"fake audio")

        async def fake_run_demucs_separation(*_args, **_kwargs):
            separated.append(True)
            raise RuntimeError("stop after the check")

        message = {
            "jobId": "job_test",
            "releaseId": "rel_test",
            "trackId": "trk_test",
            "originalStemUri": "https://example.test/audio.flac",
            "mimeType": "audio/flac",
            "callbackUrl": "http://backend",
        }
        with (
            patch.object(main, "download_audio", fake_download),
            patch.object(main, "generate_fingerprint", return_value=(0.0, "", "")),
            patch.object(main, "run_demucs_separation", fake_run_demucs_separation),
        ):
            with patch.dict(os.environ, {"FINGERPRINT_REQUIRED": "true"}):
                with self.assertRaises(main.FingerprintCheckError):
                    asyncio.run(main.process_pubsub_message(dict(message)))
            self.assertEqual(separated, [])
            with patch.dict(os.environ, {"FINGERPRINT_REQUIRED": "false"}):
                with self.assertRaises(RuntimeError):
                    asyncio.run(main.process_pubsub_message(dict(message)))
            self.assertEqual(separated, [True])

    def test_pubsub_completed_and_quarantined_results_echo_audio_revision(self):
        published = []

        class FakeFuture:
            def result(self):
                return "message-id"

        class FakePublisher:
            def topic_path(self, project, topic):
                return f"{project}/{topic}"

            def publish(self, _topic_path, data, **_attributes):
                published.append(json.loads(data))
                return FakeFuture()

        fake_google = types.ModuleType("google")
        fake_google.__path__ = []
        fake_cloud = types.ModuleType("google.cloud")
        fake_cloud.__path__ = []
        fake_pubsub = types.ModuleType("google.cloud.pubsub_v1")
        fake_pubsub.PublisherClient = FakePublisher
        fake_cloud.pubsub_v1 = fake_pubsub
        fake_google.cloud = fake_cloud

        downloaded_suffixes = []

        async def fake_download(_uri, dest_path):
            downloaded_suffixes.append(dest_path.suffix)
            dest_path.write_bytes(b"fake audio")

        for quarantined in (False, True):
            with self.subTest(quarantined=quarantined):
                published.clear()
                downloaded_suffixes.clear()

                async def fake_submit_fingerprint(*args, **kwargs):
                    self.assertEqual(args[-1], self.REVISION_ONE)
                    return {"quarantined": quarantined, "reason": "duplicate"}

                async def fake_run_demucs_separation(*_args, **kwargs):
                    self.assertEqual(kwargs["audio_revision"], self.REVISION_ONE)
                    return {"vocals": "rel_test/trk_test/vocals.mp3"}, {}

                with (
                    patch.dict(
                        sys.modules,
                        {
                            "google": fake_google,
                            "google.cloud": fake_cloud,
                            "google.cloud.pubsub_v1": fake_pubsub,
                        },
                    ),
                    patch.object(main, "download_audio", fake_download),
                    patch.object(main, "generate_fingerprint", return_value=(2.0, "raw", "hash")),
                    patch.object(main, "submit_fingerprint", fake_submit_fingerprint),
                    patch.object(main, "run_demucs_separation", fake_run_demucs_separation),
                ):
                    asyncio.run(
                        main.process_pubsub_message(
                            {
                                "jobId": "job_test",
                                "releaseId": "rel_test",
                                "trackId": "trk_test",
                                "originalStemUri": "https://example.test/audio.flac",
                                "mimeType": "audio/flac",
                                "audioRevision": self.REVISION_ONE,
                                "callbackUrl": "http://backend",
                                "originalStemMeta": {
                                    "mimeType": "audio/flac",
                                    "storageProvider": "gcs",
                                },
                            }
                        )
                    )

                self.assertEqual(len(published), 1)
                self.assertEqual(published[0]["audioRevision"], self.REVISION_ONE)
                self.assertEqual(downloaded_suffixes, [".flac"])
                if quarantined:
                    self.assertEqual(published[0]["status"], "quarantined")
                else:
                    self.assertEqual(published[0]["status"], "completed")
                    self.assertEqual(published[0]["separationModel"], "demucs-htdemucs-6s")
                    self.assertEqual(
                        published[0]["originalStemMeta"]["mimeType"], "audio/flac"
                    )

    def test_failed_result_echoes_audio_revision(self):
        published = []

        class FakeFuture:
            def result(self):
                return "message-id"

        class FakePublisher:
            def topic_path(self, project, topic):
                return f"{project}/{topic}"

            def publish(self, _topic_path, data, **_attributes):
                published.append(json.loads(data))
                return FakeFuture()

        fake_google = types.ModuleType("google")
        fake_google.__path__ = []
        fake_cloud = types.ModuleType("google.cloud")
        fake_cloud.__path__ = []
        fake_pubsub = types.ModuleType("google.cloud.pubsub_v1")
        fake_pubsub.PublisherClient = FakePublisher
        fake_cloud.pubsub_v1 = fake_pubsub
        fake_google.cloud = fake_cloud

        with patch.dict(
            sys.modules,
            {
                "google": fake_google,
                "google.cloud": fake_cloud,
                "google.cloud.pubsub_v1": fake_pubsub,
            },
        ):
            self.assertTrue(
                main.publish_failure_result(
                    {
                        "jobId": "job_test",
                        "releaseId": "rel_test",
                        "trackId": "trk_test",
                        "audioRevision": self.REVISION_ONE,
                    },
                    RuntimeError("separation failed"),
                )
            )

        self.assertEqual(published[0]["status"], "failed")
        self.assertEqual(published[0]["audioRevision"], self.REVISION_ONE)

    def test_consumer_nacks_input_when_failure_result_publish_is_rejected(self):
        result_calls = []

        class FakeFuture:
            def result(self):
                result_calls.append(True)
                raise RuntimeError("Pub/Sub rejected the message")

        class FakePublisher:
            def topic_path(self, project, topic):
                return f"{project}/{topic}"

            def publish(self, *_args, **_kwargs):
                return FakeFuture()

        class FakeMessage:
            data = json.dumps({
                "jobId": "job_test",
                "releaseId": "rel_test",
                "trackId": "trk_test",
                "audioRevision": self.REVISION_ONE,
            }).encode("utf-8")

            def __init__(self):
                self.acks = 0
                self.nacks = 0

            def ack(self):
                self.acks += 1

            def nack(self):
                self.nacks += 1

        message = FakeMessage()

        class FakeStreamingPullFuture:
            def result(self):
                return None

        class FakeSubscriber:
            def subscription_path(self, *_args):
                return "project/subscription"

            def subscribe(self, _subscription_path, callback, **_kwargs):
                callback(message)
                return FakeStreamingPullFuture()

        class FakeFlowControl:
            def __init__(self, **_kwargs):
                pass

        fake_google = types.ModuleType("google")
        fake_google.__path__ = []
        fake_cloud = types.ModuleType("google.cloud")
        fake_cloud.__path__ = []
        fake_pubsub = types.ModuleType("google.cloud.pubsub_v1")
        fake_pubsub.PublisherClient = FakePublisher
        fake_pubsub.SubscriberClient = FakeSubscriber
        fake_pubsub.types = types.SimpleNamespace(FlowControl=FakeFlowControl)
        fake_pubsub_types = types.ModuleType("google.cloud.pubsub_v1.types")
        fake_pubsub_types.FlowControl = FakeFlowControl
        fake_cloud.pubsub_v1 = fake_pubsub
        fake_google.cloud = fake_cloud

        async def fail_processing(_data):
            raise RuntimeError("Demucs failed")

        with patch.dict(
            sys.modules,
            {
                "google": fake_google,
                "google.cloud": fake_cloud,
                "google.cloud.pubsub_v1": fake_pubsub,
                "google.cloud.pubsub_v1.types": fake_pubsub_types,
            },
        ):
            with patch.object(main, "process_pubsub_message", fail_processing):
                main.pubsub_consumer_loop()

        self.assertEqual(message.acks, 0)
        self.assertEqual(message.nacks, 1)
        self.assertEqual(result_calls, [True])

    def test_run_demucs_separation_retries_any_cuda_failure_before_raising(self):
        with tempfile.TemporaryDirectory() as temp_dir_name:
            temp_dir = Path(temp_dir_name)
            input_path = temp_dir / "track_test.wav"
            input_path.write_bytes(b"fake wav")
            attempts = []

            async def fake_run_demucs_attempt(
                input_path: Path,
                temp_dir: str,
                device: str,
                release_id: str,
                track_id: str,
                callback_url=None,
                audio_revision=None,
            ):
                attempts.append(device)
                return 1, "RuntimeError: invalid audio stream", Path(temp_dir) / f"demucs-{device}"

            with (
                patch.object(main, "STORAGE_MODE", "local"),
                patch.object(main, "OUTPUT_BASE_DIR", temp_dir / "outputs"),
                patch.object(main, "demucs_devices_to_try", return_value=["cuda", "cpu"]),
                patch.object(main, "run_demucs_attempt", fake_run_demucs_attempt),
            ):
                with self.assertRaisesRegex(RuntimeError, "Demucs processing failed on cpu"):
                    asyncio.run(
                        main.run_demucs_separation(
                            input_path=input_path,
                            temp_dir=str(temp_dir),
                            release_id="rel_test",
                            track_id="trk_test",
                        )
                    )

            self.assertEqual(attempts, ["cuda", "cpu"])


class AnalysisMessageTest(unittest.TestCase):
    def setUp(self):
        self.published = []
        self.attributes = []
        published = self.published
        attributes = self.attributes

        class FakeFuture:
            def result(self):
                return "message-id"

        class FakePublisher:
            def topic_path(self, project, topic):
                return f"{project}/{topic}"

            def publish(self, _topic_path, data, **attrs):
                published.append(json.loads(data))
                attributes.append(attrs)
                return FakeFuture()

        fake_google = types.ModuleType("google")
        fake_google.__path__ = []
        fake_cloud = types.ModuleType("google.cloud")
        fake_cloud.__path__ = []
        fake_pubsub = types.ModuleType("google.cloud.pubsub_v1")
        fake_pubsub.PublisherClient = FakePublisher
        fake_cloud.pubsub_v1 = fake_pubsub
        fake_google.cloud = fake_cloud
        patcher = patch.dict(
            sys.modules,
            {
                "google": fake_google,
                "google.cloud": fake_cloud,
                "google.cloud.pubsub_v1": fake_pubsub,
            },
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    @staticmethod
    def message(stems):
        return {"kind": "analyze", "jobId": "analyze_1_abcd1234", "stems": stems}

    @staticmethod
    async def fake_download(_uri, dest_path):
        dest_path.write_bytes(b"fake audio")

    def test_mixed_batch_publishes_one_result_with_per_stem_errors(self):
        def fake_extract(path):
            self.assertEqual(path.name, "analyze.mp3")
            if not hasattr(fake_extract, "calls"):
                fake_extract.calls = 0
            fake_extract.calls += 1
            if fake_extract.calls == 2:
                raise RuntimeError("decode failed " + "x" * 500)
            return {"bpm": 120.0}

        with (
            patch.object(main, "download_audio", self.fake_download),
            patch.object(main, "extract_stem_features", fake_extract),
        ):
            asyncio.run(
                main.process_analysis_message(
                    self.message(
                        [
                            {"stemId": "stem_a", "uri": "https://example.test/a.mp3"},
                            {"stemId": "stem_b", "uri": "https://example.test/b.mp3", "mimeType": "audio/mpeg"},
                        ]
                    )
                )
            )

        self.assertEqual(len(self.published), 1)
        msg = self.published[0]
        self.assertEqual(msg["kind"], "analysis")
        self.assertEqual(msg["status"], "completed")
        self.assertEqual(msg["jobId"], "analyze_1_abcd1234")
        self.assertEqual(self.attributes[0], {"jobId": "analyze_1_abcd1234", "kind": "analysis"})
        self.assertEqual(msg["results"][0], {"stemId": "stem_a", "features": {"bpm": 120.0}})
        self.assertEqual(msg["results"][1]["stemId"], "stem_b")
        self.assertIsNone(msg["results"][1]["features"])
        self.assertTrue(msg["results"][1]["error"].startswith("decode failed"))
        self.assertLessEqual(len(msg["results"][1]["error"]), 300)

    def test_process_pubsub_message_routes_analyze_kind(self):
        with (
            patch.object(main, "download_audio", self.fake_download),
            patch.object(main, "extract_stem_features", return_value={"bpm": 90.0}),
            patch.object(main, "generate_fingerprint") as fingerprint,
            patch.object(main, "run_demucs_separation") as separation,
        ):
            asyncio.run(
                main.process_pubsub_message(
                    self.message([{"stemId": "stem_a", "uri": "https://example.test/a.mp3"}])
                )
            )

        fingerprint.assert_not_called()
        separation.assert_not_called()
        self.assertEqual(len(self.published), 1)
        self.assertEqual(self.published[0]["kind"], "analysis")

    def test_invalid_messages_raise_value_error(self):
        good = {"stemId": "stem_a", "uri": "https://example.test/a.mp3"}
        cases = {
            "empty stems": self.message([]),
            "too many stems": self.message([dict(good) for _ in range(main.MAX_ANALYSIS_STEMS + 1)]),
            "unsafe stemId": self.message([{"stemId": "../x", "uri": "https://example.test/a.mp3"}]),
            "missing uri": self.message([{"stemId": "stem_a"}]),
            "missing jobId": {"kind": "analyze", "stems": [good]},
        }
        for name, message in cases.items():
            with self.subTest(name), self.assertRaises(ValueError):
                asyncio.run(main.process_analysis_message(message))
        self.assertEqual(self.published, [])

    def test_oversized_download_is_a_per_stem_error(self):
        with (
            patch.object(main, "download_audio", self.fake_download),
            patch.object(main, "MAX_UPLOAD_BYTES", 4),
            patch.object(main, "extract_stem_features") as extract,
        ):
            asyncio.run(
                main.process_analysis_message(
                    self.message([{"stemId": "stem_a", "uri": "https://example.test/a.mp3"}])
                )
            )

        extract.assert_not_called()
        result = self.published[0]["results"][0]
        self.assertIsNone(result["features"])
        self.assertIn("upload limit", result["error"])

    def test_failure_result_for_analyze_message_is_analysis_shaped(self):
        self.assertTrue(
            main.publish_failure_result(
                self.message([]), ValueError("e" * 500)
            )
        )

        msg = self.published[0]
        self.assertEqual(msg["kind"], "analysis")
        self.assertEqual(msg["status"], "failed")
        self.assertEqual(msg["jobId"], "analyze_1_abcd1234")
        self.assertEqual(len(msg["error"]), 300)
        self.assertNotIn("releaseId", msg)


if __name__ == "__main__":
    unittest.main()
