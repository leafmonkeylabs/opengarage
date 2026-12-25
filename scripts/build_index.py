#!/usr/bin/env python3
"""Build a pack registry: an index.json plus one zip per pack, ready for any static web host.

    python3 scripts/build_index.py --out public/registry

Every pack under vehicles/ is validated first; templates are left out. Point other garages at the result
with OPENGARAGE_REGISTRY_URL=https://your.site/registry/index.json
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from garage import brand, packs  # noqa: E402


def build(source: Path, out: Path) -> dict:
    rows = []
    (out / "packs").mkdir(parents=True, exist_ok=True)
    for path in sorted(source.glob("*/*/*/vehicle.json")):
        pack_id = path.parent.relative_to(source).as_posix()
        if packs.is_template(pack_id):
            continue
        files = packs.read_folder(path.parent)
        rep = packs.validate(files, pack_id)
        if rep.errors:
            raise SystemExit(f"{pack_id} is not valid:\n  " + "\n  ".join(rep.errors))
        info = json.loads(files["vehicle.json"])
        data = packs.write_zip(files, prefix=f"vehicles/{pack_id}/")
        name = f"{pack_id.replace('/', '--')}-{info['version']}.zip"
        (out / "packs" / name).write_bytes(data)
        row = packs.summarise(info, "registry")
        row.pop("source")
        rows.append({**row, "url": f"packs/{name}", "sha256": packs.checksum(data), "size": len(data)})
    index = {"schema": packs.SCHEMA, "name": f"{brand.NAME} vehicle packs", "packs": rows}
    (out / "index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return index


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--vehicles", type=Path, default=packs.BUNDLED)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    result = build(args.vehicles, args.out)
    print(f"{len(result['packs'])} packs -> {args.out / 'index.json'}")
