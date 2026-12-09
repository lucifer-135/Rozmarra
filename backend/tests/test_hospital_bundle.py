from __future__ import annotations

import hashlib
import importlib.util

from rozmarra.config import REPO_ROOT


def _load_bundle_module():
    script = REPO_ROOT / "scripts" / "build_hospital_bundle.py"
    spec = importlib.util.spec_from_file_location("build_hospital_bundle", script)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_hospital_bundle_contains_only_g5_dependencies_and_manifest(tmp_path):
    builder = _load_bundle_module()
    out_dir = tmp_path / "hospital"
    builder.build_hospital_bundle(out_dir)

    assert (out_dir / "rozmarra" / "research" / "g5.py").is_file()
    assert (out_dir / "rozmarra" / "data" / "hospital.py").is_file()
    assert (out_dir / "rozmarra" / "data" / "harmonise.py").is_file()
    assert (out_dir / "README.txt").is_file()
    assert (out_dir / "MANIFEST.txt").is_file()

    copied_paths = [p.relative_to(out_dir).as_posix() for p in out_dir.rglob("*") if p.is_file()]
    for forbidden in ("api", "plans", "demo", "frontend", "twin", "ml", "synth", "ehr", "fasting"):
        assert not any(
            f"/{forbidden}/" in f"/{path}" or path.startswith(f"{forbidden}/")
            for path in copied_paths
        )

    manifest_lines = [
        line.strip()
        for line in (out_dir / "MANIFEST.txt").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    listed = {}
    for line in manifest_lines:
        digest, rel_path = line.split("  ", 1)
        listed[rel_path] = digest
        actual = hashlib.sha256((out_dir / rel_path).read_bytes()).hexdigest()
        assert digest == actual

    expected_files = {p for p in copied_paths if p != "MANIFEST.txt"}
    assert set(listed) == expected_files

    readme = (out_dir / "README.txt").read_text(encoding="utf-8")
    assert "MANIFEST.txt" in readme
    assert "aggregate_tables" in readme
