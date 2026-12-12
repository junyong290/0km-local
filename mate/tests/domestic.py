"""Paired synthetic Korean form checks. No user profile or external API."""
from pathlib import Path
import io,sys,hashlib,json,time,argparse
import pymupdf as pdf
from PIL import Image,ImageDraw,ImageFont,ImageChops
parser=argparse.ArgumentParser()
parser.add_argument('folder',type=Path)
parser.add_argument('--engine',type=Path,default=Path(__file__).resolve().parents[1]/'pdf')
parser.add_argument('--old',action='store_true')
parser.add_argument('--ocr',type=Path)
parser.add_argument('--holdout',action='store_true')
args=parser.parse_args()
sys.path.insert(0,str(args.engine.resolve()))
import analysis,workbench,mate_pdf,trial
SIGN=analysis.SIGN
if args.ocr:workbench.OCR_TOOL=args.ocr
GOTHIC='C:/Windows/Fonts/malgun.ttf'
BATANG='C:/Windows/Fonts/batang.ttc'
def signing():
    im=Image.new("RGBA",(480,190))
    pen=ImageDraw.Draw(im)
    pen.line([(75,112),(112,67),(143,102),(186,72),(210,107),(260,66),(244,116),(305,90),(357,97)],width=6,fill="#184991")
    b=io.BytesIO();im.save(b,"PNG")
    return b.getvalue()
