"""The code health check finds unused files, files past their size limit and import loops."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "check-code-health.py"
spec = importlib.util.spec_from_file_location("check_code_health", SCRIPT)
health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(health)


class CodeHealthTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def test_only_files_nobody_imports_are_unused(self):
        self.write("web/src/app/song/page.tsx", 'import Card from "@/components/Card";\nconst Late = () => import("../../components/Late");\n')
        self.write("web/src/components/Card.tsx", 'export { size } from "./shape";\n')
        self.write("web/src/components/shape/index.ts", "export const size = 1;\n")
        self.write("web/src/components/Late.tsx", "")
        self.write("web/src/components/Forgotten.tsx", "")
        self.write("web/src/lib/onlyTested.ts", "")
        self.write("web/src/lib/onlyTested.test.ts", 'import "./onlyTested";\n')
        self.write("backend/src/main.ts", 'import "./app";\n')
        self.write("backend/src/app.ts", "")
        files = health.source_files(self.root)
        self.assertEqual(health.unused_files(self.root, files), ["web/src/components/Forgotten.tsx"])

    def test_a_long_file_keeps_its_own_limit_until_it_is_split(self):
        self.write("web/src/a.ts", "\n" * (health.MAX_LINES + 1))
        self.write("web/src/b.ts", "\n" * 10)
        files = health.source_files(self.root)
        self.assertEqual(len(health.size_problems(self.root, files, {})), 1)
        self.assertEqual(health.size_problems(self.root, files, {"web/src/a.ts": health.MAX_LINES + 100}), [])
        self.assertIn("Remove it from LONG_FILES", health.size_problems(self.root, ["web/src/b.ts"], {"web/src/b.ts": 3000})[0])
        self.assertIn("does not exist", health.size_problems(self.root, [], {"web/src/gone.ts": 3000})[0])

    def test_a_loop_counts_only_when_the_files_load_each_other(self):
        self.write("web/src/a.ts", 'import {\n  one,\n  type Two,\n} from "./b";\n')
        self.write("web/src/b.ts", 'export * from "@/c";\n')
        self.write("web/src/c.ts", 'import "./a";\n')
        self.write("web/src/d.ts", 'import type { E } from "./e";\nimport { type F } from "./e";\nconst later = () => import("./e");\n')
        self.write("web/src/e.ts", 'import { d } from "./d";\nexport const path = "./d";\n')
        loops = health.import_loops(self.root, health.source_files(self.root))
        self.assertEqual(loops, [["web/src/a.ts", "web/src/b.ts", "web/src/c.ts", "web/src/a.ts"]])

    def test_the_repository_passes(self):
        self.assertEqual(health.main(), 0)


if __name__ == "__main__":
    unittest.main()
