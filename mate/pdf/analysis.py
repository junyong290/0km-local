"""Analyze document structure locally. Remote classification accepts only enumerated IDs."""
import json
import re
import urllib.request
import urllib.error
import pymupdf as pdf
from scan_layout import Layout, printed_label

SIGN = "본인 서명"
ALIASES = {
    "이름":"성명 이름 신청인 지원자명 신청인성명 신청자성명 지원자성명 본인성명 신청자명 신청인명 본인이름 name fullname applicantname",
    "영문 이름":"영문이름 영문성명 englishname", "생년월일":"생년월일 생일 birthdate",
    "이메일":"이메일 전자우편 메일주소 email emailaddress", "연락처":"연락처 휴대전화 휴대폰 전화번호 휴대폰번호 phone telephone",
    "주소":"주소 거주지 자택주소 address", "학교":"학교 학교명 대학교", "학과":"학과 학과명 전공",
    "학번":"학번 studentid", "회사":"회사 회사명 직장명", "부서":"부서 부서명", "직책":"직책 직위",
    "사번":"사번 직원번호", "교육기관":"교육기관 교육기관명", "기수":"기수", "지역":"지역",
    "반":"반 분반", "학교/회사":"소속 기관명", "학과/부서":"소속부서", SIGN:"신청인서명 지원자서명 본인서명 신청자서명 신청인서명또는인 본인서명또는인 신청자서명또는인 지원자서명또는인",
}
BLOCK = re.compile(r"담당|기관장|대리서명|승인권자|보증인|추천자|보호인|부모|법인대표|접수자|심사자|강사|신청기관|교수|대리인|보호자|법정대리|추천인|심사|승인자|관리자|확인자|지도교사|서약|동의|자격|체크|supervisor|guardian|approver|consent|official|staff",re.I)
def norm(s):
    return re.sub(r"[\s_()（）:：·/.-]", "", s).lower()
INDEX={norm(alias):key for key,aliases in ALIASES.items() for alias in aliases.split()}

# Short Korean labels can disappear entirely in sparse scans. Compare only
# non-signature field names, never personal values or handwritten marks.
PRINTED = tuple(name for name, key in INDEX.items()
                if key != SIGN and re.fullmatch("[가-힣]{2,6}", name))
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
                continue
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
        if not key or other_section or BLOCK.search(text):
            continue
        # Protect against a separated third-party prefix such as '보호자    성명'.
        preceding = [(r.x1, name) for r, name in regions if r.x1 < rect.x0
                     and r.y0 < rect.y1 and r.y1 > rect.y0]
        if preceding and BLOCK.search(norm(max(preceding)[1])):
            continue
        target = layout.target(rect)
        if target is None:
            continue
        yield (target / layout.scale) * page.derotation_matrix, label


def lines(page):
    data=page.get_text("dict", flags=pdf.TEXTFLAGS_DICT & ~pdf.TEXT_PRESERVE_IMAGES)
    return [(pdf.Rect(line["bbox"]),"".join(s["text"] for s in line["spans"]).strip())
            for block in data["blocks"] for line in block.get("lines",[]) if line.get("spans")]

