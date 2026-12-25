"""Knowledge base: the markdown articles of the vehicle pack, searchable by section.

Each article starts with a small front-matter block (title, category, tags,
parts). Search works on `##` sections so a hit points at the paragraph that
answers the question, with the file and line to open.
"""
from __future__ import annotations

import re
from pathlib import Path

from . import store

STOP = set("a an and are as at be by for from has have how i in is it its my of on or "
           "that the this to was what when where which who why with do does can should "
           "car bike vehicle".split())

SYNONYMS = {
    "tyre": ["tire", "tyres"], "tyres": ["tyre", "tire"], "tire": ["tyre"],
    "bonnet": ["hood"], "hood": ["bonnet"], "boot": ["trunk"], "trunk": ["boot"],
    "petrol": ["fuel", "gasoline"], "gearbox": ["transmission"],
    "transmission": ["gearbox"], "handbrake": ["parking"], "windscreen": ["windshield"],
    "capacity": ["capacities", "litres"], "torque": ["nm"], "pressure": ["pressures", "kpa", "psi"],
    "aircon": ["a/c", "conditioning"], "rego": ["registration"],
}


def _tokens(text: str) -> list:
    return [t for t in re.findall(r"[a-z0-9][a-z0-9\-/\.]*[a-z0-9]|[a-z0-9]", text.lower())]


def _parse_front_matter(text: str):
    meta, body_start = {}, 0
    lines = text.split("\n")
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                body_start = i + 1
                break
            m = re.match(r"^([A-Za-z_]+):\s*(.*?)\s*(#.*)?$", lines[i])
            if not m:
                continue
            key, value = m.group(1), m.group(2).strip()
            if value.startswith("[") and value.endswith("]"):
                meta[key] = [v.strip().strip("'\"") for v in value[1:-1].split(",") if v.strip()]
            else:
                meta[key] = value.strip("'\"")
    return meta, body_start


def load_article(slug: str, text: str, pack_id: str = "") -> dict:
    meta, body_start = _parse_front_matter(text)
    lines = text.split("\n")
    title = meta.get("title")
    sections, current = [], {"heading": "", "line": body_start + 1, "lines": []}
    for idx in range(body_start, len(lines)):
        line = lines[idx]
        if line.startswith("# ") and not title:
            title = line[2:].strip()
        if line.startswith("## "):
            if "".join(current["lines"]).strip():
                sections.append(current)
            current = {"heading": line[3:].strip(), "line": idx + 1, "lines": []}
        else:
            current["lines"].append(line)
    if "".join(current["lines"]).strip():
        sections.append(current)
    for s in sections:
        s["text"] = "\n".join(s.pop("lines")).strip()
    return {
        "slug": slug,
        "path": f"vehicles/{pack_id}/knowledge/{slug}.md" if pack_id else f"{slug}.md",
        "title": title or slug.replace("-", " ").title(),
        "category": meta.get("category", "general"),
        "tags": meta.get("tags", []) if isinstance(meta.get("tags"), list) else [],
        "parts": meta.get("parts", []) if isinstance(meta.get("parts"), list) else [],
        "verified": meta.get("verified", ""),
        "body": "\n".join(lines[body_start:]).strip(),
        "sections": sections,
    }


def articles() -> list:
    pack = store.pack()
    if not pack:
        return []
    out = [load_article(slug, text, pack.id) for slug, text in sorted(pack.articles.items())]
    out.sort(key=lambda a: (a["category"], a["title"].lower()))
    return out


def manuals() -> list:
    """This vehicle's own manuals (its manuals folder locally, the blob store when hosted), plus extracted .txt."""
    items = store.BLOBS().list(store.folder("manuals"))
    names = {Path(i["key"]).name for i in items}
    return [{"name": Path(i["key"]).name, "path": i["key"], "size": i["size"],
             "searchable": Path(i["key"]).suffix.lower() in (".txt", ".md")
             or f"{Path(i['key']).stem}.txt" in names}
            for i in items
            if not (Path(i["key"]).suffix.lower() == ".txt" and f"{Path(i['key']).stem}.pdf" in names)]


_manual_text: dict = {}


def _manual_texts():
    """(name, text) for every searchable manual; texts are cached per process."""
    out = []
    for item in store.BLOBS().list(store.folder("manuals")):
        if Path(item["key"]).suffix.lower() not in (".txt", ".md"):
            continue
        hit = _manual_text.get(item["key"])
        if not hit or hit[0] != item["size"]:
            raw = store.BLOBS().get(item["key"]) or b""
            hit = _manual_text[item["key"]] = (item["size"], raw.decode("utf-8", "replace"))
        out.append((item["key"], hit[1]))
    return out


