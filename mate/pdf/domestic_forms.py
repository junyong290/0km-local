"""Local geometry and consent rules for printed Korean forms. PDF points, before rotation."""
import math,re
from pathlib import Path
from datetime import date
import pymupdf as pdf
from typeset import SIGN,mid,Review

DATES=("작성일","신청일")
DATE_KEYS=DATES+("생년월일",)
OWNER=r"(?:신청인|신청자|본인|지원자|작성자|지원인|참가자)"
NAME=rf"(?:{OWNER}(?:성명|이름)?|성명|이름)"
MARK=re.compile(r"[(（](서명또는인|서명|인|날인)[)）]")
EXCLUDE=re.compile("직인|인감|법인도장|공인인증|공동인증|전자서명|인증서기반|도장필수|날인필수|자필서명불가")
MANDATORY=re.compile(r"(?:\*|※필수|\[필수\]|\(필수\)|필수입력|필수)")
DASH=r"[-‐‑–－]"
def compact(t):return re.sub(r"\s+","",t)
def clean(t):return MANDATORY.sub("",compact(t)).strip(":：")
def limited(page):return bool(EXCLUDE.search(compact(page.get_text())))
def rect_of(chars):
    r=pdf.Rect()
    for c in chars:r|=pdf.Rect(c["bbox"])
    return r

def spans(page):
    for block in page.get_text("rawdict",flags=pdf.TEXTFLAGS_RAWDICT & ~pdf.TEXT_PRESERVE_IMAGES)["blocks"]:
        for line in block.get("lines",[]):
            if line["dir"][0]<.99:continue
            chars=[c for span in line["spans"] for c in span["chars"] if not c["c"].isspace()]
            if chars:yield ''.join(c["c"] for c in chars),chars

def printed_marks(page):
    for s,chars in spans(page):
        for m in MARK.finditer(s):
            token=chars[m.start():m.end()]
            yield m.group(),rect_of(token),[pdf.Rect(c["bbox"]) for c in token]

def vector_in(page,r):
    for op in page.get_drawings():
        if not (op["rect"]+(-1,-1,1,1)).intersects(r):continue
        if op.get("fill") and not op["rect"].contains(r):return True
        if not op.get("color"):continue
        for item in op["items"]:
            if item[0]=="re":
                p=item[1]
                lines=[(p.tl,p.tr),(p.tr,p.br),(p.br,p.bl),(p.bl,p.tl)]
            elif item[0]=="l":lines=[item[1:3]]
            else:
                if op["rect"].intersects(r):return True
                continue
            for a,b in lines:
                pad=max(.35,(op.get('width') or 1)/2)
                if (pdf.Rect(a,b).normalize()+(-pad,-pad,pad,pad)).intersects(r):return True
    return False

def occupied(page,box):
    if any(pdf.Rect(i["bbox"]).intersects(box) for i in page.get_image_info()):return True
    return vector_in(page,box) or any(a.rect.intersects(box) for a in page.annots() or [])

def marker_mask(page,row):
    """Return only the boxes of this verified marker's glyphs. No generic text exemption."""
    r=pdf.Rect(row['rect'])
    if row["key"]!=SIGN or not row.get('approvedMarker'):raise Review(row,"표식 위 서명은 위치를 확인해 주세요.")
    found=[(b,g) for s,b,g in printed_marks(page) if s==row.get("markText") and list(b)==row['marker']]
    if len(found)!=1 or occupied(page,r):raise Review(row,"표식 또는 주변 선과 기존 서명을 확인해 주세요.")
    marker,glyphs=found[0]
    # Include vertical text and repeated glyphs. Never ignore text adjacent to the token.
    original=list(glyphs)
    for block in page.get_text("rawdict",flags=pdf.TEXTFLAGS_RAWDICT & ~pdf.TEXT_PRESERVE_IMAGES)["blocks"]:
        for line in block.get("lines",[]):
            for span in line["spans"]:
                for c in span["chars"]:
                    b=pdf.Rect(c["bbox"])
                    if b in original:original.remove(b)
                    elif not c["c"].isspace() and b.intersects(r):
                        raise Review(row,"표식 옆의 글자와 겹쳐요.")
    if original:raise Review(row,"표식 문자가 변경됐어요.")
    return glyphs

