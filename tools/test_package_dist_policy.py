"""Exercise the release boundary with small streamed archives, never an App."""
import hashlib
import io
from pathlib import Path
import sys
import unittest
import zipfile

sys.dont_write_bytecode = True
TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
from package_dist_policy import LOCAL_DEBUG_MAPS, include_runtime_dist


class RuntimeDistPolicyTests(unittest.TestCase):
    def test_archive_retains_runtime_bytes_and_excludes_only_local_debug_maps(self):
        runtime = {
            'main.cjs': b"require('electron');\n//# sourceMappingURL=main.cjs.map\n",
            'renderer/renderer.js': b'export const ready = true;\n',
            'renderer/wasm/vision_wasm_internal.wasm': b'\x00asmfixture',
            'native-motion/native_worker.py': b'# worker fixture\n',
            'build-info.json': b'{"buildHash":"fixture"}\n',
            'future/runtime.map': b'unknown runtime asset preserved',
        }
        inputs = {**runtime, **{name: b'local debug source map' for name in LOCAL_DEBUG_MAPS}}
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            for name, data in inputs.items():
                if include_runtime_dist(name):
                    archive.writestr(name, data)
        with zipfile.ZipFile(io.BytesIO(buffer.getvalue())) as archive:
            self.assertEqual(set(archive.namelist()), set(runtime))
            for name, expected in runtime.items():
                self.assertEqual(hashlib.sha256(archive.read(name)).digest(), hashlib.sha256(expected).digest())
        self.assertEqual(len(inputs) - len(runtime), 5)

    def test_noncanonical_paths_cannot_bypass_the_explicit_policy(self):
        for name in ('', '/main.cjs', '../main.cjs.map', 'renderer/../main.cjs.map', './main.cjs.map', 'renderer\\renderer.js.map'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                include_runtime_dist(name)


if __name__ == '__main__':
    unittest.main()
