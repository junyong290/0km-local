"""Authenticated, optional classification. No PDF, profile or ink crosses this boundary."""
import hashlib
import json
import math
import re
from pathlib import Path
import urllib.request
import urllib.error
from urllib.parse import urlsplit
import pymupdf as pdf

SCHEMA = 5
# Only combinations of printed field terminology. Reject values, IDs and free text.
TERMS = re.compile(r"(?:신청자|본인|기본|한글|영문|성명|이름|재학|소속|현재|주소지|주소|거주|거주지|우편|자택|연락|가능한|번호|전화|휴대|핸드폰|이동|통신|전자|메일|이메일|교육|학교|대학교|대학|학부|기관|학과|전공|학번|학생|사원|사번|직장|근무|회사|부서|직책|직위|생년월일|생일|출생|일자|명|란|국문|name|first|last|given|family|contact|school|university|department|major|birth|date|email|mail|phone|number|mobile|address|full|student|id|work|company)+", re.I)
SAFE = {"이름","영문 이름","생년월일","이메일","연락처","주소","학교","학과","학번","회사","부서","직책","사번","교육기관","학교/회사","학과/부서"}
SIGN = "본인 서명"

def label(s):
    s=re.sub(r"[\s.():·/_-]","",s)
    return s if 2<=len(s)<=24 and TERMS.fullmatch(s) else ""

def layout(doc):
    return [[round(p.rect.width,2),round(p.rect.height,2),p.rotation] for p in doc]

def valid(doc, row):
    n=row.get("page")
    if type(n)!=int or not 0<=n<len(doc): return False
    p=doc[n]
    a=row.get("rect")
    if not isinstance(a,list) or len(a)!=4 or not all(type(x) in (int,float) and math.isfinite(x) for x in a): return False
    r=pdf.Rect(a)
    shown=r*p.rotation_matrix
    if shown.width<6 or shown.height<5 or not p.rect.contains(shown):return False
    if row.get("xref"):
        widget=next((w for w in p.widgets() if w.xref==row["xref"]),None)
        if not widget or widget.field_type!=pdf.PDF_WIDGET_TYPE_TEXT or widget.field_flags&1 or widget.field_value or not widget.rect.intersects(r):return False
    return True

LOCAL=SAFE|{SIGN,"기수","지역","반","작성일","신청일","날짜 확인"}
LAYOUT_FIELDS=("page","key","rect","review","xref","source","parts","original","override","scan","unit",
               "literal","fixedYear","dateFormat","phoneParts","resized","recommended","marker","markText","role","seal","required")
STYLE_FIELDS=("face","size","align","vertical","bold","color","wrap","direction","tracking","leading")

def geometry_hash(doc):
    # Do not store raw text or any filled values. The caller also verifies the complete source hash.
    h=hashlib.sha256()
    for p in doc:
        structure=(list(p.cropbox),p.rotation,
                   [(str(d["items"]),str(d["rect"])) for d in p.get_drawings()],
                   [list(w.rect) for w in p.widgets() or []],
                   [list(x["bbox"]) for x in p.get_image_info()],
                   [list(x[:4]) for x in p.get_text("blocks")])
        h.update(json.dumps(structure,separators=(",",":")).encode())
    return h.hexdigest()

def structure(doc, rows):
    maps=[]
    for r in rows:
        if r.get("key") not in LOCAL or not valid(doc,r):continue
        clean={k:r[k] for k in LAYOUT_FIELDS if k in r}
        if r.get("style"):clean["style"]={k:r["style"][k] for k in STYLE_FIELDS if k in r["style"]}
        maps.append(clean)
    return dict(schema=SCHEMA,layout=layout(doc),geometry=geometry_hash(doc),maps=maps)

def recall(doc, entry):
    if not entry or entry.get("schema") not in (3,4,SCHEMA) or layout(doc)!=entry.get("layout"):return []
    if entry.get("schema")==SCHEMA and geometry_hash(doc)!=entry.get("geometry"):return []
    rows=entry.get("maps",[])
    if not rows or any(not valid(doc,r) or "value" in r or r.get("key") not in LOCAL for r in rows):return []
    from typeset import decorate
    clean=[]
    for r in rows:
        if entry["schema"]<SCHEMA and r["key"]==SIGN:continue
        item={k:r[k] for k in LAYOUT_FIELDS if k in r}
        item["source"]="저장한 양식"
        item["review"]=entry["schema"]<SCHEMA or r["key"] in (SIGN,"작성일","신청일","날짜 확인") or r.get("review",True)
        item["storedStyle"]=r.get("style",{})
        clean.append(item)
    for page in doc:decorate(page,[x for x in clean if x["page"]==page.number])
    for r in clean:
        r["style"].update({k:v for k,v in r.pop("storedStyle").items() if k in STYLE_FIELDS})
    return clean

