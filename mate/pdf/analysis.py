"""Analyze document structure locally. Remote classification accepts only enumerated IDs."""
import math
import re
import domestic_forms as kr
from trial import label as possible_field
import pymupdf as pdf
from typeset import decorate, mid
from scan_layout import Layout, printed_label, scan_style

SIGN = "본인 서명"
ALIASES = {
    "이름":"성명 이름 신청인 지원자명 신청인성명 신청자성명 지원자성명 본인성명 신청자명 신청인명 본인이름 name fullname applicantname",
    "영문 이름":"영문이름 영문성명 englishname", "생년월일":"생년월일 생일 birthdate",
    "이메일":"이메일 전자우편 메일주소 email emailaddress", "연락처":"연락처 휴대전화 휴대폰 전화번호 휴대폰번호 phone telephone",
    "주소":"주소 거주지 자택주소 address", "학교":"학교 학교명 대학교", "학과":"학과 학과명 전공",
    "학번":"학번 studentid", "회사":"회사 회사명 직장명", "부서":"부서 부서명", "직책":"직책 직위",
    "사번":"사번 직원번호", "교육기관":"교육기관 교육기관명", "기수":"기수", "지역":"지역",
    "작성일":"작성일 작성일자","신청일":"신청일 신청일자","날짜 확인":"날짜",
    "반":"반 분반", "학교/회사":"소속 기관명", "학과/부서":"소속부서", SIGN:"작성자서명 작성자서명또는인 참가자서명 신청인서명 지원자서명 본인서명 신청자서명 신청인서명또는인 본인서명또는인 신청자서명또는인 지원자서명또는인",
}
BLOCK = re.compile(r"직인|인감|전자서명|담당|기관장|대리서명|승인권자|보증인|추천자|보호인|부모|법인대표|접수자|심사자|강사|신청기관|교수|대리인|보호자|법정대리|추천인|심사|승인자|관리자|확인자|지도교사|서약|동의|자격|체크|supervisor|guardian|approver|consent|official|staff",re.I)
def norm(s):
    return re.sub(r"[\s_()（）:：·/.-]", "", s).lower()
INDEX={norm(alias):key for key,aliases in ALIASES.items() for alias in aliases.split()}

# Short Korean labels can disappear entirely in sparse scans. Compare only
# non-signature field names, never personal values or handwritten marks.
PRINTED = tuple(name for name, key in INDEX.items()
                if key not in (SIGN,"날짜 확인") and re.fullmatch("[가-힣]{2,6}", name))
APPLICANT = re.compile(r"(신청인|신청자|지원자|본인)(정보|인적사항|기재란|작성란)")
OTHER_SECTION = re.compile(r"(담당|기관장|교수|대리인|보호자|법정대리|추천|심사|승인|관리자|확인자|보증인|지도교사)")


def scan_key(text):
    key = INDEX.get(norm(text))
    if not key and text.isascii():
        # Windows can read a narrow Latin l as I.
        shape = norm(text).replace("l", "i")
        matches = {v for k, v in INDEX.items() if k.isascii() and k.replace("l", "i") == shape}
        if len(matches) == 1:
            return matches.pop()
    return key


def read_scan(page, tool):
    layout = Layout(page)
    regions = []
    for box, readings in zip(layout.blocks, layout.read(tool)):
        blocked = next((s for s in readings if BLOCK.search(norm(s))), None)
        recognized = {key: s for s in readings if (key := scan_key(s))}
        if blocked:
            label = blocked
        elif any(APPLICANT.fullmatch(norm(s)) for s in readings):
            label = next(s for s in readings if APPLICANT.fullmatch(norm(s)))
        elif len(recognized) == 1:
            label = next(iter(recognized.values()))
        elif len(recognized) > 1:
            # Conflicting readings require manual placement.
            continue
        else:
            label = printed_label(layout.ink.crop(box), PRINTED)
            if label is None:
                label = next((s for s in readings if possible_field(s)), None)
                if not label: continue
        regions.append((pdf.Rect(box), label))

    # Map coordinates only after resolving rows, columns and roles in display order.
    other_section = False
    for rect, label in regions:
        text = norm(label)
        if APPLICANT.fullmatch(text):
            other_section = False
            continue
        if OTHER_SECTION.search(text) and re.search("정보|인적사항|기재|작성|확인란|전용", text):
            other_section = True
            continue
        key = scan_key(text)
        if (not key and not possible_field(text)) or other_section or BLOCK.search(text):
            continue
        # Protect against a separated third-party prefix such as '보호자    성명'.
        preceding = [(r.x1, name) for r, name in regions if r.x1 < rect.x0
                     and r.y0 < rect.y1 and r.y1 > rect.y0]
        if preceding and BLOCK.search(norm(max(preceding)[1])):
            continue
        target = layout.target(rect)
        if target is None:
            continue
        if isinstance(getattr(layout,"angle",None),float):
            st=scan_style(layout,tuple(map(round,rect)),label,page.rotation)
            if layout.angle:
                a=math.radians(layout.angle)
                center=pdf.Point(layout.ink.width/2,layout.ink.height/2)
                rel=mid(target)-center
                pt=center+pdf.Point(rel.x*math.cos(a)-rel.y*math.sin(a),rel.x*math.sin(a)+rel.y*math.cos(a))
                # Inscribe a safe axis-aligned rectangle in the slanted cell.
                w=(target.width-abs(math.sin(a))*target.height)/2
                h=(target.height-abs(math.sin(a))*target.width)/2
                if w<5 or h<5:continue
                target=pdf.Rect(pt.x-w,pt.y-h,pt.x+w,pt.y+h)
        else:st={}
        pos=(target / layout.scale) * page.derotation_matrix
        pos.style=st
        yield pos,label