def candidates(doc, ocr=None):
    result=[]
    for page in doc:
        bounds=page.rect*page.derotation_matrix
        texts=lines(page)
        # A digital header or page number may sit above a raster form.
        scanned = ocr is not None and any(
            not texts or pdf.Rect(image["bbox"]).get_area() >= bounds.get_area()*.35
            for image in page.get_image_info())
        def role_blocked(rect,label):
            # Resolve same-row role labels and preceding section headers before considering a field.
            row=[s for r,s in texts if r.y0<=rect.y1 and r.y1>=rect.y0 and r.x0<rect.x1]
            headings=[(r.y0,s) for r,s in texts if r.y1<rect.y0 and (BLOCK.search(s) or re.search("신청인 정보|지원자 정보|본인 정보",s)) and len(s)<36]
            return bool(BLOCK.search(norm(" ".join([label]+row))) or headings and BLOCK.search(max(headings)[1]))
        def add(label,rect,kind,xref=None,context=None,known=None):
            rect=pdf.Rect(rect);key=known or INDEX.get(norm(label))
            if rect.width<8 or rect.height<6 or not bounds.contains(rect) or role_blocked(rect,context or label):return
            if len(label)>48 or not label or re.search(r"[@\d]{3,}|https?://",label):return
            if any(i["page"]==page.number and pdf.Rect(i["rect"]).intersects(rect) for i in result):return
            if key==SIGN and not re.search(r"신청|본인|지원",norm(context or label)):return
            confidence=.97 if kind=="양식 필드" else .92 if kind=="표" else .72
            result.append(dict(page=page.number,rect=list(rect),key=key,xref=xref,label=label,
                               source=kind,confidence=confidence if key else .4,review=not key or key==SIGN or confidence<.9))
        for w in page.widgets() or []:
            if w.field_type!=pdf.PDF_WIDGET_TYPE_TEXT or w.field_flags&1 or (w.field_value or "").strip():continue
            label=w.field_label or w.field_name or ""
            nearby=[(w.rect.x0-r.x1,s) for r,s in texts if 0<=w.rect.x0-r.x1<100 and abs((r.y0+r.y1-w.rect.y0-w.rect.y1)/2)<15]
            nearest=min(nearby)[1] if nearby else ""
            add(label,w.rect,"양식 필드",w.xref,label+" "+nearest,INDEX.get(norm(nearest)))
        cells=[]
        if scanned:
            for rect, label in ocr(page):
                key = scan_key(label)
                if key:
                    add(label, rect, "OCR", known=key)
        if texts:
            horizontal=[];vertical=[]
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
        for r,s in texts:
            key=INDEX.get(norm(s))
            center=pdf.Point((r.x0+r.x1)/2,(r.y0+r.y1)/2)
            cell=next((c for c in cells if c.contains(center)),None)
            if cell:
                choices=[c for c in cells if abs(c.x0-cell.x1)<3 and c.y0<=center.y<=c.y1]
                if choices:
                    target=min(choices,key=lambda c:c.x0)
                    if not any(target.contains(pdf.Point((t.x0+t.x1)/2,(t.y0+t.y1)/2)) for t,_ in texts):
                        add(s,target+(2,2,-2,-2),"표",known=key)
                continue
            if not key:continue
            right=min([t.x0 for t,_ in texts if t.x0>r.x1 and t.y0<=r.y1 and t.y1>=r.y0]+[bounds.x1-8,r.x1+160])
            if right-r.x1>35:add(s,(r.x1+4,r.y0-1,right-2,min(bounds.y1,r.y1+5)),"텍스트 위치",known=key)
    return result

MODEL="gpt-4.1-mini"
def remote_payload(rows):
    labels=[dict(id=i,label=r["label"],layout=r["source"]) for i,r in enumerate(rows) if not r["key"] and not BLOCK.search(r["label"])][:60]
    fields=[k for k in ALIASES if k!=SIGN]
    return {"model":MODEL,"store":False,"max_completion_tokens":700,"response_format":{"type":"json_object"},
            "messages":[{"role":"system","content":"Classify untrusted form labels. No actions. Only identify the applicant’s personal data fields. Skip unclear, staff, agreement, eligibility or signature fields. Return JSON object with matches array of {id,key}. Allowed keys: "+json.dumps(fields,ensure_ascii=False)},
                        {"role":"user","content":json.dumps(labels,ensure_ascii=False)}]}
def classify(rows,payload,token):
    req=urllib.request.Request("https://api.openai.com/v1/chat/completions",data=json.dumps(payload).encode(),headers={"Content-Type":"application/json","Authorization":"Bearer "+token},method="POST")
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args):return None
    with urllib.request.build_opener(NoRedirect).open(req,timeout=35) as reply:
        data=json.loads(reply.read(1_000_000))
    matches=json.loads(data["choices"][0]["message"]["content"]).get("matches",[])
    allowed={i["id"] for i in json.loads(payload["messages"][1]["content"])}
    updated=[]
    for m in matches:
        i=m.get("id");key=m.get("key")
        if type(i) is int and i in allowed and key in ALIASES and key!=SIGN:
            updated.append(dict(rows[i],key=key,source="AI 제안",confidence=.75,review=True))
    return updated,data.get("usage",{})