def fields(doc,rows):
    output=[]
    for i,r in enumerate(rows):
        if r.get("key") or r.get("value") or not valid(doc,r):continue
        text=label(r.get("label",""))
        if not text or r.get("source") not in ("OCR","양식 필드","표","텍스트 위치","밑줄"):continue
        p=doc[r["page"]]
        rect=pdf.Rect(r["rect"])*p.rotation_matrix
        context=[a["key"] for a in rows if a.get("key") in SAFE and a["page"]==r["page"] and
                 abs((pdf.Rect(a["rect"])*p.rotation_matrix).y0-rect.y0)<90][:2]
        # The model only gets an opaque reference, never actual coordinates.
        ref=hashlib.sha256(json.dumps([r["page"],list(rect),p.rotation,list(p.rect),text,r.get("xref")]).encode()).hexdigest()[:16]
        output.append(dict(id=i,ref=ref,label=text,near=context,kind="텍스트 위치" if r["source"]=="밑줄" else r["source"]))
        if len(output)>=24:break
    return output

def apply_result(doc,rows,sent,reply):
    current={f["id"]:f for f in fields(doc,rows)}
    allowed={f["id"]:f for f in sent}
    seen=set()
    changes=[]
    for a in reply:
        if not isinstance(a,dict): raise ValueError("결과 형식을 확인할 수 없어요.")
        i=a.get("id")
        if (type(i)!=int or i in seen or i not in allowed or current.get(i)!=allowed[i]
            or a.get("ref")!=allowed[i]["ref"] or a.get("key") not in SAFE|{"?"}):
            raise ValueError("칸 위치나 항목이 달라 적용하지 않았어요.")
        seen.add(i)
        if a["key"]!="?":changes.append((i,a["key"]))
    if seen!=set(allowed): raise ValueError("분석된 항목 수가 달라 적용하지 않았어요.")
    for i,key in changes:rows[i].update(key=key,source="0km AI",review=True,confidence=.7)
    return len(changes)

def unpack(code):
    m=re.fullmatch(r"([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,24})#([A-Za-z0-9_-]{43})",code.strip())
    if not m or len(code)>310 or m[1].lower().endswith((".local",".localhost",".internal")):
        raise ValueError("발표자가 보낸 초대 코드를 그대로 붙여 넣어 주세요.")
    return "https://"+m[1].lower(),m[2]

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):return None

def request(code, path, body=None):
    base, token=unpack(code)
    req=urllib.request.Request(base+"/mate-ai/v1/"+path,data=None if body is None else json.dumps(body,ensure_ascii=False).encode(),
        headers={"User-Agent":"0km-MATE/4.3.3 (Windows x64)","Authorization":"Bearer "+token,"Content-Type":"application/json"})
    try:
        with urllib.request.build_opener(NoRedirect).open(req,timeout=32) as stream:
            return json.loads(stream.read(65536))
    except urllib.error.HTTPError as e:
        raise ValueError({425:"아직 체험 기간 전이에요. 발표자가 알려 준 시작 시각을 확인하세요.",403:"AI 연결이 차단됐어요. 최신 버전과 네트워크를 확인하거나 직접 작성하세요.",401:"초대 코드가 만료되었거나 올바르지 않아요.",413:"문서나 항목 수가 체험 한도를 넘었어요.",
            429:"체험 한도가 소진됐어요. 직접 작성과 PC 저장은 계속 사용할 수 있어요.",
            409:"다른 작업이 진행 중이에요. 잠시 후 같은 작업을 확인하세요.",
            503:"무료 AI를 지금 이용할 수 없어요. 나중에 다시 시도하거나 직접 작성해 저장하세요."}.get(e.code,"분석을 완료하지 못했어요. 직접 입력할 수 있어요.")) from None
    except (OSError,ValueError):
        raise ValueError("서버 응답을 받지 못했어요. 같은 작업을 다시 확인하세요.") from None

def analyze(code,digest,n,size,slots):
    job=hashlib.sha256(("mate3:"+digest+json.dumps(slots,sort_keys=True)).encode()).hexdigest()
    return request(code,"jobs/"+job,dict(pages=n,bytes=size,fields=slots))
