"""Synthetic forms exercise local geometry, role filtering and consent boundaries."""
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"pdf"))
import pymupdf as pdf
from analysis import candidates
import trial
from unittest.mock import patch,MagicMock
from vault import migrate
class Analysis(unittest.TestCase):
    def test_widget_roles_and_api_scope(self):
        with pdf.open() as d:
            p=d.new_page()
            for i,label in enumerate(["applicantname","contact field","담당자 성명","동의"]):
                w=pdf.Widget();w.field_name=label;w.field_type=pdf.PDF_WIDGET_TYPE_TEXT;w.rect=pdf.Rect(40,30+i*45,180,55+i*45);p.add_widget(w)
            rows=candidates(d);self.assertEqual([r["key"] for r in rows],["이름",None])
            self.assertEqual(trial.fields(d,rows),[])
    def test_table_and_rotation(self):
        with pdf.open() as d:
            p=d.new_page(width=400,height=360)
            for y in (40,80,120):p.draw_line((30,y),(370,y))
            for x in (30,125,370):p.draw_line((x,40),(x,120))
            for y,label in [(65,"성명"),(105,"연락처")]:p.insert_text((40,y),label,fontname="korea",fontsize=12)
            d.new_page().set_rotation(90)
            rows=candidates(d);self.assertEqual([r["key"] for r in rows],["이름","연락처"])
            self.assertTrue(all(r["source"]=="표" and r["rect"][0]>=125 and not r["review"] for r in rows))
    def test_ai_can_only_suggest_local_allowlisted_candidate(self):
        rows=[dict(page=0,rect=[40,50,140,72],key=None,label="Contact",source="표",review=True)]
        with pdf.open() as d:
            p=d.new_page()
            slots=trial.fields(d,rows)
            good=dict(id=0,ref=slots[0]["ref"],key="연락처")
            for change in (dict(key="본인 서명"), dict(id=2),dict(ref="wrong")):
                with self.assertRaises(ValueError):trial.apply_result(d,rows,slots,[good|change])
            p.set_rotation(90)
            with self.assertRaises(ValueError):trial.apply_result(d,rows,slots,[good])
            p.set_rotation(0)
            self.assertEqual(trial.apply_result(d,rows,slots,[good]),1)
            self.assertEqual(rows[0]["rect"],[40,50,140,72])
            self.assertTrue(rows[0]["review"])
    def test_legacy_profile(self):
        v=migrate({"values":{"이름":"가상"},"signature":"fixture","maps":{"original":[]}})
        self.assertEqual(v["profiles"]["개인"]["이름"],"가상");self.assertEqual(v["signatures"]["기본"],"fixture");self.assertIn("original",v["maps"])
