"""Regression tests for local scan recognition and document consent."""
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest
from unittest.mock import Mock, patch

import pymupdf as pdf

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pdf"))
from analysis import SIGN, read_scan, scan_key
from workbench import Workbench


class ScanReview(unittest.TestCase):
    def test_split_syllables_and_explicit_signer(self):
        for name in ("성 명 :", "신 청 인 성명", "신청자 성명", "이 름"):
            self.assertEqual(scan_key(name), "이름")
        for name in ("신청인 (서명 또는 인)", "지원자 서 명", "신청자 서명", "본인 서명"):
            self.assertEqual(scan_key(name), SIGN)
        for name in ("서명", "(인)", "보호자 서명", "신청인 대리인 서명", "승인자 성명", "담당자 서명"):
            self.assertIsNone(scan_key(name))

    def test_role_conflicts_take_priority_over_a_single_reading(self):
        with pdf.open() as doc, patch("analysis.Layout") as layout:
            page = doc.new_page()
            reader = layout.return_value
            reader.blocks = [(5, i, 70, i+10) for i in range(10, 171, 20)]
            reader.read.return_value = [
                ["성명", "보호자 성명"], ["본인 서명", "담당자 서명"],
                ["성명", "학번"], ["보호자 정보"], ["연락처"],
                ["신청인 정보"], ["성 명"], ["보호자"], ["신청인 서명"],
            ]
            reader.scale = 1
            reader.target.side_effect = lambda box: box + (80, 0, 120, 0)
            found = list(read_scan(page, None))
            self.assertEqual([name for _, name in found], ["성 명", "신청인 서명"])

    def test_ocr_failure_on_one_page_preserves_next_mixed_page(self):
        with TemporaryDirectory() as directory:
            editor = Mock(busy=False, demo=False, src=Path(directory) / "mixed.pdf")
            editor.job.side_effect = lambda task, ready: ready(task())
            with pdf.open() as doc:
                pix = pdf.Pixmap(pdf.csGRAY, pdf.IRect(0, 0, 32, 32), 0)
                pix.clear_with(255)
                for number in range(2):
                    page = doc.new_page(width=250, height=250)
                    page.insert_image(page.rect, pixmap=pix)
                    page.insert_text((80, 232), "Page " + str(number + 1))
                doc.save(editor.src)
            with patch("workbench.ocr", side_effect=[TimeoutError(), [(pdf.Rect(60, 45, 160, 64), "성명")]]) as tool:
                Workbench.analyze(editor, False)
            self.assertEqual(tool.call_count, 2)
            self.assertEqual([(i["page"], i["key"], i["review"]) for i in editor.items], [(1, "이름", True)])
            self.assertIn("1쪽", editor.status.set.call_args.args[0])

    def test_review_and_signature_are_independent(self):
        editor = Mock(busy=False, selected=None, page=0, inline_sign=None)
        editor.items = [dict(source="OCR", key=k, review=True, page=0) for k in ("이름", SIGN)]
        editor.sig.get.return_value = "가상"
        editor.data = {"signatures": {"가상": "eA=="}}
        with patch("workbench.messagebox.askyesno", return_value=False) as ask:
            Workbench.generate(editor)
            self.assertEqual(ask.call_args.args[0], "스캔 항목 검토")
            editor.choose.assert_called_once_with(0)
            editor.items[0]["review"] = False
            Workbench.generate(editor)
            self.assertEqual(ask.call_args.args[0], "본인 서명 확인")
            editor.choose.assert_called_with(1)
            editor.core.write_copy.assert_not_called()