def lines(page):
    data=page.get_text("dict", flags=pdf.TEXTFLAGS_DICT & ~pdf.TEXT_PRESERVE_IMAGES)
    return [(pdf.Rect(line["bbox"]),"".join(s["text"] for s in line["spans"]).strip())
            for block in data["blocks"] for line in block.get("lines",[]) if line.get("spans")]

def candidates(doc, ocr=None):
    result=[]
    for page in doc:
        start=len(result)
        bounds=page.rect*page.derotation_matrix
        texts=lines(page)
        restricted=kr.limited(page)
        # A digital header or page number may sit above a raster form.
        scanned = ocr is not None and any(
            not texts or pdf.Rect(image["bbox"]).get_area() >= bounds.get_area()*.35
            for image in page.get_image_info())
        def role_blocked(rect,label):
            # Resolve same-row role labels and preceding section headers before considering a field.
            row=[s for r,s in texts if r.y0<=rect.y1 and r.y1>=rect.y0 and r.x0<rect.x1]
            headings=[(r.y0,s) for r,s in texts if r.y1<rect.y0 and (BLOCK.search(s) or re.search("신청인 정보|지원자 정보|본인 정보",s)) and len(s)<36]
            # A new explicit applicant row can follow a staff section. Only that
            # row overrides the earlier heading. Same-row role exclusions win.
            explicit=bool(re.fullmatch(r"(신청인|신청자|본인|지원자|작성자|참가자)(성명|이름|서명|서명또는인)",norm(label)))
            return bool(BLOCK.search(norm(" ".join([label]+row))) or (not explicit and headings and BLOCK.search(max(headings)[1])))
        def add(label,rect,kind,xref=None,context=None,known=None,**meta):
            rect=pdf.Rect(rect);key=known or INDEX.get(norm(label))
            if rect.width<8 or rect.height<6 or not bounds.contains(rect) or role_blocked(rect,context or label):return
            if len(label)>48 or not label or re.search(r"[@\d]{3,}|https?://",label):return
            if any(i["page"]==page.number and pdf.Rect(i["rect"]).intersects(rect) for i in result):return
            if key==SIGN:
                if restricted or not re.search(r"신청|본인|지원|작성자|참가자",norm(context or label)):return
                if kind!="OCR" and kr.occupied(page,rect):return
                meta.setdefault("role","작성자" if "작성자" in label else "신청인" if "신청" in label else "본인")
            meta.setdefault("required",bool(kr.MANDATORY.search(label)))
            if key in kr.DATE_KEYS:meta.setdefault("dateFormat","units" if meta.get("parts") else "plain")
            confidence=.97 if kind=="양식 필드" else .92 if kind=="표" else .72
            result.append(dict(page=page.number,rect=list(rect),key=key,xref=xref,label=label,
                               source=kind,**meta,confidence=confidence if key else .4,review=not key or key in (SIGN,"작성일","신청일","날짜 확인") or confidence<.9))
        for w in page.widgets() or []:
            if w.field_type!=pdf.PDF_WIDGET_TYPE_TEXT or w.field_flags&1 or (w.field_value or "").strip():continue
            label=w.field_label or w.field_name or ""
            nearby=[(w.rect.x0-r.x1,s) for r,s in texts if 0<=w.rect.x0-r.x1<100 and abs((r.y0+r.y1-w.rect.y0-w.rect.y1)/2)<15]
            nearest=min(nearby)[1] if nearby else ""
            add(label,w.rect+(1.5,1.5,-1.5,-1.5),"양식 필드",w.xref,label+" "+nearest,INDEX.get(norm(nearest)),original=list(w.rect))
        cells=[]
        if scanned:
            for rect, label in ocr(page):
                key = scan_key(label)
                if key or possible_field(label):
                    add(label, rect, "OCR", known=key, scan=getattr(rect,"style",{}))
        horizontal=[];vertical=[]
        if texts:
            for path in page.get_drawings():
                for item in path["items"]:
                    segments=[]
                    if item[0]=="re":
                        r=item[1];segments=[(r.tl,r.tr),(r.bl,r.br),(r.tl,r.bl),(r.tr,r.br)]
                    elif item[0]=="l":segments=[(item[1],item[2])]
                    for a,b in segments:
                        if abs(a.y-b.y)<1 and abs(a.x-b.x)>5:horizontal.append((a.y,min(a.x,b.x),max(a.x,b.x)))
                        if abs(a.x-b.x)<1 and abs(a.y-b.y)>5:vertical.append((a.x,min(a.y,b.y),max(a.y,b.y)))
            # Only adjacent rules spanning the complete cell can describe a writable rectangle.
            for idx,(top,left,right) in enumerate(sorted(horizontal)[:1200]):
                lowers=sorted(y for y,x0,x1 in horizontal if y>top+5 and x0<=left+2 and x1>=right-2)
                if not lowers:continue
                bottom=lowers[0]
                xs=sorted(set(round(x,1) for x,y0,y1 in vertical if left-2<=x<=right+2 and y0<=top+2 and y1>=bottom-2))
                cells.extend(pdf.Rect(a,top,b,bottom) for a,b in zip(xs,xs[1:]))
        cells=list({tuple(round(v,2) for v in c):c for c in cells}.values())
        def empty(t):
            return not any(t.contains(mid(box)) for box,name in texts if name) and not any(t.intersects(w.rect) for w in page.widgets() or [])
        handled=kr.local_forms(page,texts,cells,horizontal,add,role_blocked)
        for index,(r,s) in enumerate(texts):
            if index in handled:continue
            key=INDEX.get(norm(kr.clean(s)))
            if not key and not possible_field(s):continue
            center=mid(r)
            cell=next((c for c in cells if c.contains(center)),None)
            if cell:
                row=sorted([c for c in cells if c.y0<=center.y<=c.y1],key=lambda k:k.x0)
                choices=[c for c in row if c.x0>=cell.x1-1.5]
                if choices and choices[0].x0-cell.x1<3 and empty(choices[0]):
                    target=choices[0]
                    if key in ("학번","사번","생년월일","작성일","신청일","연락처"):
                        boxes=[]
                        for slot in choices:
                            if not empty(slot) or (boxes and abs(slot.x0-boxes[-1].x1)>2):break
                            if slot.width>max(150 if key=="생년월일" else 84,slot.height*2):break
                            boxes.append(slot)
                        if (key in kr.DATE_KEYS+("연락처",) and len(boxes)==3) or (key not in kr.DATE_KEYS+("연락처",) and 3<=len(boxes)<=20 and max(b.width for b in boxes)<42):
                            parts=[list(t+(1,1,-1,-1)) for t in boxes]
                            add(s,(boxes[0]|boxes[-1])+(1,1,-1,-1),"표",known=key,parts=parts,phoneParts=key=="연락처",original=list(boxes[0]|boxes[-1]))
                            continue
                    add(s,target+(2,2,-2,-2),"표",known=key,original=list(target))
                elif len(row)>1 and all(not empty(t) for t in row):
                    target=next((c for c in cells if abs(c.y0-cell.y1)<2 and abs(cell.x0-c.x0)<2 and abs(cell.x1-c.x1)<2 and empty(c)),None)
                    if target:add(s,target+(2,2,-2,-2),"표",known=key,original=list(target),axis="below")
                continue
            following=sorted([(t.x0,t,name) for t,name in texts if t.x0>r.x1 and t.y0<=r.y1 and t.y1>=r.y0],key=lambda a:a[0])
            end=following[0][0] if following else bounds.x1-12
            rules=sorted([(x0,y,x1) for y,x0,x1 in horizontal if r.y0<y<r.y1+16 and r.x1-3<=x0<r.x1+360 and x1-x0>22])
            if key=="연락처" and len(following)>=2 and all(kr.re.fullmatch(kr.DASH,v.strip()) for _,t,v in following[:2]):
                parts=[list(pdf.Rect(x+2,y-21,b-2,y-2)) for x,y,b in rules[:3]]
                if len(parts)==3:
                    add(s,pdf.Rect(parts[0])|pdf.Rect(parts[-1]),"밑줄",known=key,parts=parts,phoneParts=True)
                    continue
            if key in kr.DATE_KEYS and [v.strip() for _,t,v in following[:3]]==["년","월","일"]:
                starts=[r.x1]+[t.x1 for _,t,v in following[:2]]
                parts=[[a+2,r.y0-2,x-2,r.y1+2] for a,(x,_,_) in zip(starts,following)]
                if all(pdf.Rect(part).width>14 for part in parts):
                    add(s,(parts[0][0],r.y0-2,parts[-1][2],r.y1+2),"텍스트 위치",known=key,parts=parts)
                continue
            if rules and rules[0][0]<end:
                a,y,b=rules[0]
                target=pdf.Rect(a+2,max(1,min(r.y0-1,y-19)),min(b,end)-2,y-1.6)
                if empty(target):add(s,target,"밑줄",known=key,unit=following[0][2] if key in ("기수","반") and following and following[0][2] in ("기","반") else "")
                continue
            # Unruled space is never auto-confirmed. Avoid footers and already written lines.
            right=min(end,r.x1+160)
            if following and not INDEX.get(norm(following[0][2])):continue
            if r.y1<bounds.y1-35 and right-r.x1>35:
                add(s,(r.x1+4,r.y0-1,right-2,min(bounds.y1,r.y1+5)),"텍스트 위치",known=key)
        result[start:]=sorted(result[start:],key=lambda v:(round(pdf.Rect(v["rect"]).y0/12),v["rect"][0]))
        decorate(page,result[start:],cells)
    return result
