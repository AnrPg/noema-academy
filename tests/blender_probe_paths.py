"""The Blender probe's paths (cloud/runner/images/blender/probe/blender_probe.py), on POSIX as on the server and on Windows,
where the Noema Companion runs the same file (docs/adr/084): a home-relative target resolves inside the home only, and the
renders it lists are written with "/" between their parts. Windows is simulated: `os.path` becomes `ntpath` and `os.sep`
"\\" while the module's functions run. No Blender needed (a stand-in `bpy`).

Run: python3 tests/blender_probe_paths.py"""
import ntpath
import os
import posixpath
import sys
import tempfile
import types
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROBE = os.path.join(ROOT, "cloud", "runner", "images", "blender", "probe", "blender_probe.py")


def load():
    """The probe's functions, without its last line (`main()`, which Blender runs)."""
    sys.modules.setdefault("bpy", types.ModuleType("bpy"))
    with open(PROBE, encoding="utf-8") as f:
        src = f.read()
    assert src.endswith("\nmain()\n"), "the probe ends with its call of main()"
    m = types.ModuleType("blender_probe_under_test")
    m.__file__ = PROBE
    exec(compile(src[: -len("main()\n")], PROBE, "exec"), m.__dict__)
    return m


P = load()


class Windows:
    """os as Windows has it, for the module's functions (realpath is ntpath's, which on POSIX only normalises)."""

    def __enter__(self):
        self.patches = [mock.patch.object(P.os, "path", ntpath), mock.patch.object(P.os, "sep", "\\"),
                        mock.patch.object(P.os, "altsep", "/")]
        for p in self.patches:
            p.start()
        return self

    def __exit__(self, *a):
        for p in reversed(self.patches):
            p.stop()


class PosixPaths(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.h = os.path.realpath(self.tmp.name)
        os.makedirs(os.path.join(self.h, "a"))
        self.addCleanup(self.tmp.cleanup)

    def test_inside(self):
        self.assertEqual(P.resolve(self.h, "a/b.blend"), os.path.join(self.h, "a", "b.blend"))
        self.assertEqual(P.resolve(self.h, "b.blend"), os.path.join(self.h, "b.blend"))

    def test_outside(self):
        for rel in ("", "/etc/passwd", "../x.blend", "a/../../x.blend", "a/\x00.blend"):
            self.assertIsNone(P.resolve(self.h, rel), rel)

    def test_a_link_out_of_the_home(self):
        out = tempfile.TemporaryDirectory()
        self.addCleanup(out.cleanup)
        os.symlink(out.name, os.path.join(self.h, "away"))
        self.assertIsNone(P.resolve(self.h, "away/x.blend"))

    def test_a_sibling_with_the_same_prefix_is_outside(self):
        sib = self.h + "-other"
        os.makedirs(sib, exist_ok=True)
        self.addCleanup(os.rmdir, sib)
        os.symlink(sib, os.path.join(self.h, "s"))
        self.assertIsNone(P.resolve(self.h, "s/x.blend"))

    def test_a_backslash_is_a_letter_on_posix(self):
        # as on the server before the Windows fix: "\\" is part of a file name there, not a separator
        self.assertEqual(P.resolve(self.h, "a\\b.blend"), os.path.join(self.h, "a\\b.blend"))

    def test_renders_use_slashes(self):
        d = os.path.join(self.h, "renders", "final")
        os.makedirs(d)
        with open(os.path.join(d, "x.png"), "wb") as f:
            f.write(b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + (2).to_bytes(4, "big") + (3).to_bytes(4, "big") + b"\x08\x02\x00\x00\x00")
        r = P.renders_of(self.h)
        self.assertEqual([x["path"] for x in r], ["renders/final/x.png"])


class WindowsPaths(unittest.TestCase):
    H = "C:\\Users\\ana\\Noema\\task"

    def test_inside(self):
        with Windows():
            self.assertEqual(P.resolve(self.H, "a/b.blend"), self.H + "\\a\\b.blend")
            self.assertEqual(P.resolve(self.H, "b.blend"), self.H + "\\b.blend")
            # a home written in another case is the same folder on Windows
            self.assertEqual(P.resolve(self.H.lower(), "b.blend"), self.H.lower() + "\\b.blend")

    def test_outside(self):
        with Windows():
            for rel in ("..\\x.blend", "a\\..\\..\\x.blend", "../x.blend", "\\x.blend", "/x.blend", "C:\\x.blend",
                        "C:x.blend", "D:/task/x.blend", "\\\\server\\share\\x.blend"):
                self.assertIsNone(P.resolve(self.H, rel), rel)

    def test_a_sibling_with_the_same_prefix_is_outside(self):
        with Windows():
            self.assertEqual(P.resolve(self.H, "x.blend"), self.H + "\\x.blend")
            self.assertIsNone(P.resolve(self.H, "..\\task-other\\x.blend"))

    def test_slashed(self):
        with Windows():
            self.assertEqual(P.slashed("renders\\final\\x.png"), "renders/final/x.png")
        self.assertEqual(P.slashed("renders/final/x.png"), "renders/final/x.png")
        self.assertEqual(P.slashed("a\\b"), "a\\b" if os.sep == "/" else "a/b")


if __name__ == "__main__":
    assert posixpath is os.path or os.name == "nt", "run on POSIX (CI) or Windows"
    unittest.main()