def add_manual(name: str, data: bytes, text: str | None = None) -> dict:
    """Store a manual with its vehicle and make it searchable (text given, or extracted from the PDF here)."""
    name = store.plain_name(name)
    key = f"{store.folder('manuals')}/{name}"
    store.BLOBS().put(key, data, "application/pdf" if name.lower().endswith(".pdf") else "application/octet-stream")
    if text is None and name.lower().endswith(".pdf"):
        text = pdf_text(data)
    elif text is None and name.lower().endswith((".txt", ".md")):
        return {"manual": key, "searchable_text": True}       # already plain text
    if text:
        store.BLOBS().put(f"{store.folder('manuals')}/{Path(name).stem}.txt", text.encode(), "text/plain")
    return {"manual": key, "searchable_text": bool(text)}


def get(slug: str) -> dict:
    pack = store.pack()
    slug = str(slug or "").removesuffix(".md")
    if not pack or slug not in pack.articles:
        raise store.GarageError(f"No knowledge article called '{slug}'.")
    return load_article(slug, pack.articles[slug], pack.id)


def _snippet(text: str, terms: list, width: int = 420) -> str:
    low = text.lower()
    pos = min((low.find(t) for t in terms if low.find(t) >= 0), default=0)
    start = max(0, pos - 120)
    if start:
        nl = text.rfind("\n", 0, pos)
        start = nl + 1 if nl >= start - 200 and nl >= 0 else start
    chunk = text[start:start + width].strip()
    return ("… " if start else "") + chunk + (" …" if start + width < len(text) else "")


def search(query: str, limit: int = 8) -> list:
    raw = [t for t in _tokens(query) if t not in STOP]
    if not raw:
        raw = _tokens(query)
    if not raw:
        return []
    weights = {}
    for t in raw:
        weights[t] = 1.0
        for syn in SYNONYMS.get(t, []):
            weights.setdefault(syn, 0.6)
        if len(t) > 4 and t.endswith("s"):
            weights.setdefault(t[:-1], 0.8)
    phrase = " ".join(raw) if len(raw) > 1 else None
    results = []

    def score_block(title, heading, tags, text):
        t_title, t_head = _tokens(title), _tokens(heading)
        t_tags = [x.lower() for x in tags]
        body = text.lower()
        t_body = _tokens(text)
        total, matched = 0.0, 0
        for term, w in weights.items():
            hits = t_body.count(term)
            s = min(hits, 6) * 1.0
            if hits == 0 and len(term) > 3 and term in body:
                s += 0.5
            s += 4.0 * (term in t_head) + 2.5 * (term in t_title) + 2.5 * (term in t_tags)
            if s:
                matched += w >= 1.0
                total += s * w
        if phrase and phrase in body:
            total += 6
        if matched:
            total *= 1 + 0.6 * (matched - 1) if len(raw) > 1 else 1
            total *= matched / len(raw)
        return total

    for art in articles():
        for sec in art["sections"]:
            if sec["heading"].strip().lower() in ("sources", "references", "source notes"):
                continue
            sc = score_block(art["title"], sec["heading"], art["tags"], sec["text"])
            if sc > 0:
                results.append({"kind": "article", "slug": art["slug"], "title": art["title"],
                                "heading": sec["heading"], "line": sec["line"],
                                "path": art["path"], "score": round(sc, 2),
                                "snippet": _snippet(sec["text"], list(weights))})
    for part in store.parts_catalog()["parts"]:
        text = "\n".join(str(part.get(k, "")) for k in ("summary", "learn", "watch", "service"))
        sc = score_block(part["name"], part["name"], [part["id"], part.get("system", "")], text)
        if sc > 0:
            results.append({"kind": "part", "slug": part["id"], "title": part["name"],
                            "heading": "3D part", "line": None,
                            "path": "parts.json",
                            "score": round(sc * 0.8, 2),
                            "snippet": _snippet(text, list(weights))})
    for key, text in _manual_texts():
        for number, page in enumerate(text.split("\f"), 1):
            if not page.strip():
                continue
            sc = score_block("", "", [], page)
            if sc > 0:
                results.append({"kind": "manual", "slug": Path(key).stem, "title": Path(key).stem,
                                "heading": f"page {number}", "line": None,
                                "path": key, "score": round(sc * 0.9, 2),
                                "snippet": _snippet(page, list(weights))})
    results.sort(key=lambda r: -r["score"])
    return results[:limit]


def pdf_text(data: bytes):
    """Best effort: the text of a PDF, pages split by form feeds. None if no extractor is available."""
    import shutil
    import subprocess
    import tempfile
    tool = shutil.which("pdftotext")
    if tool:
        with tempfile.TemporaryDirectory() as tmp:
            src, out = Path(tmp) / "in.pdf", Path(tmp) / "out.txt"
            src.write_bytes(data)
            subprocess.run([tool, "-layout", str(src), str(out)], check=False)
            return out.read_text(errors="replace") if out.exists() else None
    try:
        import io
        from pypdf import PdfReader  # type: ignore
    except Exception:
        return None
    try:
        reader = PdfReader(io.BytesIO(data))
        return "\f".join((page.extract_text() or "") for page in reader.pages)
    except Exception:
        return None