def local_forms(page, texts, cells, rules, add, blocked):
    """Claim complete layouts before the generic field finder looks for free space."""
    handled=set()
    source=list(spans(page))
    bounds=page.rect*page.derotation_matrix
    def same(a,b):return abs(mid(a).y-mid(b).y)<max(5,min(a.height,b.height)*.6)
    def is_empty(r):
        return r.width>10 and r.height>7 and not page.get_textbox(r).strip() and not occupied(page,r)
    def underline(a,y,b):
        return pdf.Rect(a+2,max(1,y-24),b-2,y-2)
    def claim(r):
        for j,(b,s) in enumerate(texts):
            if b.contains(mid(r)) or r.contains(mid(b)):handled.add(j)
    for s,chars in source:
        box=rect_of(chars)
        name=clean(s); required=bool(MANDATORY.search(s))
        # Literal underscores use glyph extents and the baseline. Unit symbols stay in the original file.
        blanks=list(re.finditer("[_＿]{2,}",s))
        if blanks:
            stem=clean(s[:blanks[0].start()])
            parts=[]
            for m in blanks:
                token=chars[m.start():m.end()]
                b=rect_of(token);baseline=token[0]['origin'][1]
                parts.append(pdf.Rect(b.x0+.2,baseline-max(17,b.height*1.13),b.x1-.2,baseline-.7))
            key=stem;meta={}
            label=stem
            fixed=re.fullmatch(r"(작성일|신청일)?[:：]?(\d{4})년",stem)
            if fixed:
                key=fixed[1] or "날짜 확인";meta['fixedYear']=int(fixed[2])
            elif not stem:key="날짜 확인"
            elif re.fullmatch(NAME,stem):key="이름"
            units=[s[m.end():blanks[i+1].start() if i+1<len(blanks) else len(s)] for i,m in enumerate(blanks)]
            if key in DATE_KEYS+("날짜 확인",):
                if units==(["월","일"] if fixed else ["년","월","일"]):meta['dateFormat']='units'
                elif len(parts)==1 and key!="날짜 확인" and not units[0]:meta['dateFormat']='plain'
                else:continue
            elif key=="연락처" and len(parts)==3:
                if not all(re.fullmatch(DASH,u) for u in units[:2]) or units[-1]:continue
                meta['phoneParts']=True
            elif key in ("이름","기수","반","지역","연락처","주소","이메일") and (len(parts)==1 or key=='이름' and len(parts)==2):
                if key in ("기수","반") and units[0] in ('기','반'):meta['unit']=units[0]
                elif units[0] and not (key=='이름' and MARK.match(units[0])):continue
                parts=parts[:1]
            else:continue
            claim(box)
            if len(parts)>1:meta['parts']=list(map(list,parts))
            add(key if fixed else label or key,parts[0]|parts[-1],"밑줄",known=key,required=required,literal=True,**meta)
        # A single common rule, explicitly for both name and autograph.
        if re.fullmatch(OWNER+r"(?:성명|이름)(?:및|과|/|·)서명",name):
            claim(box)
            rule=next(((a,y,b) for y,a,b in rules if box.x1-3<=a<=box.x1+90 and box.y0<y<box.y1+14 and b-a>=90),None)
            if rule:
                a,y,b=rule
                split=a+(b-a)*.51
                add("성명",underline(a,y,split),"밑줄",known="이름",required=required)
                add(name,underline(split,y,b),"밑줄",known=SIGN,required=required)
    # Parenthesized markers need an applicant context and a genuine row ending.
    for s,chars in source:
        for m in MARK.finditer(s):
            if s[m.end():].strip(":：_＿*"):continue
            mark=rect_of(chars[m.start():m.end()])
            prefix=s[:m.start()]
            earlier=sorted([(b.x0,b,t) for b,t in texts if same(b,mark) and b.x1<=mark.x0+1],key=lambda x:x[0])
            context=clean(prefix)
            label=rect_of(chars[:m.start()]) if prefix else None
            if not context and earlier:
                label=earlier[-1][1];context=clean(earlier[-1][-1])
                if not re.match(NAME,context) and len(earlier)>1 and re.fullmatch(NAME,clean(earlier[-2][-1])):
                    context=clean(earlier[-2][-1])+":"+context
            if not context or not re.fullmatch(NAME+r"[:：]?([_＿]+|[가-힣]{2,5})?",context):continue
            if re.search("안내|작성법|예시|방법|사용|확인서|자필로",context):continue
            if blocked(mark,context):continue
            nxt=[(b,t) for b,t in texts if same(b,mark) and b.x0>=mark.x1 and compact(t).strip("_＿")]
            if any(b.x0-mark.x1<42 and not re.match(OWNER,clean(t)) for b,t in nxt):continue
            claim(mark)
            if label:claim(label)
            meta=dict(seal=m[1] in ("인","날인"),required=bool(MANDATORY.search(prefix)),role="작성자" if "작성자" in context else "신청인" if "신청" in context else "본인 확인")
            labelText=meta['role']+" "+m.group()
            left=label.x1 if label else mark.x0
            cell=next((c for c in cells if c.contains(mid(mark))),None)
            # A standard signature label in a table belongs to the adjacent blank.
            if cell:
                target=next((c for c in cells if abs(c.x0-cell.x1)<1.5 and c.y0<mid(mark).y<c.y1),None)
                if target:
                    if is_empty(target+(2,2,-2,-2)):
                        add(labelText,target+(2,2,-2,-2),"표",known=SIGN,original=list(target),**meta)
                    continue
            free=not prefix and label and re.fullmatch(NAME,context)
            same_rules=sorted([(a,y,b) for y,a,b in rules if mark.y0<y<mark.y1+12 and b-a>20])
            # Never write a guessed name over a name that was already printed.
            if free and not cell:
                line=next(((a,y,b) for a,y,b in same_rules if left-3<=a<b<=mark.x0+1),None)
                if line:
                    target=underline(*line);left=target.x1
                    if is_empty(target):add("성명",target,"밑줄",known="이름")
                elif mark.x0-left>=50:
                    end=min(mark.x0-26,left+150)
                    target=pdf.Rect(left+3,mark.y0-2,end,mark.y1+3)
                    if is_empty(target):add("성명",target,"텍스트 위치",known="이름");left=end
            after=next((underline(a,y,b) for a,y,b in same_rules if mark.x1-2<=a<=mark.x1+48),None)
            trailing=re.match(r"[_＿]{3,}",s[m.end():])
            if trailing:
                token=chars[m.end():m.end()+len(trailing[0])]
                b=rect_of(token);after=pdf.Rect(b.x0+1,b.y0-4,b.x1-1,token[0]["origin"][1]-.7)
            if after is not None:
                if is_empty(after):add(labelText,after,"밑줄",known=SIGN,**meta)
                continue
            # Keep clear of prefilled names even on a single PDF text run.
            high=cell.y0+2 if cell else 1
            low=cell.y1-2 if cell else bounds.y1-1
            h=min(22,max(12,mark.height*1.1));center=mid(mark)
            right=min([b.x0-2 for b,t in nxt]+[cell.x1-2 if cell else bounds.x1-2])
            x=max(1,mark.x0-22,left+1 if left<mark.x0 else mark.x0)
            if cell:x=max(x,cell.x0+2)
            area=pdf.Rect(x,max(high,center.y-h),min(right,mark.x1+18),min(low,center.y+h))
            if not area.contains(center) or occupied(page,area):continue
            add(labelText,area,"서명 표식",known=SIGN,marker=list(mark),markText=m.group(),**meta)
    return handled

