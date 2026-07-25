#!/usr/bin/env python3
"""Generate docs/graph.json — the file-import graph rendered by graph.html.

Scans tracked Python (backend/) and TS/TSX (web/) sources, resolves in-repo
imports to files, and emits {nodes:[{id}], links:[{source,target}]} with
repo-relative paths as node ids.

External packages (react, alembic, …) are dropped — only edges between files
that exist in the repo are kept. Run from the repo root: python docs/build_graph.py
"""
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def tracked(*globs):
    out = subprocess.run(["git", "ls-files", *globs], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    return [ROOT / p for p in out.split() if p]


def build_python(links):
    files = tracked("backend/**/*.py")
    # dotted module path -> repo-relative file
    mod = {}
    for f in files:
        rel = f.relative_to(ROOT / "backend")
        dotted = ".".join(rel.with_suffix("").parts)
        if dotted.endswith(".__init__"):
            dotted = dotted[: -len(".__init__")]
        mod[dotted] = str(f.relative_to(ROOT))

    imp = re.compile(r"^\s*(?:from\s+([\w.]+)\s+import\s+(.*)|import\s+([\w.]+))")
    for f in files:
        src = str(f.relative_to(ROOT))
        for line in f.read_text(encoding="utf-8").splitlines():
            m = imp.match(line)
            if not m:
                continue
            base = m.group(1) or m.group(3)
            candidates = [base]
            if m.group(2):  # from X import a, b  ->  X.a, X.b may be submodules
                names = re.split(r"[,\s()]+", m.group(2).split("#")[0])
                candidates += [f"{base}.{n}" for n in names if n and n != "as"]
            for c in candidates:
                if c in mod and mod[c] != src:
                    links.add((src, mod[c]))


def build_ts(links):
    files = tracked("web/**/*.ts", "web/**/*.tsx")
    on_disk = {str(f.relative_to(ROOT)) for f in files}
    # Two forms: relative ("./api") and the "@/…" alias shadcn/ui generates,
    # which tsconfig + vite map to web/src. Missing the alias would leave every
    # components/ui file as an orphan node.
    imp = re.compile(r"""(?:import|export)\b[^'"]*from\s*['"]([.@][^'"]+)['"]""")
    exts = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
    for f in files:
        src = str(f.relative_to(ROOT))
        for m in imp.finditer(f.read_text(encoding="utf-8")):
            spec = m.group(1)
            if spec.startswith("@/"):
                target = (ROOT / "web" / "src" / spec[2:]).resolve()
            elif spec.startswith("."):
                target = (f.parent / spec).resolve()
            else:  # a scoped package like @tanstack/react-query, not in-repo
                continue
            for e in exts:
                cand = str(Path(str(target) + e).relative_to(ROOT))
                if cand in on_disk and cand != src:
                    links.add((src, cand))
                    break


def main():
    links = set()
    build_python(links)
    build_ts(links)
    node_ids = sorted(
        {str(f.relative_to(ROOT)) for f in tracked(
            "backend/**/*.py", "web/**/*.ts", "web/**/*.tsx")}
    )
    graph = {
        "nodes": [{"id": i} for i in node_ids],
        "links": [{"source": s, "target": t} for s, t in sorted(links)],
    }
    out = ROOT / "docs" / "graph.json"
    out.write_text(json.dumps(graph, indent=2) + "\n")
    print(f"{out.relative_to(ROOT)}: {len(graph['nodes'])} nodes, "
          f"{len(graph['links'])} links")

    # self-check: known edges must resolve
    edges = set(links)
    assert ("backend/app/main.py", "backend/app/routers/admin.py") in edges
    assert ("web/src/App.tsx", "web/src/api.ts") in edges
    # relative import, and the "@/" alias — the two resolvers in build_ts
    assert ("web/src/App.tsx", "web/src/Capture.tsx") in edges
    assert ("web/src/ui.tsx", "web/src/components/ui/button.tsx") in edges
    orphans = {n["id"] for n in graph["nodes"]} - {s for s, _ in edges} - {t for _, t in edges}
    print(f"  {len(orphans)} file(s) with no in-repo imports either way")


if __name__ == "__main__":
    main()