ink=signing()
data={"학과":"예제학과","이름":"김호두","작성일":"2026.12.24","신청일":"2026-12-24","생년월일":"2002.03.14","지역":"서울","반":"3반","기수":"18기","연락처":"010-0000-1234"}
forms=['끝표식','인','날인','서명또는인','신청인성명및서명','신청자서명','작성자서명','본인서명','성명과밑줄','넓은칸','좁은칸','담당자병기','반복서명','안내만','기명된신청인','이미서명','다른역할','직인필수','전자서명필수','인감필수','스캔','기울어진스캔','회전','여러쪽회전','일자연락처','작성일고정연도','단위','타인서명','생년월일','여백','문장속서명','이름없이표식']
def make(case,path):
    doc=pdf.open()
    truth=[]
    def page(angle=0):
        nonlocal p
        p=doc.new_page(width=490,height=350);p.set_rotation(angle)
        tx(35,44,"체험 신청서     /     가상 서식",16)
    def tx(x,y,s,size=11):
        p.insert_text((x,y),s,fontname="ko",fontfile=BATANG if case in ("기울어진스캔","작성자서명","기명된신청인") else GOTHIC,fontsize=size,color=(.16,.16,.18))
    def line(x,y,x1,y1):p.draw_line((x,y),(x1,y1),width=.75,color=(.36,.36,.36))
    def expect(key,box,mode='blank'):truth.append([p.number,key,box,mode])
    def table(title,y=118,x1=444,h=46,valid=True):
        for x in (37,201,x1):line(x,y,x,y+h)
        for t in (y,y+h):line(37,t,x1,t)
        tx(48,y+h/2+4,title)
        if valid:expect(SIGN,[201,y,x1,y+h])
    p=None
    page(90 if case=="회전" else 0)
    def inline(marker,name='성명 :',space=False):
        tx(41,153,name)
        line(117,157,250,157);expect("이름",[115,121,252,158])
        tx(296,153,marker)
        if space:
            line(345,157,453,157);expect(SIGN,[344,124,454,158])
        else:expect(SIGN,[263,124,401,175],"marker")
    if case in ("끝표식","인","날인","서명또는인","성명과밑줄","회전"):
        inline({"인":"(인)","날인":"(날인)","서명또는인":"(서명 또는 인)"}.get(case,"(서명)"),space=case=="성명과밑줄")
    elif case=="신청인성명및서명":
        tx(40,155,"신청인 성명 및 서명");line(166,159,438,159)
        expect("이름",[165,124,317,160]);expect(SIGN,[296,124,439,160])
    elif case in ("신청자서명","작성자서명","본인서명"):
        tx(38,155,case[: -2]+" 서명");line(166,159,416,159);expect(SIGN,[165,126,417,160])
    elif case in ('넓은칸','좁은칸','스캔','기울어진스캔'):table("본인 서명",x1=267 if case=="좁은칸" else 444)
    elif case=="담당자병기":
        table("신청인 서명");table("담당자 서명",194,valid=False)
    elif case in ("반복서명","여러쪽회전"):
        table("신청인 서명");page(270 if case=="여러쪽회전" else 0);table("본인 서명",y=185)
    elif case=="안내만":tx(32,136,"(서명) 부분은 신청인만 작성하십시오.")
    elif case=="기명된신청인":
        tx(38,157,"신청인: 이가상 (서명)");expect(SIGN,[103,133,164,180],"marker")
    elif case=="이미서명":
        table("신청인 서명",valid=False);p.insert_image(pdf.Rect(234,125,383,155),stream=ink)
    elif case=="다른역할":
        for j,name in enumerate(("보호자","교수","심사자","기관장","보증인")):table(name+" 서명",68+j*49,valid=False)
    elif case in ("직인필수","전자서명필수","인감필수"):
        tx(38,94,{"직인필수":"기관 직인 필수","인감필수":"인감도장 날인 필수","전자서명필수":"인증서 기반 전자서명 필수"}[case]);table("신청인 서명",valid=False)
    elif case=="일자연락처":
        tx(38,131,"작성일: ______년 ____월 ____일");expect("작성일",[74,102,239,137])
        tx(38,204,"연락처: _____ - ______ - ______");expect("연락처",[74,177,248,211])
    elif case=="작성일고정연도":
        tx(38,144,"신청일: 2026년 ____월 ____일");expect("신청일",[111,120,239,150])
        tx(38,192,"사고 발생일: ______년 ____월 ____일")
    elif case=="단위":
        for j,(label,unit) in enumerate([('기수','기'),('반','반'),('지역','')]):
            y=118+56*j;tx(38,y,label+": ______"+unit);expect(label,[51,y-29,155,y+6])
    elif case=="타인서명":tx(38,180,"보호자 성명: __________ (서명)")
    elif case=="생년월일":
        tx(38,131,"생년월일: ______년 ____월 ____일");expect("생년월일",[83,104,228,140])
    elif case=="여백":
        tx(40,158,"성명");tx(276,158,"(서명)")
        expect("이름",[60,130,274,182]);expect(SIGN,[250,127,350,178],"marker")
    elif case=="문장속서명":tx(32,166,"신청인 성명 및 서명은 필수입니다.")
    elif case=="이름없이표식":tx(194,148,"(서명)")
    else:
        from sealed_cases import supply
        supply(case,page,table,tx,line,expect)
    if case in ("스캔","기울어진스캔"):
        pix=p.get_pixmap(matrix=pdf.Matrix(2.7,2.7))
        im=Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
        if case=="기울어진스캔":im=im.rotate(-1.25,resample=Image.Resampling.BICUBIC,fillcolor='white')
        b=io.BytesIO();im.save(b,"PNG")
        doc.close();doc=pdf.open();p=doc.new_page(width=490,height=350);p.insert_image(p.rect,stream=b.getvalue())
    doc.subset_fonts();doc.save(path,deflate=True,garbage=3);doc.close()
    return truth

def render(page):
    pix=page.get_pixmap(matrix=pdf.Matrix(1.5,1.5))
    return Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
if args.holdout:
    from sealed_cases import cases
    forms=cases
