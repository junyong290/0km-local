"""Safety checks on synthetic forms. No browser, network, vault or user signature."""
import io,json,sys,tempfile,unittest
from pathlib import Path
from datetime import date
from PIL import Image,ImageDraw
import pymupdf as pdf
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'pdf'))
from analysis import candidates,SIGN
from typeset import Review,split_value
from domestic_forms import suggest,review_lines,filename
from proof import paint,write_copy
import trial
class Forms(unittest.TestCase):
    def setUp(self):
        root=tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.src=Path(root.name)/"가상 신청서.pdf"
        self.dest=self.src.with_name('copy.pdf')
        im=Image.new('RGBA',(290,104))
        ImageDraw.Draw(im).line([(50,65),(85,32),(113,69),(148,42),(212,73)],fill="#174ea6",width=5)
        buf=io.BytesIO();im.save(buf,'PNG');self.ink=buf.getvalue()
    def form(self,tag='(서명)'):
        with pdf.open() as d:
            for n in (0,90):
                p=d.new_page(width=450,height=340)
                p.insert_text((35,120),'성명',fontname='korea',fontsize=11)
                p.draw_line((100,124),(226,124))
                p.insert_text((280,120),tag,fontname='korea',fontsize=11)
                p.set_rotation(n)
            d.save(self.src)
        with pdf.open(self.src) as d:return candidates(d)
    def test_signed_marks_are_specific(self):
        rows=self.form()
        r=next(r for r in rows if r['key']==SIGN)
        with self.assertRaises(Review):write_copy(self.src,self.dest,[r],{},self.ink,True)
        with self.assertRaises(ValueError):write_copy(self.src,self.dest,[r],{},self.ink,False)
        for change in [{'rect':[18,98,330,132]},{'marker':[40,105,55,120]},{'markText':'(인)'},{'key':'이름','value':'가상'}]:
            with self.assertRaises(Review):write_copy(self.src,self.dest,[r|{'approvedMarker':True}|change],{},self.ink,True)
        self.assertFalse(self.dest.exists())
        write_copy(self.src,self.dest,[r|{'approvedMarker':True}],{},self.ink,True)
        with pdf.open(self.dest) as d:
            self.assertEqual([len(p.get_images()) for p in d],[1,0])
            self.assertIn('(서명)',d[0].get_text())
        with self.assertRaises(ValueError):write_copy(self.src,self.dest,[r],{},self.ink,True)
    def test_stamp_not_assumed(self):
        row=next(r for r in self.form('(인)') if r["key"]==SIGN)
        row['approvedMarker']=True
        with self.assertRaises(Review):write_copy(self.src,self.dest,[row],{},self.ink,True)
        row["sealAllowed"]=True
        write_copy(self.src,self.dest,[row],{},self.ink,True)
    def test_privacy_and_geometry(self):
        rows=self.form()
        sig=next(r for r in rows if r["key"]==SIGN)
        sig.update(rect=list(pdf.Rect(sig["rect"])+(1,1,-1,-1)),chosen=True,resized=True,approvedMarker=True,sealAllowed=True)
        rows[0].update(value="가상 신상",override=dict(size=12,align="오른쪽"))
        rows[0]["style"].update(rows[0]["override"])
        with pdf.open(self.src) as d:
            cache=trial.structure(d,rows)
            self.assertNotRegex(json.dumps(cache,ensure_ascii=False),'가상 신상|chosen|approvedMarker|sealAllowed')
            restored=trial.recall(d,cache)
            self.assertEqual(restored[0]['style']['size'],12)
            self.assertEqual(restored[0]['style']['align'],'오른쪽')
            self.assertTrue(all(not r.get('chosen') for r in restored))
            self.assertEqual(next(r for r in restored if r['key']==SIGN)['rect'],sig['rect'])
            d[0].draw_line((75,20),(115,20))
            self.assertFalse(trial.recall(d,cache))
    def test_permitted_dates(self):
        today=date(2026,12,24)
        for k in ['사고 발생일','입사일','계약일','교육 시작일','날짜 확인','생년월일']:
            self.assertEqual(suggest({'key':k},today),'')
        self.assertEqual(suggest({'key':'작성일'},today),'2026-12-24')
        self.assertEqual(suggest({'key':'신청일','fixedYear':2025},today),'')
        with self.assertRaises(Review):split_value({'page':0,'key':'작성일','rect':[0,0,100,20]},'2026-02-30')
        self.assertEqual(filename('제출용 확인서.pdf','작성완료','김예제'),'제출용_확인서_작성완료.pdf')
        self.assertEqual(filename('제출용 확인서.pdf','날짜','김예제',today),'제출용_확인서_20261224.pdf')
    def test_required_and_unknown(self):
        with pdf.open() as d:
            p=d.new_page()
            p.insert_text((20,76),'성명(필수)',fontname='korea')
            p.draw_line((110,81),(250,81))
            rows=candidates(d)
            rows.extend([{'key':'주소'}, {'key':None}])
            self.assertEqual([r[1] for r in review_lines(rows,{})],['필수','권장','확인'])
    def test_protected_marker_and_other_ink(self):
        row=next(r for r in self.form() if r['key']==SIGN)
        row['approvedMarker']=True
        with pdf.open(self.src) as d:
            d[0].draw_line((278,91),(278,158),color=(.9,.9,.9))
            with self.assertRaises(Review):paint(d,[row],{},self.ink,True)
        with pdf.open(self.src) as d:
            d[0].insert_text((272,122),'담당',fontname='korea')
            with self.assertRaises(Review):paint(d,[row],{},self.ink,True)
