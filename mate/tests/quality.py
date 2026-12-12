"""Synthetic hold-out layouts. Truth is defined in page points before detection."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import argparse,sys,io,time,json,hashlib,os
import pymupdf as pdf
parser=argparse.ArgumentParser()
parser.add_argument("out",type=Path)
parser.add_argument("--legacy",type=Path)
args=parser.parse_args()
base=args.out;base.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(args.legacy or Path(__file__).resolve().parents[1]/"pdf"))
import mate_pdf as app
import analysis
from types import SimpleNamespace

fonts=Path(os.environ['WINDIR'])/'Fonts'
serif=fonts/'batang.ttc'
gothic=fonts/'malgun.ttf'
SIGN="본인 서명"
values={"이름":"김호두","연락처":"010-0000-0000","주소":"예시특별시 구름구 노을대로 123, 하늘마을 제2회관 304호","이메일":"sample@example.org","학교":"예시대학교","학번":"27014562","생년월일":"2001.02.03"}
im=Image.new("RGBA",(620,180))
pen=ImageDraw.Draw(im)
pen.line([(128,107),(165,49),(199,121),(234,73),(257,109),(349,65),(298,119),(440,80)],fill="#483339",width=6)
pen.text((449,62),"예제",font=ImageFont.truetype(str(gothic),32),fill="#483339")
buf=io.BytesIO();im.save(buf,"PNG");mark=buf.getvalue()
forms=["고딕","명조","작은표","긴주소","생년월일","학번","두열","담당자","기입완료","여러쪽","회전90","회전180","회전270","전자양식","본인외","안내문","밑줄","이름서명","잘린쪽","아래칸","년월일","빈여백"]
def make(case,path):
    truth=[]
    with pdf.open() as d:
        font=serif if case in ("명조","긴주소","회전90","여러쪽","생년월일","이름서명","아래칸") else gothic
        size=8.5 if case=="작은표" else 9 if case in ("두열","학번","잘린쪽") else 12
        for index in range(2 if case=="여러쪽" else 1):
            p=d.new_page(width=480,height=440)
            if case=="잘린쪽":p.set_cropbox(pdf.Rect(12,16,470,420))
            def label(x,y,s,n=size):
                p.insert_text((x,y),s,fontsize=n,fontname="source",fontfile=str(font),color=(.12,.14,.18))
            def line(a,b):p.draw_line(a,b,width=.65,color=(.34,.36,.4))
            def grid(xs,ys):
                for y in ys:line((xs[0],y),(xs[-1],y))
                for x in xs:line((x,ys[0]),(x,ys[-1]))
            def expect(key,box,n=size):
                truth.append(dict(page=index,key=key,box=box,size=n,family="Batang" if font==serif else "Malgun"))
            label(32,50,"0km    /    "+case+"    ·    신청서",17)
            label(32,82,"예시 자료입니다. 기입란을 확인해 주세요.")
            if case=="전자양식":
                label(42,128,"성명")
                w=pdf.Widget();w.rect=pdf.Rect(130,105,393,143);w.field_type=pdf.PDF_WIDGET_TYPE_TEXT;w.field_name="applicantname";w.text_fontsize=10
                p.add_widget(w);expect("이름",[130,105,393,143],10)
            elif case=="안내문":label(36,183,"신청인의 성명과 주소를 먼저 확인한 뒤 작성하세요.")
            elif case=="빈여백":label(42,418,"성명")
            elif case=="년월일":
                label(32,144,"생년월일")
                for x,s in zip((207,275,355),"년월일"):label(x,144,s)
                expect("생년월일",[78,123,356,157])
            elif case in ("학번","생년월일"):
                xs=[32,138,245,338,427] if case=="생년월일" else [32]+[138+i*33 for i in range(9)]
                grid(xs,[115,154]);label(43,139,case);expect(case,[138,115,xs[-1],154])
            elif case in ("밑줄","이름서명"):
                label(39,144,"성명");line((93,148),(255,148));expect("이름",[90,119,256,149])
                if case=="이름서명":
                    label(273,144,"(서명)");line((331,148),(433,148));expect(SIGN,[330,115,434,149])
            elif case=="아래칸":
                grid([30,176,420],[110,145,199])
                label(65,131,"성명");label(262,131,"학교명")
                expect("이름",[30,145,176,199]);expect("학교",[176,145,420,199])
            elif case=="두열":
                grid([30,92,196,279,420],[120,158]);label(40,142,"성명");label(207,142,"연락처")
                expect("이름",[92,120,196,158]);expect("연락처",[279,120,420,158])
            else:
                keys=[("성명","이름"),("연락처","연락처"),("본인 서명",SIGN)]
                if case=="담당자":keys=[("신청인 서명",SIGN),("담당자 서명",None)]
                if case=="본인외":keys=[("보호자 성명",None),("기관장 서명",None)]
                if case=="긴주소":keys=[("주소","주소")]
                if case=="기입완료":keys[0]=("성명",None)
                if index:keys=[("학교명","학교"),("이메일","이메일")]
                height=23 if case=="작은표" else 68 if case=="긴주소" else 48
                end=325 if case=="긴주소" else 425
                grid([32,145,end],[115+height*i for i in range(len(keys)+1)])
                for i,(text,key) in enumerate(keys):
                    y=115+i*height;label(41,y+height/2+size*.35,text)
                    if key:expect(key,[145,y,end,y+height])
                    elif case=="기입완료":label(220,y+28,"예시값")
            if case.startswith("회전"):p.set_rotation(int(case[2:]))
        d.subset_fonts()
        d.save(path,deflate=True,garbage=3)
    return truth

def render(p):
    pix=p.get_pixmap(matrix=pdf.Matrix(1.6,1.6))
    return Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
records=[]
for num,case in enumerate(forms,1):
    folder=base/f"{num:02d}-{case}";folder.mkdir(exist_ok=True)
    path=folder/'original.pdf'
    if not args.legacy:
        truth=make(case,path)
        (folder/'truth.json').write_text(json.dumps(truth,ensure_ascii=False),encoding='utf8')
    else:truth=json.loads((folder/'truth.json').read_text(encoding='utf8'))
    src=hashlib.sha256(path.read_bytes()).hexdigest()
    version="4.2" if args.legacy else "4.3"
    dest=folder/(version+".pdf")
    if dest.exists():dest.unlink()
    started=time.perf_counter()
    with pdf.open(path) as d:items=analysis.candidates(d)
    remaining=list(truth)
    stats=dict(case=case,targets=len(truth),found=0,wrong=0,missing=[],placed=0,signatures=0,signatureErrors=0,style=[],review=0,error=None)
    pairs=[]
    for item in items:
        match=next((a for a in remaining if a["page"]==item["page"] and a["key"]==item.get("key") and pdf.Rect(a["box"]).contains(pdf.Rect(item["rect"]))),None)
        if not match:stats['wrong']+=1;continue
        remaining.remove(match);pairs.append((item,match));stats['found']+=1
        stats['review']+=int(item['review'] and item["key"]!=SIGN)
    stats["missing"]=[r["key"] for r in remaining]
    if pairs:
        try:
            app.write_copy(path,dest,[pair[0] for pair in pairs],values,mark,True)
            with pdf.open(dest) as d:
                for item,expected in pairs:
                    p=d[item["page"]];box=pdf.Rect(expected['box'])
                    if item["key"]==SIGN:
                        ok=any(box.contains(pdf.Rect(a['bbox'])) for a in p.get_image_info())
                        stats['signatures']+=1;stats['signatureErrors']+=int(not ok)
                    else:
                        spans=[s for block in p.get_text("dict",clip=box)["blocks"] for line in block.get("lines",[]) for s in line["spans"]]
                        text="".join(a["text"] for a in spans).replace(" ","")
                        if item["key"]=="생년월일":text="".join(c for c in text if c.isdigit())
                        ok=values[item["key"]].replace(" ","").replace(".","" if item["key"]=="생년월일" else ".") in text
                        if spans:
                            style=spans[0];stats["style"].append([style["font"],round(style["size"],2),expected['family'] in style["font"],round(abs(style["size"]-expected["size"]),2)])
                    if case in ("생년월일","학번","년월일"):
                        bounds={"생년월일":[138,245,338,427],"년월일":[83,221,289,355],"학번":[138+33*i for i in range(9)]}[case]
                        want=["2001","02","03"] if case!="학번" else list(values["학번"])
                        intervals=[(83,206),(221,274),(289,354)] if case=="년월일" else zip(bounds,bounds[1:])
                        parts=[p.get_textbox(pdf.Rect(left,box.y0,right,box.y1)).strip() for left,right in intervals]
                        ok=ok and parts==want
                    stats['placed']+=int(ok)
        except Exception as e:stats["error"]=str(e)
    stats["ms"]=round((time.perf_counter()-started)*1000,1)
    assert src==hashlib.sha256(path.read_bytes()).hexdigest()
    records.append(stats)
    if stats["wrong"] or stats["placed"]!=len(truth) or stats['error']:print(case,stats,flush=True)
    if args.legacy:
        sheet=Image.new("RGB",(3*768,578),"#F3F0EA")
        for i,(title,fn) in enumerate([("원본",path),("4.2.0",dest),("4.3.0",folder/"4.3.pdf")]):
            ImageDraw.Draw(sheet).text((i*768+43,14),title,font=ImageFont.truetype(str(gothic),24),fill="#232329")
            if fn.is_file():
                with pdf.open(fn) as doc:
                    page=render(doc[0]);sheet.paste(page.crop((0,0,min(768,page.width),min(520,page.height))),(768*i,58))
        sheet.save(folder/'compare.png')
(base/('stats-'+version+'.json')).write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding="utf8")
print("TOTAL",version,{k:sum(r[k] for r in records) for k in ("targets","found","wrong","placed","signatures","signatureErrors","review","ms")})
if not args.legacy and any(r["wrong"] or r["targets"]!=r["placed"] or r["error"] for r in records):sys.exit(1)