stats=[]
for n,case in enumerate(forms):
    folder=args.folder/f'{n+1:02d}-{case}'
    folder.mkdir(exist_ok=True,parents=True)
    src=folder/'original.pdf';expect=folder/'expected.json'
    if not src.exists():
        expected=make(case,src)
        expect.write_text(json.dumps(expected,ensure_ascii=False),encoding="utf8")
    else:expected=json.loads(expect.read_text('utf8'))
    previous=hashlib.sha256(src.read_bytes()).digest()
    target=folder/('4.3.2.pdf' if args.old else '4.3.3.pdf')
    if target.exists():target.unlink()
    start=time.perf_counter()
    with pdf.open(src) as d:
        rows=analysis.candidates(d,workbench.ocr if args.ocr else None)
        original=[render(page) for page in d]
    info=dict(case=case,signs=sum(r[1]==SIGN for r in expected),texts=sum(r[1]!=SIGN for r in expected),
              markers=sum(r[-1]=='marker' for r in expected),matched=0,placed=0,marked=0,typed=0,extra=[],miss=[],failure='',overlap=0)
    remaining=expected[:];matches=[]
    for row in rows:
        r=pdf.Rect(row["rect"])
        truth=next((a for a in remaining if a[:2]==[row["page"],row.get('key')] and pdf.Rect(a[2]).contains((r.tl+r.br)/2)),None)
        if not truth:info['extra'].append(str(row.get("key")));continue
        remaining.remove(truth)
        if row['key']==SIGN:
            info['matched']+=1
            if row.get('seal'):row['sealAllowed']=True
            if row.get("marker"):row["approvedMarker"]=True
        row['review']=False
        matches.append((row,truth))
    info["miss"]=[r[1] for r in remaining]
    try:
        if matches:
            mate_pdf.write_copy(src,target,[r for r,_ in matches],data,ink,True)
            with pdf.open(target) as saved:
                for row,(pg,key,raw,mode) in matches:
                    box=pdf.Rect(raw);page=saved[pg]
                    if key==SIGN:
                        ib=pdf.Rect(row["inkBox"])
                        if not (box+(-2,-2,2,2)).contains(ib):raise ValueError('outside '+str(ib))
                        if any(ib.intersects(pdf.Rect(t['rect'])) for t,_ in matches if t['page']==pg and t['key']!=SIGN):info['overlap']+=1
                        if mode=='marker':
                            assert row.get("marker") and ib.intersects(pdf.Rect(row["marker"])),"not on marker"
                            assert row["markText"] in page.get_text().replace(" ",""),"marker lost"
                            info["marked"]+=1
                        info["placed"]+=1
                    else:
                        content=page.get_textbox(box)
                        digits=lambda s:''.join(c for c in s if c.isdigit())
                        val=data[key]
                        if key in ('기수','반','연락처','생년월일','작성일','신청일'):
                            actual=digits(content);wanted=digits(val)
                            if row.get("fixedYear"):wanted=wanted[4:];actual=actual[-4:]
                            assert wanted==actual,(actual,wanted)
                            assert '기기' not in content and '반반' not in content
                        else:assert val in content,content
                        info["typed"]+=1
    except Exception as e:info["failure"]=str(e)[:130] or type(e).__name__
    info["ms"]=round(1000*(time.perf_counter()-start))
    assert previous==hashlib.sha256(src.read_bytes()).digest()
    stats.append(info)
    if not args.old:
        with pdf.open(target if target.exists() else src) as dest:
            for ix,before in enumerate(original):
                after=render(dest[ix]);w,h=before.size
                canvas=Image.new("RGB",(2*w+36,h+62),"#F3F0EA")
                for i,(im,title) in enumerate(((before,"원본"),(after,'4.3.3   /   '+('가상 데이터' if target.exists() else '입력 제외')))):
                    x=12+i*(w+12);canvas.paste(im,(x,48))
                    ImageDraw.Draw(canvas).text((x,9),title,font=ImageFont.truetype(GOTHIC,19),fill="#232329")
                canvas.save(folder/f"compare-{ix+1}.png")
    if info["miss"] or info["failure"] or info["extra"] or args.old:print(case,info['placed'],info['miss'],info['extra'],info['failure'],flush=True)
(args.folder/('old.json' if args.old else 'new.json')).write_text(json.dumps(stats,ensure_ascii=False,indent=1),encoding='utf8')
print('total',len(stats),{k:sum(v[k] for v in stats) for k in ('signs','matched','placed','markers','marked','texts','typed','overlap','ms')})
if not args.old and any(v['extra'] or v['miss'] or v['failure'] or v['overlap'] or v['signs']!=v['placed'] or v['texts']!=v['typed'] or v['markers']!=v['marked'] for v in stats):sys.exit(1)
