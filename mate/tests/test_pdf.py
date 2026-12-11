"""Regression checks with synthetic documents. No emailing or real personal data."""
from pathlib import Path
import hashlib
import io
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"pdf"))
import mate_pdf as m
from PIL import Image

class Copies(unittest.TestCase):
    def test_copies_and_guards(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory=Path(tmp)
            src=directory/"양식.pdf"
            with m.pdf.open() as doc:
                page=doc.new_page(width=300,height=400)
                widget=m.pdf.Widget()
                widget.field_type=m.pdf.PDF_WIDGET_TYPE_TEXT
                widget.field_name="신청인"
                widget.rect=m.pdf.Rect(20,20,180,70)
                page.add_widget(widget)
                doc.new_page(width=300,height=400).set_rotation(90)
                doc.save(src)
            digest=lambda:hashlib.sha256(src.read_bytes()).hexdigest()
            original=digest()
            with m.pdf.open(src) as doc:
                field=next(doc[0].widgets()).xref
                m.validate(doc)
            maps=[dict(page=0,rect=[20,20,180,70],xref=field,key="이름"),
                  dict(page=1,rect=[25,55,130,125],key=m.SIGN)]
            png=io.BytesIO()
            Image.new("RGBA",(70,30),"#ea8242").save(png,"PNG")
            for sign in (False,True):
                out=directory/f"사본-{sign}.pdf"
                m.write_copy(src,out,maps,{"이름":"가나다"},png.getvalue(),sign)
                with m.pdf.open(out) as doc:
                    self.assertIn("가나다",doc[0].get_text())
                    self.assertEqual(bool(doc[1].get_images()),sign)
                    self.assertEqual(doc[1].rotation,90)
                    if sign:
                        box=doc[1].get_image_rects(doc[1].get_images()[0][0])[0]
                        self.assertTrue(m.pdf.Rect(maps[1]["rect"]).contains(box))
            self.assertEqual(original,digest())
            locked=directory/"protected.pdf"
            with m.pdf.open(src) as doc:
                doc.save(locked,encryption=m.pdf.PDF_ENCRYPT_AES_256,owner_pw="fixture",user_pw="",permissions=0)
            with m.pdf.open(locked) as doc,self.assertRaises(ValueError):
                m.validate(doc)
            with m.pdf.open(src) as doc:
                x=doc.get_new_xref()
                doc.update_object(x,"<< /Type /Sig /ByteRange [0 1 3 4] >>")
                with self.assertRaises(ValueError):m.validate(doc)
            with self.assertRaises(ValueError):m.write_copy(src,src,maps,{},b"",False)

if __name__=="__main__":
    unittest.main()

