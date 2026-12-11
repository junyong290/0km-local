"""Check release recovery in temporary directories with the six supplied real source snapshots."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "data"))
import collect
import import_catalog as catalog


class Recovery(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name) / "data"
        self.base.mkdir()
        self.raw = self.base / "raw"
        shutil.copytree(ROOT / "data/raw", self.raw)
        for name, value in (("BASE", self.base), ("RAW", self.raw)):
            change = patch.object(catalog, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.output = self.base / "catalog.json"

    def publish(self, *args):
        with patch.object(sys, "argv", ["import_catalog.py", "--publish", *map(str, args)]), contextlib.redirect_stdout(io.StringIO()):
            catalog.main()

    def test_archive_replay_and_invalid_replacement(self):
        self.publish()
        initial = self.output.read_bytes()
        candidates = self.base / "inbox/example/raw"
        shutil.copytree(self.raw, candidates)
        # Harmless formatting change to a genuine source page simulates a new byte revision.
        source = candidates / "busan.html"
        source.write_bytes(source.read_bytes() + b"\n")
        receipts = candidates / "receipts.json"
        captured = json.loads(receipts.read_bytes())
        captured[source.name]["sha256"] = hashlib.sha256(source.read_bytes()).hexdigest()
        receipts.write_text(json.dumps(captured), encoding="utf8")
        self.publish("--raw-dir", candidates)
        release = self.output.read_bytes()
        after = json.loads(release)
        for record in after:
            referenced = self.base.parent / record["rawObjectUri"]
            self.assertEqual(hashlib.sha256(referenced.read_bytes()).hexdigest(), record["rawSha256"])
        self.assertEqual(6, len(after))
        self.assertEqual([r["sourceId"] for r in json.loads(initial)], [r["sourceId"] for r in after])
        self.assertEqual(1, len(list((self.base / "releases").iterdir())))
        self.publish()
        self.assertEqual(release, self.output.read_bytes())
        source.write_bytes(b"invalid replacement")
        with self.assertRaises(ValueError):
            self.publish("--raw-dir", candidates)
        self.assertEqual(release, self.output.read_bytes())

    def test_partial_collection_retains_healthy_release_and_records_bounded_retries(self):
        self.publish()
        initial = self.output.read_bytes()
        calls = []
        def fetch(req, timeout):
            calls.append(req.full_url)
            if req.full_url.endswith("/timeout"):
                raise HTTPError(req.full_url, 503, "unavailable", {}, None)
            return io.BytesIO(b"working source")
        sources = {"valid.bin": ("https://example.invalid/ok", None), "missing.bin": ("https://example.invalid/timeout", None)}
        with patch.object(collect, "ROOT", self.base), patch.object(collect, "SOURCES", sources), \
             patch.object(collect.request, "urlopen", fetch), patch.object(collect.time, "sleep"), \
             contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
            collect.main()
        self.assertEqual(2, calls.count("https://example.invalid/timeout"))
        report = json.loads(next((self.base / "inbox").glob("*/collection.json")).read_bytes())
        self.assertEqual((2, 1, 503), (report["expected"], report["captured"], report["failed"]["missing.bin"]["code"]))
        self.assertEqual(initial, self.output.read_bytes())


if __name__ == "__main__":
    unittest.main(verbosity=2)
