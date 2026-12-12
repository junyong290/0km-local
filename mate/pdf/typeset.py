"""Typeset in PDF points. Only local fonts allowing editable document embedding."""
import io, math, os, re, struct
from functools import lru_cache
from pathlib import Path
from statistics import median
import pymupdf as pdf
from PIL import Image, ImageFont, ImageChops, ImageDraw

FONTS=Path(os.environ["WINDIR"])/"Fonts"
FACES={"맑은 고딕":"malgun.ttf","바탕":"batang.ttc","굴림":"gulim.ttc",
       "나눔명조":"NanumMyeongjo.ttf","나눔고딕":"NanumGothic.ttf",
       "Noto Serif KR":"NotoSerifKR-Regular.ttf","Noto Sans KR":"NotoSansKR-Regular.ttf"}
SIGN="본인 서명"
class Review(ValueError):
    def __init__(self,row,msg):
        self.row=row
        super().__init__(f"{row['page']+1}쪽 · {row.get('key') or '선택한 칸'} 확인 필요\n{msg}")

def family(name):
    n=re.sub(r"[\s_-]","",name.lower())
    serif=re.search("바탕|batang|명조|serif|myeong|myung|times|song|mincho",n)
    if "noto" in n:return "Noto Serif KR" if serif else "Noto Sans KR"
    if "나눔" in n or "nanum" in n:return "나눔명조" if serif else "나눔고딕"
    if re.search("굴림|돋움|gulim|dotum",n):return "굴림"
    return "바탕" if serif else "맑은 고딕"

def editable(b):
    try:
        off=struct.unpack_from(">I",b,12)[0] if b[:4]==b"ttcf" else 0
        for n in range(min(256,struct.unpack_from(">H",b,off+4)[0])):
            tag,_,x,_=struct.unpack_from(">4sIII",b,off+12+n*16)
            if tag==b"OS/2":return struct.unpack_from(">H",b,x+8)[0] in (0,8)
    except struct.error:pass
    return False

@lru_cache(maxsize=10)
def installed(filename):
    file=FONTS/filename
    if not file.is_file():return
    data=file.read_bytes()
    if editable(data):
        return pdf.Font(fontfile=str(file)),data

def has(font,s):
    return all(c.isspace() or font.has_glyph(ord(c),fallback=False) for c in set(s))

def resolve(page,row,value):
    style=row["style"]
    face=style["face"];bold=style["bold"]
    # Only known families, editable rights and a complete Unicode map qualify.
    for x,_,_,base,*_ in page.get_fonts():
        if not x or not re.search(r"malgun|batang|gulim|notosans|notoserif|nanum",base,re.I):continue
        if family(base)!=face or bool(re.search("bold|bd$",base,re.I))!=bold:continue
        try:
            data=page.parent.extract_font(x)[-1]
            if not data or not editable(data):continue
            f=pdf.Font(fontbuffer=data)
            if has(f,value):return f,data,False
        except (RuntimeError,ValueError):continue
    serif=face in ("바탕","나눔명조","Noto Serif KR")
    for choice in dict.fromkeys([face,"바탕" if serif else "맑은 고딕","맑은 고딕"]):
        for fn in ([FACES[choice].replace(".ttf","Bold.ttf") if choice!="맑은 고딕" else "malgunbd.ttf"] if bold else [])+[FACES[choice]]:
            result=installed(fn)
            if result and has(result[0],value):
                return *result,bold and not result[0].is_bold
    f=pdf.Font("korea")
    if not has(f,value):raise Review(row,"표시할 수 없는 글자가 있어요. 글꼴이나 입력값을 바꿔 주세요.")
    return f,f.buffer,bold

def mid(r):return (r.tl+r.br)/2

def specimens(page):
    for b in page.get_text("rawdict",flags=pdf.TEXTFLAGS_RAWDICT & ~pdf.TEXT_PRESERVE_IMAGES)["blocks"]:
        for line in b.get("lines",[]):
            for s in line["spans"]:
                chars=s["chars"]
                if not chars or not 5<=s["size"]<=30:continue
                r=pdf.Rect(s["bbox"])
                gap=[b["origin"][0]-a["bbox"][2] for a,b in zip(chars,chars[1:])]
                yield dict(box=r,face=family(s["font"]),font=s["font"],size=round(s["size"],2),
                    color="#%06x"%s["color"],bold=bool(s["flags"]&16 or "bold" in s["font"].lower()),
                    tracking=max(-.2,min(1,median(gap))) if gap else 0,baseline=s["origin"][1],
                    direction=round(math.degrees(math.atan2(-line["dir"][1],line["dir"][0]))/90)*90%360)

