import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import hashlib
import json
from pathlib import Path
import tkinter as tk
from tkinter import ttk, messagebox, simpledialog
import pymupdf as pdf
from PIL import Image, ImageTk
from analysis import candidates, read_scan, remote_payload, classify, ALIASES, SIGN, BLOCK
from vault import migrate

OCR_TOOL=Path(__file__).with_name("MateOcr.exe")

def ocr(page):
    return list(read_scan(page, OCR_TOOL))


class Workbench:
    def __init__(self,root,mode,src,output,core,data):
        from appearance import apply_theme
        apply_theme(root)
        self.root,self.mode,self.src,self.output,self.core=root,mode,src,output,core
        self.data=migrate(data);self.doc=pdf.open(src);core.validate(self.doc)
        self.done=False;self.page=0;self.zoom=1;self.items=[];self.selected=None;self.drag=None;self.photo=None;self.busy=False
        self.pool=ThreadPoolExecutor(max_workers=1);root.protocol("WM_DELETE_WINDOW",self.close)
        with open(src,"rb") as f:self.digest=hashlib.file_digest(f,"sha256").hexdigest()
        self.profile=tk.StringVar(value=data["active"]);self.key=tk.StringVar(value="이름");self.value=tk.StringVar();self.size=tk.DoubleVar(value=11);self.sig=tk.StringVar(value=data["activeSign"])
        self.original=tk.BooleanVar();self.remember=tk.BooleanVar();self.status=tk.StringVar(value="문서 구조를 읽고 있어요…");self.position=tk.StringVar()
        root.title("0km MATE · 신청서 작성");root.geometry("1040x720");root.minsize(740,540)
        main=ttk.Panedwindow(root,orient="horizontal");main.pack(fill="both",expand=True)
        paper=ttk.Frame(main,padding=10);side=ttk.Frame(main,padding=12,width=300);main.add(paper,weight=4);main.add(side,weight=1)
        wrap=ttk.Frame(paper);wrap.pack(fill="both",expand=True);self.canvas=tk.Canvas(wrap,bg="#dedad2",highlightthickness=0)
        sx=ttk.Scrollbar(wrap,orient="horizontal",command=self.canvas.xview);sy=ttk.Scrollbar(wrap,command=self.canvas.yview)
        self.canvas.configure(xscrollcommand=sx.set,yscrollcommand=sy.set);self.canvas.grid(row=0,column=0,sticky="nsew");sy.grid(row=0,column=1,sticky="ns");sx.grid(row=1,column=0,sticky="ew");wrap.columnconfigure(0,weight=1);wrap.rowconfigure(0,weight=1)
        nav=ttk.Frame(paper);nav.pack(fill="x")
        def button(p,title,fn):ttk.Button(p,text=title,command=fn).pack(side="left",padx=2)
        button(nav,"◀",lambda:self.turn(-1));ttk.Label(nav,textvariable=self.position).pack(side="left");button(nav,"▶",lambda:self.turn(1));button(nav,"−",lambda:self.magnify(.8));button(nav,"+",lambda:self.magnify(1.25));ttk.Checkbutton(nav,text="원본 비교",variable=self.original,command=self.render).pack(side="left")
        ttk.Label(side,text="내 정보로 작성",font=("Malgun Gothic",18,"bold")).pack(anchor="w");ttk.Label(side,text="사용할 프로필").pack(anchor="w",pady=(10,2))
        profiles=ttk.Combobox(side,textvariable=self.profile,values=list(data["profiles"]),state="readonly");profiles.pack(fill="x");profiles.bind("<<ComboboxSelected>>",self.change_profile)
        self.list=tk.Listbox(side,height=7,exportselection=False);self.list.pack(fill="x",pady=6);self.list.bind("<<ListboxSelect>>",self.select_list)
        self.keys=ttk.Combobox(side,textvariable=self.key,values=self.available());self.keys.pack(fill="x");self.keys.bind("<<ComboboxSelected>>",lambda _:self.value.set(self.values().get(self.key.get(),"")))
        ttk.Label(side,text="사본에 넣을 값").pack(anchor="w");ttk.Entry(side,textvariable=self.value).pack(fill="x")
        bar=ttk.Frame(side);bar.pack(fill="x",pady=3);ttk.Label(bar,text="글자 크기").pack(side="left");ttk.Spinbox(bar,from_=6,to=32,textvariable=self.size,width=5).pack(side="left")
        button(bar,"수정 · 확인",self.apply);button(bar,"빼기",self.remove)
        ttk.Label(side,text="새 칸은 종이 위에 드래그하세요.\n기존 칸은 드래그로 이동, 우측 아래로 크기 조절.",wraplength=275).pack(anchor="w",pady=5)
        ttk.Label(side,text="사용할 자필 서명").pack(anchor="w");ttk.Combobox(side,textvariable=self.sig,values=list(data["signatures"]),state="readonly").pack(fill="x")
        ttk.Button(side,text="AI로 미분류 항목 확인",command=self.remote).pack(fill="x",pady=4);ttk.Button(side,text="스캔 페이지 OCR",command=lambda:self.analyze(True)).pack(fill="x")
        ttk.Checkbutton(side,text="이 양식과 입력 위치 기억",variable=self.remember).pack(anchor="w",pady=4)
        self.finish=ttk.Button(side,text="사본 만들고 검토",command=self.generate);self.finish.pack(fill="x",pady=5)
        ttk.Label(side,textvariable=self.status,wraplength=275,foreground="#754d36").pack(anchor="w")
        self.canvas.bind("<Button-1>",self.begin);self.canvas.bind("<ButtonRelease-1>",self.release);self.canvas.bind("<B1-Motion>",self.motion)
        self.canvas.bind("<Configure>",lambda _:self.render());self.canvas.bind("<MouseWheel>",lambda e:self.canvas.yview_scroll(-int(e.delta/120),"units"))
        saved=data["templates"].get(self.digest);legacy=data.get("maps",{}).get(self.digest,[])
        if saved or legacy:
            if saved and saved.get("profile") in data["profiles"]:self.profile.set(saved["profile"])
            self.items=[dict(i,review=i["key"]==SIGN or i.get("review",False)) for i in (saved["maps"] if saved else legacy)]
            self.status.set("이전에 확인한 동일 원본의 매핑을 불러왔어요.");self.refresh()
        else:self.analyze(False)
    def values(self):return self.data["profiles"].get(self.profile.get(),{})
    def available(self):return list(dict.fromkeys([*ALIASES,*self.values()]))
    def close(self):
        if self.busy:return
        self.pool.shutdown(wait=False);self.doc.close();self.root.destroy()
    def job(self,fn,ok):
        if self.busy:return
        self.busy=True;self.finish.state(["disabled"]);f=self.pool.submit(fn)
        def poll():
            if not f.done():self.root.after(65,poll);return
            self.busy=False;self.finish.state(["!disabled"])
            try:ok(f.result())
            except Exception as e:self.status.set("작업을 마치지 못했어요. 수동 작성 가능 · "+str(e)[:180])
        self.root.after(65,poll)
    def analyze(self,scan):
        if self.busy:return
        if scan and self.items and not messagebox.askyesno("다시 분석","현재 편집한 위치를 새 분석 결과로 바꿀까요?"):return
        def task():
            errors = []
            def local_scan(page):
                try:
                    return ocr(page)
                except (OSError, ValueError):
                    # Keep successful pages and digital fields on a partial failure.
                    errors.append(page.number + 1)
                    return []
            with pdf.open(self.src) as doc:
                return candidates(doc, local_scan), errors
        def ready(result):
            rows, errors = result
            self.items=rows
            self.selected=None
            if errors:
                self.status.set(f"{errors[0]}쪽 등 {len(errors)}쪽 인식 실패 · Windows OCR 언어 팩을 확인하거나 칸을 직접 지정하세요.")
            else:
                scanned = sum(row["source"] == "OCR" for row in rows)
                self.status.set(f"작성 후보 {len(rows)}개 · 스캔 {scanned}개. 각 칸을 선택하고 수정 · 확인을 누르세요.")
            self.refresh()
        self.status.set("이 PC에서 문서와 스캔 페이지 분석 중…");self.job(task,ready)
    def remote(self):
        if self.busy:return
        key=self.data.get("apiKey","")
        if not key:messagebox.showinfo("AI 연결","내 정보 → AI 연결에서 API 키를 등록하세요.");return
        payload=remote_payload(self.items);labels=json.loads(payload["messages"][1]["content"])
        if not labels:messagebox.showinfo("AI 분석","외부 분석이 필요한 빈 양식 항목이 없어요.");return
        estimate=len(json.dumps(payload,ensure_ascii=False).encode())+128
        if not messagebox.askyesno("OpenAI에 보낼 내용",f"아래 빈칸 이름과 유형만 보냅니다. 입력 약 {estimate}토큰 이하, 출력 최대 700토큰. 예상 상한 약 ${(estimate*.4+700*1.6)/1e6:.4f}.\n\n"+"\n".join(f"{r['label']} · {r['layout']}" for r in labels)+"\n\n이번 분석을 승인할까요?"):return
        rows=[dict(r) for r in self.items]
        def ready(result):
            updates,usage=result
            for item in updates:
                for orig in self.items:
                    if orig["page"]==item["page"] and orig["rect"]==item["rect"]:orig.update(item);break
            inp=usage.get("prompt_tokens",0);out=usage.get("completion_tokens",0)
            self.status.set(f"AI 제안 {len(updates)}개 · {inp}+{out}토큰 · 약 ${(inp*.4+out*1.6)/1e6:.5f}");self.refresh()
        self.job(lambda:classify(rows,payload,key),ready)
    def change_profile(self,*_):
        for i in self.items:i.pop("value",None)
        self.keys["values"]=self.available();self.refresh()
    def turn(self,n):self.page=max(0,min(self.page+n,len(self.doc)-1));self.render()
    def magnify(self,f):self.zoom=max(.5,min(self.zoom*f,3));self.render()
    def refresh(self):
        self.list.delete(0,"end")
        for i in self.items:
            key=i.get("key")
            value=i.get("value",self.values().get(key,""))
            state="서명 확인 필요" if key==SIGN else "확인 필요" if i.get("review") or not key else "채울 값 준비됨" if value else "프로필 값 없음"
            self.list.insert("end",f"{i['page']+1}쪽 · {key or i.get('label') or '빈칸'} · {state}")
        if self.selected is not None and self.selected<len(self.items):self.list.selection_set(self.selected)
        self.render()
    def choose(self,idx):
        self.selected=idx;item=self.items[idx];self.key.set(item.get("key") or "");self.value.set(item.get("value",self.values().get(self.key.get(),"")));self.size.set(item.get("size",11));self.page=item["page"]
        self.status.set(f"{item.get('label',self.key.get())} → {self.key.get() or '미분류'} · {item.get('source','수동')} · 신뢰도 {item.get('confidence',1):.0%}")
        self.refresh()
    def select_list(self,*_):
        if self.list.curselection():self.choose(self.list.curselection()[0])
    def apply(self):
        if self.selected is None or self.key.get() not in self.available():return
        i=self.items[self.selected];i.update(key=self.key.get(),value=self.value.get(),size=max(6,min(32,self.size.get())),review=self.key.get()==SIGN)
        self.refresh()
    def remove(self):
        if self.selected is not None:self.items.pop(self.selected);self.selected=None;self.refresh()
    def render(self):
        page=self.doc[self.page];self.scale=max(.18,min(max(100,self.canvas.winfo_width()-18)/page.rect.width,max(120,self.canvas.winfo_height()-18)/page.rect.height))*self.zoom
        pix=page.get_pixmap(matrix=pdf.Matrix(self.scale,self.scale),alpha=False,colorspace=pdf.csRGB);self.photo=ImageTk.PhotoImage(Image.frombytes("RGB",(pix.width,pix.height),pix.samples))
        c=self.canvas;c.delete("all");c.create_image(8,8,anchor="nw",image=self.photo);c.configure(scrollregion=(0,0,pix.width+16,pix.height+16));self.position.set(f"{self.page+1} / {len(self.doc)}")
        if self.original.get():return
        for n,i in enumerate(self.items):
            if i["page"]!=self.page:continue
            r=pdf.Rect(i["rect"])*page.rotation_matrix;x,y,x1,y1=[v*self.scale+8 for v in r]
            c.create_rectangle(x,y,x1,y1,outline="#a44926" if n==self.selected else "#e19268",width=2 if n==self.selected else 1)
            if n==self.selected:c.create_rectangle(x1-5,y1-5,x1,y1,fill="#a44926")
            v=i.get("value",self.values().get(i.get("key"),""))
            if v and not i.get("review"):c.create_text(x+2,y+1,text=v,width=max(5,x1-x-4),anchor="nw",fill="#693c29",font=("Malgun Gothic",-max(6,int(i.get("size",11)*self.scale))))
    def point(self,e):
        return pdf.Point((self.canvas.canvasx(e.x)-8)/self.scale,(self.canvas.canvasy(e.y)-8)/self.scale)*self.doc[self.page].derotation_matrix
    def begin(self,e):
        if self.original.get() or self.busy:return
        pt=self.point(e);idx=next((n for n,i in enumerate(self.items) if i["page"]==self.page and pdf.Rect(i["rect"]).contains(pt)),None)
        if idx is not None:self.choose(idx)
        r=pdf.Rect(self.items[idx]["rect"]) if idx is not None else None
        self.drag=(pt,idx,r);self.hint=self.canvas.create_rectangle(e.x,e.y,e.x,e.y,outline="#a44926")
    def geometry(self,end):
        start,idx,r=self.drag
        if r is None:return pdf.Rect(min(start.x,end.x),min(start.y,end.y),max(start.x,end.x),max(start.y,end.y))
        dx=end.x-start.x;dy=end.y-start.y
        if abs(start.x-r.x1)+abs(start.y-r.y1)<16/self.scale:return pdf.Rect(r.x0,r.y0,r.x1+dx,r.y1+dy)
        return r+(dx,dy,dx,dy)
    def motion(self,e):
        if self.drag:
            r=self.geometry(self.point(e))*self.doc[self.page].rotation_matrix;self.canvas.coords(self.hint,*[v*self.scale+8 for v in r])
    def release(self,e):
        if not self.drag:return
        start,idx,old=self.drag;end=self.point(e);r=self.geometry(end);self.drag=None
        if abs(end-start)>3 and r.width>4 and r.height>4 and (self.doc[self.page].rect*self.doc[self.page].derotation_matrix).contains(r):
            if idx is None and self.key.get() in self.available():
                self.items.append(dict(page=self.page,rect=list(r),key=self.key.get(),size=self.size.get(),value=self.value.get() or self.values().get(self.key.get(),""),review=self.key.get()==SIGN));self.selected=len(self.items)-1
            elif idx is not None:self.items[idx]["rect"]=list(r);self.items[idx]["xref"]=None
        self.refresh()
    def generate(self):
        if self.busy:return
        pending = [i for i in self.items if i.get("source") == "OCR" and i.get("review") and i.get("key") != SIGN]
        if pending:
            self.choose(self.items.index(pending[0]))
            if not messagebox.askyesno("스캔 항목 검토",f"확인하지 않은 스캔 항목 {len(pending)}개를 비워 둔 채 사본을 만들까요? ‘아니요’를 누르면 첫 항목으로 이동해요."):
                return
        rows=[dict(i) for i in self.items if i.get("key") and not i.get("review") and i["key"]!=SIGN]
        signs=[i for i in self.items if i.get("key")==SIGN];signature=b""
        if signs:
            if not self.sig.get() in self.data["signatures"]:messagebox.showinfo("내 서명","사용할 서명을 선택하거나 서명 칸을 빼 주세요.");return
            if len(signs)!=1:messagebox.showinfo("내 서명","이 문서의 본인 서명 칸 하나만 남겨 주세요.");return
            item=signs[0];self.choose(self.items.index(item))
            if not messagebox.askyesno("본인 서명 확인",f"{item['page']+1}쪽에서 표시한 본인의 서명란을 확인했나요? ‘{self.sig.get()}’ 자필 이미지를 이 사본에 삽입합니다."):return
            signature=base64.b64decode(self.data["signatures"][self.sig.get()]);rows+=signs
        try:
            self.core.write_copy(self.src,self.output,rows,self.values(),signature,bool(signs))
            preview=tk.Toplevel(self.root);view=self.core.Editor(preview,"view",self.output);preview.grab_set()
            def accept():
                if self.remember.get():
                    safe=[{k:v for k,v in i.items() if k not in ("value",)} for i in self.items if i.get("key")]
                    prev=self.data["templates"].get(self.digest,{})
                    self.data["templates"][self.digest]=dict(name=prev.get("name",Path(self.src).stem),maps=safe,profile=self.profile.get(),last=str(date.today()),star=prev.get("star",False));self.core.save_profile(self.data)
                self.done=True;preview.destroy()
            ttk.Button(preview,text="검토한 사본을 가방에 담기",style="Accent.TButton",command=accept).pack(before=preview.winfo_children()[0],fill="x")
            self.root.wait_window(preview);view.doc.close()
            if self.done:self.close()
            else:Path(self.output).unlink(missing_ok=True)
        except Exception as e:messagebox.showerror("사본 작성",str(e))
