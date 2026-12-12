"""No personal data or network access. Test real geometry and cached structure."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import sys
import io
import json
import pymupdf as pdf
from PIL import Image,ImageDraw

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"pdf"))
import trial
import mate_pdf
from analysis import candidates

class Trial(unittest.TestCase):
    def test_classification_scope(self):
        for text in ("홍길동","100-000","signature","담당자이메일","name@example.org","01012345678"):
            self.assertFalse(trial.label(text))
        for code in ("localhost#"+("a"*43),"http://localhost#"+("a"*43),"example.org@host.org#"+("a"*43)):
            with self.assertRaises(ValueError):trial.unpack(code)
        with pdf.open() as d:
            p=d.new_page()
            p.insert_text((20,50),"재학대학교",fontname="korea")
            rows=candidates(d)
            self.assertIsNone(rows[0]["key"])
            fields=trial.fields(d,rows)
            self.assertEqual(fields[0]["label"],"재학대학교")
            self.assertNotIn("rect",fields[0])
            rows[0]["rect"][0]+=1
            with self.assertRaises(ValueError):
                trial.apply_result(d,rows,fields,[dict(id=0,key="학교",ref=fields[0]["ref"])])

    def test_only_structural_cache_and_exact_geometry(self):
        with pdf.open() as doc:
            p=doc.new_page(width=450,height=600)
            rows=[dict(page=0,key="이름",label="private",value="student",signature="ink",rect=[40,58,240,100],review=False)]
            cache=trial.structure(doc,rows)
            self.assertNotRegex(json.dumps(cache),"private|student|ink")
            self.assertEqual(len(trial.recall(doc,cache)),1)
            self.assertFalse(trial.recall(doc,cache|dict(schema=0)))
            p.set_rotation(270)
            self.assertFalse(trial.recall(doc,cache))
            p.set_rotation(0)
            cache["maps"][0]["rect"][0]=-1
            self.assertFalse(trial.recall(doc,cache))

    def test_rotated_form_saved_bounds(self):
        with TemporaryDirectory() as tmp:
            src=Path(tmp)/"rotated.pdf"
            dest=src.with_name("copy.pdf")
            with pdf.open() as doc:
                for angle in (0,90,180,270):
                    p=doc.new_page(width=400,height=520)
                    for y in (84,200,316):p.draw_line((20,y),(380,y))
                    for x in (20,145,380):p.draw_line((x,84),(x,316))
                    for y,text in ((123,"성명"),(246,"본인 서명")):
                        p.insert_text((40,y),text,fontname="korea",fontsize=13)
                    p.set_rotation(angle)
                doc.save(src)
            mark=Image.new("RGBA",(170,40))
            ImageDraw.Draw(mark).line([(2,19),(54,6),(92,29),(163,10)],fill="#333333",width=3)
            png=io.BytesIO();mark.save(png,"PNG")
            with pdf.open(src) as doc:rows=candidates(doc)
            self.assertEqual([r["key"] for r in rows],["이름","본인 서명"]*4)
            # Exercise rotation of each output primitive. Interactive consent is separately tested.
            mate_pdf.write_copy(src,dest,rows,{"이름":"김호두"},png.getvalue(),True)
            with pdf.open(dest) as d:
                for p in d:
                    self.assertIn("김호두",p.get_textbox(pdf.Rect(145,84,380,200)))
                    self.assertTrue(pdf.Rect(145,200,380,316).contains(pdf.Rect(p.get_image_info()[0]["bbox"])))
                    self.assertGreater(p.get_pixmap().height,100)