def decorate(page,rows,cells=()):
    spans=list(specimens(page))
    widgets={w.xref:w for w in page.widgets() or []}
    for n,row in enumerate(rows):
        r=pdf.Rect(row["rect"]);key=row.get("key")
        c=mid(r)
        nearby=sorted(spans,key=lambda a:abs(mid(a["box"]).y-c.y)+.18*abs(a["box"].x1-r.x0))
        label=next((a for a in nearby if abs(mid(a["box"]).y-c.y)<max(10,r.height/2) and a["box"].x1<=r.x0+1),None)
        peers=[a for a in nearby if r.x0-2<=mid(a["box"]).x<=r.x1+2 and abs(mid(a["box"]).y-c.y)<max(90,r.height*3)
               and any(k.contains(mid(a["box"])) and abs(k.x0-r.x0)<6 and abs(k.x1-r.x1)<6 for k in cells)]
        body=[a for a in nearby[:16] if not a["bold"] and a["size"]<=min(16,(label or {"size":14})["size"]+1)]
        ref=(peers or ([label] if label and not label["bold"] else body) or ([label] if label else []) or nearby or [{}])[0]
        size=ref.get("size",min(12,max(9,r.height*.48)))
        color=ref.get("color","#232329")
        if sum(bytes.fromhex(color[1:]))>500:color="#232329"
        center=key==SIGN or (key in ("이름","학번","사번","생년월일","연락처","학과","학교") and row["source"] in ("표","OCR"))
        align="가운데" if center else "왼쪽"
        if peers and row.get("axis")!="below":
            b=ref["box"]
            align="가운데" if abs(mid(b).x-c.x)<4 else "오른쪽" if abs(b.x1-r.x1)<5 else "왼쪽"
        step=[(b["baseline"]-a["baseline"])/size for a in body for b in body if abs(a["box"].x0-b["box"].x0)<4 and size*1.05<b["baseline"]-a["baseline"]<size*1.65]
        st=dict(face=ref.get("face","맑은 고딕"),size=size,color=color,bold=bool(peers and ref.get("bold")),
                align=align,vertical="가운데",wrap=key in ("주소","이메일") or r.height>size*2.6,
                tracking=ref.get("tracking",0),leading=median(step) if step else 1.26,
                baseline=ref.get("baseline"),direction=ref.get("direction",page.rotation),reference=ref.get("font",""))
        st.update(row.get("scan",{}))
        w=widgets.get(row.get("xref"))
        if w:
            if w.text_fontsize and w.text_fontsize>=6:st["size"]=w.text_fontsize
            if w.text_font and family(w.text_font)!="맑은 고딕":st["face"]=family(w.text_font)
            if w.text_color and len(w.text_color) in (1,3):
                st["color"]="#"+"".join(f"{int(k*255):02x}" for k in list(w.text_color)*(3//len(w.text_color)))
            st["align"]={"0":"왼쪽","1":"가운데","2":"오른쪽"}.get(page.parent.xref_get_key(w.xref,"Q")[1],"왼쪽")
        old=row.get("override",{})
        row["autoStyle"]=dict(st)
        st.update(old)
        row.update(id=f"p{page.number+1}-{n+1}",rotation=page.rotation,style=st,
                   reason=row["source"]+" · "+("입력 필드" if w else "같은 열" if peers else "스캔 추정" if row.get("scan") else "주변 본문"))
        row.setdefault("original",list(r))
    return rows

def split_value(row,value):
    parts=row.get("parts")
    if row.get('unit') and value.endswith(row['unit']):value=value[:-1].strip()
    if row["key"] in ("작성일","신청일","날짜 확인") or parts and row["key"]=="생년월일":
        m=re.fullmatch(r"(\d{4})\D*(\d{1,2})\D*(\d{1,2})\D*",value)
        if not m:raise Review(row,"날짜를 연도 네 자리와 월, 일로 입력하세요.")
        from datetime import date
        try:d=date(*map(int,m.groups()))
        except ValueError:raise Review(row,"유효한 연월일을 확인하세요.")
        if not parts:return [(pdf.Rect(row['rect']),value)]
        if row.get("fixedYear") and row['fixedYear']!=d.year:raise Review(row,"원본에 인쇄된 연도와 일치하지 않아요.")
        v=d.strftime("%Y %m %d").split()[1 if row.get('fixedYear') else 0:]
    elif not parts:return [(pdf.Rect(row["rect"]),value)]
    elif row.get("phoneParts"):
        digits=re.sub(r"[\s()-]","",value)
        m=re.fullmatch(r"(02|0\d{2})(\d{3,4})(\d{4})",digits)
        if not m:raise Review(row,"국내 전화번호를 확인해 주세요.")
        v=m.groups()
    else:v=list(value.replace(" ","").replace("-",""))
    if len(v)!=len(parts):raise Review(row,"숫자와 칸 수가 달라요.")
    return list(zip(map(pdf.Rect,parts),v))

def ink_png(data,transparent=False):
    im=Image.open(io.BytesIO(data)).convert("RGBA")
    a=im.getchannel("A")
    box=a.getbbox() if a.getextrema()[0]<250 else ImageChops.invert(im.convert("L")).point(lambda p:255 if p>22 else 0).getbbox()
    if not box:raise ValueError("서명이 비어 있어요.")
    im=im.crop(box)
    if transparent:
        # Preserve the ink colour; opaque paper must not cover the printed marker.
        alpha=im.getchannel("A")
        paper=im.convert("L").point(lambda p:0 if p>=245 else 255)
        im.putalpha(ImageChops.darker(paper,alpha))
        if not im.getbbox():raise ValueError("표식 위에 넣을 서명 잉크가 없어요.")
    out=io.BytesIO();im.save(out,"PNG")
    return out.getvalue(),im.width/im.height

def wrap_lines(s,width,measure,wrap):
    lines=[]
    for para in s.split("\n"):
        while measure(para)>width:
            if not wrap:return []
            n=0
            for i in range(1,min(len(para)+1,512)):
                if measure(para[:i])>width:break
                n=i
            if not n:return []
            cut=para.rfind(" ",0,n+1)
            n=cut if cut>=n*.55 else n
            lines.append(para[:n]);para=para[n:].lstrip()
        lines.append(para)
    return lines

def position(row,rect,font,data,value,direction,st):
    horiz=direction in (0,180)
    width,height=(rect.width,rect.height) if horiz else (rect.height,rect.width)
    pad=min(1 if row.get("literal") else 5,width*.04);available=width-pad*2
    requested=float(st["size"])
    if not 6<=requested<=40 or len(value)>1200:raise Review(row,"크기와 글자 수를 확인하세요.")
    minimum=requested if "size" in row.get("override",{}) else max(min(8,requested),requested*.76)
    for i in range(1+int((requested-minimum)*4)):
        size=requested-i*.25
        tracking=st.get("tracking",0)
        def measure(s):return font.text_length(s,fontsize=size)+max(0,len(s)-1)*tracking
        lines=wrap_lines(value,available,measure,st["wrap"])
        if not lines:continue
        try:
            face=ImageFont.truetype(io.BytesIO(data),round(size*6))
            boxes=[face.getbbox(line,anchor="ls") for line in lines]
            top=min(b[1] for b in boxes)/6;bottom=max(b[3] for b in boxes)/6
        except (OSError,ValueError):
            top=-min(.91,font.ascender)*size;bottom=min(.22,-font.descender)*size
        leading=size*st["leading"]
        span=bottom-top+(len(lines)-1)*leading
        if span>height-1:continue
        y=(height-span)*{"위":.06,"가운데":.5,"아래":.94}[st["vertical"]]-top
        for num,line in enumerate(lines):
            x=pad+(available-measure(line))*{"왼쪽":0,"가운데":.5,"오른쪽":1}[st["align"]]
            loc=(rect.tl+pdf.Point(x,y),rect.bl+pdf.Point(y,-x),rect.br+pdf.Point(-x,-y),rect.tr+pdf.Point(-y,x))[direction//90]
            yield loc,line,size
            y+=leading
        return
    raise Review(row,"내용을 줄이거나 칸을 넓혀 주세요. 작은 글자로 억지로 넣지 않았어요.")
