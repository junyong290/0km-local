"""Synthetic forms exercise local geometry, role filtering and consent boundaries."""
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"pdf"))
import pymupdf as pdf
from analysis import candidates,remote_payload,classify
from unittest.mock import patch,MagicMock
from vault import migrate
class Analysis(unittest.TestCase):
    def test_widget_roles_and_api_scope(self):
        with pdf.open() as d:
            p=d.new_page()
            for i,label in enumerate(["applicantname","contact field","담당자 성명","동의"]):
                w=pdf.Widget();w.field_name=label;w.field_type=pdf.PDF_WIDGET_TYPE_TEXT;w.rect=pdf.Rect(40,30+i*45,180,55+i*45);p.add_widget(w)
            rows=candidates(d);self.assertEqual([r["key"] for r in rows],["이름",None])
            body=remote_payload(rows);self.assertEqual(json.loads(body["messages"][1]["content"]),[{"id":1,"label":"contact field","layout":"양식 필드"}])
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
        payload=remote_payload(rows)
        predictions={"matches":[{"id":0,"key":"연락처","rect":[0,0,999,999]},{"id":1,"key":"학교"},{"id":0,"key":"본인 서명"}]}
        fake={"choices":[{"message":{"content":json.dumps(predictions)}}],"usage":{"prompt_tokens":80,"completion_tokens":22}}
        opener=MagicMock();opener.open.return_value.__enter__.return_value.read.return_value=json.dumps(fake).encode()
        with patch("urllib.request.build_opener",return_value=opener):
            suggestions,usage=classify(rows,payload,"fixture")
        self.assertEqual(len(suggestions),1);self.assertEqual(suggestions[0]["rect"],rows[0]["rect"])
        self.assertTrue(suggestions[0]["review"]);self.assertEqual(usage["completion_tokens"],22)
    def test_legacy_profile(self):
        v=migrate({"values":{"이름":"가상"},"signature":"fixture","maps":{"original":[]}})
        self.assertEqual(v["profiles"]["개인"]["이름"],"가상");self.assertEqual(v["signatures"]["기본"],"fixture");self.assertIn("original",v["maps"])
