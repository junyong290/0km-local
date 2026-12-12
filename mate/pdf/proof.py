"""The editor, saved copies and batch verification share these drawing commands."""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter
import re, hashlib, math
import pymupdf as pdf
import domestic_forms as kr
from typeset import Review, SIGN, mid, decorate, resolve, split_value, position, ink_png

def rgb(page,z):
    pm=page.get_pixmap(matrix=pdf.Matrix(z,z),colorspace=pdf.csRGB,alpha=False)
    return Image.frombytes("RGB",(pm.width,pm.height),pm.samples)

def px(r,page,z):
    a=r*page.rotation_matrix
    return (math.floor(a.x0*z),math.floor(a.y0*z),math.ceil(a.x1*z),math.ceil(a.y1*z))

def paint(doc,mappings,values,signature,signed):
    from analysis import BLOCK
    placed={}
    markers={}
    if signed:
        # Never trust a cached/user-supplied marker as proof that a text exception is safe.
        for row in mappings:
            if row.get('key')!=SIGN:continue
            page=doc[row['page']]
            if kr.limited(page):raise Review(row,"직인·도장·인증서 등 원본이 지정한 서명 방식을 확인하세요.")
            if row.get("seal") and not row.get("sealAllowed"):
                raise Review(row,"자필 서명이 허용되는 문서인지 확인하세요.")
            if row.get("marker"):
                if not markers:
                    from analysis import candidates
                    markers={(r['page'],tuple(r["marker"]),r["markText"],bool(r.get("seal"))) for r in candidates(doc) if r.get("marker")}
                if (row["page"],tuple(row["marker"]),row.get("markText"),bool(row.get("seal"))) not in markers:
                    raise Review(row,"본인 서명 표식을 다시 확인해 주세요.")
                kr.marker_mask(page,row)
    resources={}
    for row in mappings:
        k=row.get("key")
        sign=k==SIGN
        value=str(row.get("value",values.get(k,""))).strip().replace("\r","")
        if not k or (sign and not signed) or (not sign and not value):continue
        p=doc[row["page"]]
        if "style" not in row:
            legacy=row.get("size")
            row.setdefault("source","직접 지정")
            decorate(p,[row])
            if legacy and legacy!=11:row["style"]["size"]=legacy
        st=row["style"].copy()
        if "size" in row and not row.get("id"):st["size"]=row["size"]
        d=int(st["direction"])%360
        if d not in (0,90,180,270):raise Review(row,"문자 방향을 다시 확인하세요.")
        area=pdf.Rect(row["rect"])
        if area.is_empty or not (p.rect*p.derotation_matrix).contains(area):raise Review(row,"종이 안쪽을 선택해 주세요.")
        if sign:
            nearby=p.get_textbox(pdf.Rect(max(0,area.x0-110),area.y0-2,area.x1,area.y1+2))
            if BLOCK.search(nearby):raise Review(row,"담당자·기관 서명란에는 넣을 수 없어요.")
        if row.get("xref"):
            w=next((w for w in p.widgets() if w.xref==row["xref"]),None)
            if not w or w.field_type!=pdf.PDF_WIDGET_TYPE_TEXT or w.field_flags&1 or w.field_value or not w.rect.contains(area):
                raise Review(row,"기존 입력 필드가 변경되었어요.")
            # Preserve the field frame and the appearances of unrelated annotations.
            if w.fill_color or w.border_color:
                p.draw_rect(w.rect,color=w.border_color or None,fill=w.fill_color or None,width=w.border_width or 1)
            p.delete_widget(w)
        if not sign:
            font,data,faux=resolve(p,row,value)
            token=hashlib.sha256(data).hexdigest()[:14]
            name="M43"+token
            if (p.number,name) not in resources:
                p.insert_font(fontname=name,fontbuffer=data)
                resources[p.number,name]=True
            color=tuple(v/255 for v in bytes.fromhex(st["color"][1:]))
            row["renderedFace"]=font.name
        for rect,text in split_value(row,value):
            if rect.is_empty or not area.contains(rect):raise Review(row,"구분된 입력칸 위치가 달라졌어요.")
            regions=placed.setdefault(p.number,[])
            if any(rect.intersects(box) for box,_,_ in regions):raise Review(row,"입력 영역이 겹쳐요. 칸의 가장자리를 조정하세요.")
            if any(w.rect.intersects(rect) for w in p.widgets() or []):raise Review(row,"다른 입력 필드 위에 놓을 수 없어요.")
            overlay=sign and row.get('marker') and pdf.Rect(row["marker"]).intersects(rect)
            present=p.get_textbox(rect+(1,1,-1,-1)).strip()
            # Text extraction reports the full em box of literal underscores, including
            # the empty air above the rule. Only that empty space can pass the pixel audit.
            literal=not sign and row.get("literal") and re.fullmatch(r"[_＿\s]+",present)
            if present and not overlay and not literal:
                raise Review(row,"기존 글자가 있어요. 빈칸을 다시 지정하세요.")
            if sign and kr.vector_in(p,rect):
                raise Review(row,"표 경계나 필기와 겹쳐요.")
            regions.append((rect,row,"" if sign else text))
            if sign:
                stream,ratio=ink_png(signature,bool(overlay))
                if d%180:ratio=1/ratio
                # Use neighbouring type and the available line height. Never distort the ink.
                fontSize=max(7,min(22,float(st["size"])))
                maxW=min(125,fontSize*8.8)
                maxH=min(42,fontSize*2.35)
                if d%180:maxW,maxH=maxH,maxW
                if row.get("resized"):
                    w=min(rect.width-2,(rect.height-2)*ratio)
                else:w=min(rect.width*.87,rect.height*.74*ratio,maxW,maxH*ratio)
                h=w/ratio

                if min(w,h)<4:raise Review(row,"서명 공간이 너무 작아요.")
                center=mid(rect)
                box=pdf.Rect(center.x-w/2,center.y-h/2,center.x+w/2,center.y+h/2)
                row["inkBox"]=list(box)
                p.insert_image(box,stream=stream,rotate=d,keep_proportion=True)
                continue
            if row.get("parts"):st.update(align="가운데",wrap=False)
            for point,line,size in position(row,rect,font,data,text,d,st):
                row["renderedSize"]=size
                spacing=st.get("tracking",0)
                pieces=list(line) if abs(spacing)>.08 else [line]
                for piece in pieces:
                    p.insert_text(point,piece,fontname=name,fontsize=size,color=color,fill=color,
                        rotate=d,render_mode=2 if faux else 0,border_width=.025)
                    if len(pieces)>1:
                        delta=font.text_length(piece,fontsize=size)+spacing
                        point+=pdf.Point(*[(delta,0),(0,-delta),(-delta,0),(0,delta)][d//90])
    return placed

def audit(original,copy,placed):
    if len(original)!=len(copy):raise ValueError("페이지 수가 달라졌어요.")
    checks=[]
    for src in original:
        dst=copy[src.number]
        if src.rotation!=dst.rotation or src.cropbox!=dst.cropbox or src.mediabox!=dst.mediabox:
            raise ValueError("원본 페이지 방향이나 크기가 달라졌어요.")
        z=min(2.5,3000/max(src.rect.width,src.rect.height))
        before=rgb(src,z);after=rgb(dst,z)
        delta=ImageChops.difference(before,after)
        diff=ImageChops.lighter(ImageChops.lighter(*delta.split()[:2]),delta.split()[-1])
        rest=diff.copy();mask=ImageDraw.Draw(rest)
        for rect,row,text in placed.get(src.number,[]):
            box=px(rect,src,z);change=diff.crop(box).point(lambda k:255 if k>14 else 0)
            changed=change.getbbox()
            if not changed:raise Review(row,"추가한 내용이 보이지 않아요.")
            if not row.get("xref"):
                old=before.crop(box).convert("L")
                dark=old.point(lambda v:255 if v<165 else 0)
                if row.get("key")==SIGN and row.get("marker"):
                    # Only the original printed token, never its surrounding rectangle.
                    drawer=ImageDraw.Draw(dark)
                    for glyph in kr.marker_mask(src,row):
                        x0,y0,x1,y1=px(glyph,src,z)
                        drawer.rectangle((x0-box[0],y0-box[1],x1-box[0]-1,y1-box[1]-1),fill=0)
                if dark.getbbox() and ImageChops.multiply(change,dark.filter(ImageFilter.MaxFilter(3))).getbbox():
                    raise Review(row,"표 경계나 원문과 가까워요. 칸을 옮겨 주세요.")
                if dark.width>6 and dark.height>6 and dark.crop((2,2,dark.width-2,dark.height-2)).histogram()[255]>max(5,dark.width*dark.height*.004):
                    raise Review(row,"원래 인쇄된 내용이 있어 빈칸을 다시 확인해야 해요.")
            if text:
                flat=lambda s:re.sub(r"\s+","",s)
                content=dst.get_textbox(rect+(-3,-3,3,3))
                if flat(text) not in flat(content) or "\ufffd" in content or "□" in content:
                    raise Review(row,"글자 누락이나 잘림이 의심돼요. 글꼴과 칸을 확인하세요.")
            if min(changed[0],changed[1],change.width-changed[2],change.height-changed[3])<1 and not row.get("xref"):
                raise Review(row,"글자나 서명이 경계에 닿았어요.")
            checks.append((src.number,row["key"],changed))
            mask.rectangle((box[0],box[1],box[2]-1,box[3]-1),fill=0)
        # Adding an alpha channel to a page can shift antialiasing by one level.
        if rest.getextrema()[1]>2:
            raise ValueError(f"{src.number+1}쪽에서 지정한 칸 밖의 변화가 발견됐어요. 위치를 다시 확인해 주세요.")
    return checks

def write_copy(src,dest,mappings,values,signature,signed):
    from mate_pdf import validate
    if Path(dest).exists() or Path(src).resolve()==Path(dest).resolve():raise ValueError("새 사본 경로를 선택하세요.")
    with pdf.open(src) as doc:
        validate(doc)
        placed=paint(doc,mappings,values,signature,signed)
        if not placed:raise ValueError("입력값과 작성할 칸을 지정하세요.")
        doc.subset_fonts()
        result=doc.tobytes(garbage=3,deflate=True)
    with pdf.open(src) as original,pdf.open(stream=result,filetype="pdf") as copy:
        report=audit(original,copy,placed)
    with Path(dest).open("xb") as out:out.write(result)
    return report
