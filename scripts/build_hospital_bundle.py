"""Build the offline hospital bundle for the G5 analysis (standard library only)."""

from __future__ import annotations

import argparse
import ast
import hashlib
import shutil
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOT = REPO_ROOT / "backend" / "src"
DEFAULT_OUTPUT_DIR = REPO_ROOT / "dist" / "hospital"
ENTRY_MODULES = ("rozmarra.data.hospital", "rozmarra.research.g5")
FORBIDDEN_TOP_LEVEL = frozenset(
    {
        "api",
        "cli",
        "demo",
        "ehr",
        "fasting",
        "frontend",
        "language",
        "medicines",
        "ml",
        "plans",
        "risk",
        "synth",
        "twin",
    }
)

README_TEXT = """Rozmarra Offline Hospital Bundle (G5 Analysis)
==============================================

This bundle contains only the hospital table validator and the offline G5
analysis from Rozmarra. It excludes the web API, the dashboard, the patient
plan templates, the demonstration data and the physiology simulator.

Requirements
------------
You need Python 3.12 with numpy, pandas and scipy installed on an offline
hospital computer. No network connection is required.

Verify the files
----------------
Before running the analysis, check that the SHA-256 checksums of all files
match the values recorded in MANIFEST.txt.

Run G5 offline
--------------
Open a terminal inside this folder and run Python on your de-identified
hospital CSV file:

    python -c "
    from pathlib import Path
    from rozmarra.data.hospital import read_hospital_csv
    from rozmarra.research.g5 import aggregate_tables

    table = read_hospital_csv(Path('hospital_cgm.csv'))
    result = aggregate_tables(table)
    result.counts.to_csv('g5_counts.csv', index=False)
    result.rate_ratios.to_csv('g5_rate_ratios.csv', index=False)
    "

Only the two aggregate tables (g5_counts.csv and g5_rate_ratios.csv) contain
output, and every count below 10 is suppressed automatically. No person-level
or date-level data is written by this bundle.
"""


def _module_to_file(module_name: str, source_root: Path) -> Path:
    parts = module_name.split(".")
    py_file = source_root.joinpath(*parts).with_suffix(".py")
    if py_file.is_file():
        return py_file
    init_file = source_root.joinpath(*parts, "__init__.py")
    if init_file.is_file():
        return init_file
    raise FileNotFoundError(f"Could not find module {module_name} under {source_root}.")


def _package_inits(module_name: str, source_root: Path) -> list[Path]:
    parts = module_name.split(".")
    inits: list[Path] = []
    for length in range(1, len(parts)):
        init_file = source_root.joinpath(*parts[:length], "__init__.py")
        if init_file.is_file():
            inits.append(init_file)
    return inits


def _imported_rozmarra_modules(file_path: Path, module_name: str) -> list[str]:
    tree = ast.parse(file_path.read_text(encoding="utf-8"), filename=str(file_path))
    package_parts = module_name.split(".")[:-1]
    targets: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name == "rozmarra" or alias.name.startswith("rozmarra."):
                    targets.append(alias.name)
        elif isinstance(node, ast.ImportFrom):
            if node.level > 0:
                base = package_parts[: len(package_parts) - node.level + 1]
                mod = ".".join(base + ([node.module] if node.module else []))
            else:
                mod = node.module or ""
            if mod == "rozmarra" or mod.startswith("rozmarra."):
                targets.append(mod)
                for alias in node.names:
                    if alias.name != "*":
                        targets.append(f"{mod}.{alias.name}")
    return targets


def collect_bundle_files(
    source_root: Path = SOURCE_ROOT,
    entry_modules: tuple[str, ...] = ENTRY_MODULES,
) -> list[Path]:
    """Collect the package files needed by the entry modules and verify no excluded code enters."""
    queue = list(entry_modules)
    visited_modules: set[str] = set()
    files: set[Path] = set()

    while queue:
        module_name = queue.pop(0)
        if module_name in visited_modules:
            continue
        visited_modules.add(module_name)

        parts = module_name.split(".")
        if len(parts) > 1 and parts[1] in FORBIDDEN_TOP_LEVEL:
            raise RuntimeError(
                f"Refusing to include forbidden module {module_name} in the hospital bundle."
            )

        try:
            module_file = _module_to_file(module_name, source_root)
        except FileNotFoundError:
            # Handle `from pkg.mod import symbol` where `symbol` is an attribute, not a submodule.
            if "." in module_name:
                continue
            raise

        files.add(module_file)
        files.update(_package_inits(module_name, source_root))
        for target in _imported_rozmarra_modules(module_file, module_name):
            if target not in visited_modules:
                queue.append(target)

    return sorted(files)


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_hospital_bundle(
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    source_root: Path = SOURCE_ROOT,
) -> Path:
    """Copy the G5 files into output_dir and write README.txt and MANIFEST.txt."""
    output_dir = Path(output_dir)
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    for src_file in collect_bundle_files(source_root=source_root):
        rel = src_file.relative_to(source_root)
        dest = output_dir / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_file, dest)

    (output_dir / "README.txt").write_text(README_TEXT, encoding="utf-8")

    manifest_lines = []
    for path in sorted(p for p in output_dir.rglob("*") if p.is_file()):
        rel_posix = path.relative_to(output_dir).as_posix()
        manifest_lines.append(f"{_sha256(path)}  {rel_posix}")
    (output_dir / "MANIFEST.txt").write_text("\n".join(manifest_lines) + "\n", encoding="utf-8")
    return output_dir


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build the offline hospital bundle for the G5 analysis."
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help="Destination folder for the hospital bundle (default: dist/hospital).",
    )
    args = parser.parse_args()
    bundle_dir = build_hospital_bundle(args.output)
    print(f"Built hospital bundle in {bundle_dir}.")


if __name__ == "__main__":
    main()
