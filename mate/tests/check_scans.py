"""Integration tests using the real Windows OCR executable, without personal data."""
from pathlib import Path
import argparse
import hashlib
import io
import json
import sys

from PIL import Image, ImageDraw
import pymupdf as pdf

from scan_forms import make_forms

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pdf"))
import mate_pdf
import workbench
from analysis import candidates, SIGN


VALUES = {"이름": "가상호두", "연락처": "000-0000-0000", "주소": "예시시 샘플로 0",
          "이메일": "test@example.com", "생년월일": "2000.01.01", "학교": "예시학교",
          "학과": "연습학과", "학번": "000000"}


def check_boxes(rows, expected):
    missing = list(expected)
    extra = []
    for item in rows:
        assert item["review"] and item["source"] == "OCR"
        rect = pdf.Rect(item["rect"])
        match = next((field for field in missing if item["page"] == field[0]
                      and item["key"] == field[1] and pdf.Rect(field[2]).contains(rect)), None)
        if match is None:
            extra.append((item["page"], item["key"], list(rect)))
        else:
            missing.remove(match)
    return missing, extra


def check_copy(path, rows, destination):
    # Supply only the explicit synthetic data below. The production editor
    # requires the user's field review and per-document signature consent.
    mark = Image.new("RGBA", (180, 46))
    ImageDraw.Draw(mark).line([(6, 34), (29, 8), (49, 30), (67, 12), (83, 32), (169, 20)],
                              fill="#96512f", width=4)
    data = io.BytesIO()
    mark.save(data, "PNG")
    original = hashlib.sha256(path.read_bytes()).digest()
    mate_pdf.write_copy(path, destination, rows, VALUES, data.getvalue(), True)
    assert original == hashlib.sha256(path.read_bytes()).digest()
    with pdf.open(destination) as doc:
        for row in rows:
            page = doc[row["page"]]
            box = pdf.Rect(row["rect"])
            if row["key"] == SIGN:
                # Image transformation matrices round through PDF float precision.
                allowed = box + (-.01, -.01, .01, .01)
                assert any(allowed.contains(pdf.Rect(im["bbox"])) for im in page.get_image_info())
            else:
                assert VALUES[row["key"]] in page.get_textbox(box + (-1, -2, 1, 3))


def run(tool, folder):
    workbench.OCR_TOOL = tool.resolve(strict=True)
    results = []
    for path, expected in make_forms(folder):
        with pdf.open(path) as doc:
            assert all(not page.get_text().strip() for page in doc)
            rows = candidates(doc, workbench.ocr)
        missing, extra = check_boxes(rows, expected)
        print(path.name, [i["key"] for i in rows], "missing", missing, "extra", extra, flush=True)
        if rows and not missing and not extra:
            check_copy(path, rows, path.with_name(path.stem + "_검수본.pdf"))
        results.append(dict(form=path.name, expected=len(expected), found=len(rows),
                            missing=missing, extra=extra, rows=rows))
    (folder/"results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    if any(r["missing"] or r["extra"] for r in results):
        raise AssertionError("Unexpected label, role or placement")
    print("PASS", sum(r["found"] for r in results), "review-only candidates, field bounds and rendered copies")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("tool", type=Path)
    parser.add_argument("folder", type=Path)
    arguments = parser.parse_args()
    run(arguments.tool, arguments.folder)