def suggest(row,today=None):
    if row.get("key") not in DATES:return ""
    d=today or date.today()
    if row.get("fixedYear",d.year)!=d.year:return ""
    return d.isoformat()

def value_for(row,values):
    key=row.get("key")
    return row.get("value",suggest(row) if key in DATES else "" if key=="날짜 확인" else values.get(key,""))

def review_lines(items,values):
    for i,r in enumerate(items):
        key=r.get('key')
        level="필수" if r.get('required') else "확인" if not key or key in (SIGN,"날짜 확인") or r.get('review') else "권장"
        if key==SIGN:status="서명 선택됨" if r.get("chosen") else "본인 서명 확인 필요"
        elif not key:status="항목 확인 필요"
        elif r.get("review"):status="값 확인 필요" if value_for(r,values) else "직접 입력 필요"
        elif not str(value_for(r,values)).strip():status="정보 미등록"
        else:status="작성 완료"
        yield i,level,key or "빈칸",status

def filename(path,choice,person="",today=None):
    base=re.sub(r"\s+","_",Path(path).stem.strip())[:120] or "문서"
    ending={"날짜":(today or date.today()).strftime("%Y%m%d"),"이름":person}.get(choice)
    suffix=re.sub(r'[\x00-\x1f\\/:*?"<>|\s]+','_',str(ending or "")).strip("._")[:48]
    return base+"_"+(suffix or "작성완료")+".pdf"
