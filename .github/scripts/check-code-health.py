#!/usr/bin/env python3
"""Keep the code base from filling up again.

Three checks on web/src and backend/src:

* every source file is imported by another one (a test counts), or is an entry
  point;
* no source file grows past its size limit. The limit is MAX_LINES; the files
  that were already longer have their own limit below, which only goes down;
* no files import each other in a loop, because what such a file gets depends on
  which one loads first. Type-only imports are gone at run time and do not count.

Unused variables and imports are caught by `noUnusedLocals` in the tsconfigs.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAX_LINES = 2000

# Longer than MAX_LINES when this check arrived. Lower a number when a file is
# split; do not raise one, move code out instead.
LONG_FILES = {
    "backend/src/modules/analytics/analytics_domain_event_bridge.service.ts": 2100,
    "backend/src/modules/contracts/contracts.service.ts": 3700,
    "backend/src/modules/contracts/metadata.controller.ts": 2800,
    "backend/src/modules/shows/shows.service.ts": 4000,
    "backend/src/scripts/scene_scout_acceptance.ts": 2100,
    "backend/src/tests/catalog.integration.spec.ts": 3200,
    "backend/src/tests/shows.service.integration.spec.ts": 2400,
    "web/src/app/release/[id]/page.tsx": 2900,
    "web/src/components/agent/AgentSessionPanel.test.tsx": 2500,
    "web/src/components/remix/RemixStudioEditor.test.tsx": 3500,
    "web/src/components/remix/RemixStudioEditor.tsx": 3200,
    "web/src/contracts_abi/index.ts": 2100,
    "web/src/hooks/useContracts.ts": 2600,
    "web/src/lib/api.test.ts": 2500,
    "web/src/lib/playerContext.tsx": 2300,
    "web/src/lib/remixAudioPreview.test.ts": 2900,
    "web/src/styles/home-nextgen.css": 2200,
    "web/src/styles/punchline.css": 2100,
    "web/src/styles/resonance.css": 2300,
    "web/src/styles/shows.css": 4600,
}

# Started by a tool, a framework or a person, so nothing imports them.
ENTRY_POINTS = [
    r"web/src/app/(.*/)?(page|layout|route|not-found|error|global-error|loading|template|manifest|robots|sitemap|opengraph-image|twitter-image|icon|apple-icon)\.tsx?",
    r"web/src/(proxy|instrumentation-client|instrumentation)\.ts",
    r"web/src/i18n/(request|testSetup)\.ts",
    r"web/src/testing/styledJsxCss\.ts",
    r"backend/src/main\.ts",
    r"backend/src/scripts/.*",
    r"backend/src/tests/.*",
]
TEST = re.compile(r"\.(test|spec)\.tsx?$|\.d\.ts$")
IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|\bnew URL\(\s*)["']((?:\.|@/)[^"']*)["']""")

STATEMENT = re.compile(
    r"""^(?:import\s+(?!type\b)(?:([^;"'()]*?)\s*\bfrom\s*)?|export\s+(?!type\b)(\*[^;"']*?|\{[^}]*\})\s*from\s*)["']((?:\.|@/)[^"']*)["']""",
    re.MULTILINE,
)


def source_files(root: Path) -> list[str]:
    found = []
    for base in ("web/src", "backend/src"):
        for path in (root / base).rglob("*"):
            if path.suffix in {".ts", ".tsx", ".css"} and "generated" not in path.parts and "node_modules" not in path.parts:
                found.append(path.relative_to(root).as_posix())
    return sorted(found)


def resolve(importer: str, target: str, files: set[str]) -> str | None:
    base = "web/src/" + target[2:] if target.startswith("@/") else os.path.normpath(f"{os.path.dirname(importer)}/{target}")
    stem = re.sub(r"\.jsx?$", "", base)
    for name in (base, *(f"{stem}{end}" for end in (".ts", ".tsx", "/index.ts", "/index.tsx"))):
        if name in files:
            return name
    return None


def unused_files(root: Path, files: list[str]) -> list[str]:
    known = set(files)
    # Scripts and browser tests outside src may import source files too.
    readers = files + [
        path.relative_to(root).as_posix()
        for base in ("web/tests", "web/scripts", "backend/scripts", "backend/prisma", "desktop")
        for path in (root / base).rglob("*")
        if path.suffix in {".ts", ".tsx", ".mjs", ".js", ".cjs"} and "node_modules" not in path.parts
    ]
    used = set()
    for importer in readers:
        text = (root / importer).read_text(encoding="utf-8", errors="ignore")
        for target in IMPORT.findall(text):
            hit = resolve(importer, target, known)
            if hit and hit != importer:
                used.add(hit)
    entries = [re.compile(pattern) for pattern in ENTRY_POINTS]
    return [
        name for name in files
        if name.endswith((".ts", ".tsx")) and name not in used and not TEST.search(name)
        and not any(entry.fullmatch(name) for entry in entries)
    ]


def size_problems(root: Path, files: list[str], long_files: dict[str, int]) -> list[str]:
    problems = []
    for name in files:
        lines = (root / name).read_text(encoding="utf-8", errors="ignore").count("\n")
        limit = long_files.get(name, MAX_LINES)
        if lines > limit:
            problems.append(f"{name} has {lines} lines, the limit is {limit}. Move code to another file.")
        elif name in long_files and lines <= MAX_LINES:
            problems.append(f"{name} is down to {lines} lines. Remove it from LONG_FILES.")
    problems += [f"{name} is in LONG_FILES but does not exist." for name in long_files if name not in files]
    return problems


def loaded_by(root: Path, name: str, known: set[str]) -> list[str]:
    """The source files that load when this one does."""
    loaded = []
    for imported, exported, target in STATEMENT.findall((root / name).read_text(encoding="utf-8", errors="ignore")):
        names = re.fullmatch(r"\{(.*)\}", (imported or exported).strip(), re.DOTALL)
        if names and all(part.strip().startswith("type ") for part in names[1].split(",") if part.strip()):
            continue
        hit = resolve(name, target, known)
        if hit:
            loaded.append(hit)
    return loaded


def import_loops(root: Path, files: list[str]) -> list[list[str]]:
    known = {name for name in files if name.endswith((".ts", ".tsx")) and not TEST.search(name)}
    graph = {name: loaded_by(root, name, known) for name in sorted(known)}
    loops, done = [], set()
    for start in graph:
        path, steps = [], [(start, iter(graph[start]))] if start not in done else []
        if steps:
            path.append(start)
        while steps:
            name, rest = steps[-1]
            target = next(rest, None)
            if target is None:
                steps.pop()
                path.pop()
                done.add(name)
            elif target in path:
                loops.append(path[path.index(target):] + [target])
            elif target not in done:
                steps.append((target, iter(graph[target])))
                path.append(target)
    return loops


def main(root: Path = ROOT) -> int:
    files = source_files(root)
    problems = [f"{name} is not imported anywhere. Delete it, or use it." for name in unused_files(root, files)]
    problems += size_problems(root, files, LONG_FILES)
    problems += [f"Import loop: {' -> '.join(loop)}. Move what they share to its own file." for loop in import_loops(root, files)]
    for problem in problems:
        print(f"::error::{problem}")
    if not problems:
        print(f"{len(files)} source files checked.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
