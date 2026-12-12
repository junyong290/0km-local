import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import hashlib
import json
from pathlib import Path
import tkinter as tk
from tkinter import ttk, messagebox, simpledialog, filedialog
import pymupdf as pdf
from PIL import Image, ImageTk
from analysis import candidates, read_scan, ALIASES, SIGN, BLOCK
from vault import migrate, png_data
import trial, io, shutil, proof, typeset, copy
from PIL import ImageDraw

OCR_TOOL=Path(__file__).with_name("MateOcr.exe")

def ocr(page):
    return list(read_scan(page, OCR_TOOL))


from review_tools import ReviewTools
from domestic_forms import DATES, value_for, suggest, filename

class Workbench(ReviewTools):
    def __init__(self,root,mode,src,output,core,data):
        from appearance import apply_theme
        apply_theme(root)
        self.root,self.mode,self.src,self.output,self.core=root,mode,src,output,core
        if mode=="example":
            mark=Image.new("RGBA",(222,50))
            pen=ImageDraw.Draw(mark)
            pen.line([(6,35),(24,6),(37,36),(61,14),(71,32),(113,14),(83,42),(144,25)],width=3,fill="#8b3b23")
            from PIL import ImageFont
            if core.FONT.exists():
                pen.text((156,8),"예제",fill="#8b3b23",font=ImageFont.truetype(str(core.FONT),22))
            else:
                pen.text((151,14),"DEMO",fill="#8b3b23",font=ImageFont.load_default(size=19))
            data=migrate({"active":"예제 · 가상 정보","profiles":{"예제 · 가상 정보":{"이름":"김호두","연락처":"010-0000-0000","학교":"예시대학교"}},"signatures":{"예제용 서명":png_data(mark)}})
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
        self.guides=tk.BooleanVar(value=True)
        self.progress=tk.StringVar()
        self.draft=None
        self.draft_key=None
        self.problem=""
        head=ttk.Frame(paper)
        head.pack(before=wrap,fill="x",pady=(0,4))
        ttk.Label(head,text=Path(src).name[:30],font=("Malgun Gothic",11,"bold")).pack(side="left")
        ttk.Label(head,textvariable=self.progress,foreground="#82452C").pack(side="right")
        nav=ttk.Frame(paper);nav.pack(fill="x")
        def button(p,title,fn):ttk.Button(p,text=title,command=fn).pack(side="left",padx=2)
        button(nav,"◀",lambda:self.turn(-1));ttk.Label(nav,textvariable=self.position).pack(side="left");button(nav,"▶",lambda:self.turn(1));button(nav,"−",lambda:self.magnify(.8));button(nav,"+",lambda:self.magnify(1.25));ttk.Checkbutton(nav,text="원본 비교",variable=self.original,command=self.render).pack(side="left")
        ttk.Checkbutton(nav,text="강조 숨기기",variable=self.guides,onvalue=False,offvalue=True,command=self.render).pack(side="left")
        self.demo = mode=="example"
        self.direct = mode in ("example","direct")
        self.use_sign=tk.BooleanVar()
        self.context=tk.StringVar(value="목록에서 본인의 서명란을 확인하세요.")
        self.filename_mode=tk.StringVar(value="작성완료")
        self.reuse=tk.BooleanVar()
        self.inline_sign=None;self.reuse_ink=tk.BooleanVar()
        self.cached=False
        self.root.geometry(f"{min(1100,root.winfo_screenwidth()-40)}x{min(765,root.winfo_screenheight()-78)}")
        self.root.minsize(740,520)
        side.configure(width=364,padding=10)
        self.finish=ttk.Button(side,text="작성한 PDF 미리보기",style="Accent.TButton",command=self.generate)
        self.finish.pack(side="bottom",fill="x",pady=6)
        ttk.Label(side,textvariable=self.status,foreground="#803D20",wraplength=345).pack(side="bottom",fill="x")
        heading=ttk.Frame(side);heading.pack(fill="x")
        ttk.Label(heading,text="예제 신청서" if self.demo else "서류 작성",font=("Malgun Gothic",16,"bold")).pack(side="left")
        ttk.Button(heading,text="확인할 항목 보기",command=self.check_list).pack(side="right")
        ttk.Label(side,text="가상 정보 · 내 PC에서 처리" if self.demo else "검토할 칸을 선택하고 내용을 입력하세요.").pack(anchor="w",pady=4)
        self.list=tk.Listbox(side,height=3 if root.winfo_screenheight()<820 else 5,exportselection=False,font=("Malgun Gothic",11),relief="flat",highlightthickness=1,highlightbackground="#D9D4CE",selectbackground="#FFDFC9",selectforeground="#232329")
        self.list.pack(fill="x",pady=5);self.list.bind("<<ListboxSelect>>",self.select_list)
        self.tools=ttk.Notebook(side);self.tools.pack(fill="both",expand=True,pady=3)
        def panel(title):
            frame=ttk.Frame(self.tools,padding=(8,5))
            self.tools.add(frame,text=title)
            return frame
        info=panel("내 정보");sign=panel("본인 서명");extra=panel("도구")
        def row(p):
            r=ttk.Frame(p);r.pack(fill="x",pady=3);return r
        bar=row(info)
        ttk.Label(bar,text="프로필   ").pack(side="left")
        profiles=ttk.Combobox(bar,textvariable=self.profile,values=list(data["profiles"]),state="readonly",width=17)
        profiles.pack(side="left",fill="x",expand=True);profiles.bind("<<ComboboxSelected>>",self.change_profile)
        bar=row(info)
        self.keys=ttk.Combobox(bar,textvariable=self.key,values=self.available(),width=13,state="readonly")
        self.keys.pack(side="left",fill="x",expand=True)
        self.keys.bind("<<ComboboxSelected>>",lambda _:self.value.set("" if self.key.get() in DATES else self.values().get(self.key.get(),"")))
        button(bar,"글꼴 · 배치",self.format_panel)
        self.entry=ttk.Entry(info,textvariable=self.value,font=("Malgun Gothic",12))
        self.entry.pack(fill="x",pady=4);self.entry.bind("<Return>",lambda _:self.apply())
        bar=row(info)
        ttk.Button(bar,text="수정 · 확인",command=self.apply,style="Accent.TButton").pack(side="left")
        button(bar,"칸 빼기",self.remove)
        if not self.demo:
            ttk.Checkbutton(info,text="입력한 값을 이 프로필에 저장",variable=self.reuse).pack(anchor="w",pady=2)
        self.summary=tk.StringVar(value="원본 문서와 스타일 맞추기")
        ttk.Label(info,textvariable=self.summary,wraplength=306,foreground="#76442C").pack(anchor="w",pady=4)
        ttk.Label(info,text="빈 곳을 드래그하면 새 칸을 만들어요.").pack(anchor="w",pady=2)
        ttk.Button(info,text="본인 서명 확인  →",command=lambda:self.tools.select(1)).pack(fill="x")
        ttk.Label(sign,textvariable=self.context,foreground="#78401E",wraplength=305).pack(anchor="w")
        self.signbox=ttk.Combobox(sign,textvariable=self.sig,values=list(data["signatures"]),state="readonly")
        self.signbox.pack(fill="x",pady=4);self.signbox.bind("<<ComboboxSelected>>",lambda _:self.show_sign())
        self.signview=tk.Canvas(sign,bg="white",height=67,width=265,highlightthickness=1,highlightbackground="#D9D4CE")
        self.signview.pack(fill="x",pady=2)
        self.show_sign()
        self.signview.bind("<ButtonPress-1>",self.start_ink)
        self.signview.bind("<B1-Motion>",self.draw_ink)
        bar=row(sign);button(bar,"다시 그리기",lambda:(self.sig.set(""),self.clear_ink()));button(bar,"위치 지정",self.locate_sign)
        ttk.Checkbutton(sign,text="선택한 본인 서명란에 적용",variable=self.use_sign,command=self.toggle_signature).pack(anchor="w",pady=4)
        if not self.demo:
            ttk.Checkbutton(sign,text="그린 서명을 내 서명에 추가",variable=self.reuse_ink).pack(anchor="w")
        reset=row(sign);button(reset,"추천 위치 복원",self.restore_sign);button(reset,"서명 제거",self.remove_sign)
        if not self.demo:
            self.ai_button=ttk.Button(extra,text="0km AI로 작성" if self.data.get("trial") else "무료 체험 시작",command=self.remote)
            self.ai_button.pack(fill="x",pady=4)
            ttk.Label(extra,text="초대 코드로 모호한 칸만 Workers AI에 물어봐요. 직접 작성과 저장은 제한 없이 가능해요.",wraplength=288).pack(anchor="w",pady=4)
            ttk.Button(extra,text="체험 연결 해제",command=self.forget).pack(fill="x")
            ttk.Button(extra,text="스캔 페이지 OCR",command=lambda:self.analyze(True)).pack(fill="x",pady=4)
            ttk.Checkbutton(extra,text="이 양식의 칸 위치 기억",variable=self.remember).pack(anchor="w",pady=4)
        else:
            ttk.Label(extra,text="예제 양식은 로컬에서 분석해요.\n체험 횟수를 사용하지 않아요.").pack(anchor="w")
        ttk.Label(extra,text="테두리를 끌어 이동하고 오른쪽 아래 모서리로 크기를 조절하세요.",wraplength=294).pack(anchor="w",pady=5)
        self.canvas.bind("<Button-1>",self.begin);self.canvas.bind("<ButtonRelease-1>",self.release);self.canvas.bind("<B1-Motion>",self.motion)
        self.canvas.bind("<Configure>",lambda _:self.render());self.canvas.bind("<MouseWheel>",lambda e:self.canvas.yview_scroll(-int(e.delta/120),"units"))
        self.signview.bind("<ButtonRelease-1>",lambda _:self.render())
        for direction in ("Up","Down","Left","Right"):self.canvas.bind("<"+direction+">",self.navigate)
        self.analyze(False)
    def values(self):return self.data["profiles"].get(self.profile.get(),{})
    def available(self):return list(dict.fromkeys([*ALIASES,*self.values()]))
    def close(self):
        if self.busy:return
        self.pool.shutdown(wait=False)
        if self.draft:self.draft.close()
        self.doc.close();self.root.destroy()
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
                rows=candidates(doc,local_scan)
                if not scan and not getattr(self,"demo",True) and isinstance(self,Workbench):
                    prior=trial.recall(doc,self.data["templates"].get(self.digest))
                    if prior:
                        # The hash is of the original bytes. Keep newly found native
                        # or scanned slots missed in older, partial caches.
                        used=[(v["page"],pdf.Rect(v.get("original",v["rect"]))) for v in prior]
                        fresh=[v for v in rows if not any(v["page"]==n and rect.intersects(pdf.Rect(v["rect"])) for n,rect in used)]
                        rows=prior+fresh
                        for item in prior:item["cached"]=True
                return rows, errors
        def ready(result):
            rows, errors = result
            self.selected=None
            self.deselect_ink()
            self.items=rows
            for item in rows:
                if item.get("key")==SIGN:item.setdefault("recommended",list(item.get("original",item["rect"])) if item.get('cached') else list(item["rect"]))
            if rows:self.choose(0)
            if errors:
                self.status.set(f"{errors[0]}쪽 등 {len(errors)}쪽 인식 실패 · Windows OCR 언어 팩을 확인하거나 칸을 직접 지정하세요.")
            else:
                scanned = sum(row["source"] == "OCR" for row in rows)
                self.status.set(f"로컬 분석 · 작성 후보 {len(rows)}개 · 스캔 {scanned}개. 각 칸을 선택하고 수정 · 확인을 누르세요.")
            if getattr(self,"demo",False):
                self.status.set("로컬 분석 완료 · 본인 서명 탭에서 예제 서명을 선택할 수 있어요.")
            elif isinstance(self,Workbench) and not errors and any(r.get("cached") for r in rows):
                self.status.set("저장한 양식과 문서 구조를 대조해 일치하는 칸을 재사용했어요.")
            elif isinstance(self,Workbench) and not errors and any(not a.get("key") for a in rows):
                self.tools.select(2);self.status.set("확인이 필요한 칸이 있어요. 직접 선택하거나 체험을 시작하세요.")
            self.refresh()
        self.status.set("이 PC에서 문서와 스캔 페이지 분석 중…");self.job(task,ready)
    def show_sign(self):
        self.clear_ink()
        encoded=self.data["signatures"].get(self.sig.get())
        if encoded:
            im=Image.open(io.BytesIO(base64.b64decode(encoded)))
            im.thumbnail((260,60))
            self.sig_image=ImageTk.PhotoImage(im)
            self.signview.create_image(142,33,image=self.sig_image)

    def clear_ink(self):
        self.signview.delete("all")
        self.inline_sign=None
        self.deselect_ink()
        if hasattr(self,"guides"):self.render()

    def start_ink(self,e):
        if self.inline_sign is None:
            self.clear_ink()
            self.inline_sign=Image.new("RGBA",(self.signview.winfo_width(),self.signview.winfo_height()))
        self.last_point=(e.x,e.y)

    def draw_ink(self,e):
        point=(e.x,e.y)
        if self.inline_sign is None:return
        self.signview.create_line(*self.last_point,*point,width=3,fill="#232329")
        ImageDraw.Draw(self.inline_sign).line([self.last_point,point],width=3,fill="#232329")
        self.last_point=point

    def locate_sign(self):
        self.key.set(SIGN);self.value.set("")
        self.status.set("본인의 서명 위치에 사각형을 그리세요. 필요한 칸만 하나씩 선택하세요.")

    def forget(self):
        self.data.pop("trial",None);self.core.save_profile(self.data)
        self.ai_button.configure(text="무료 체험 시작")
        self.status.set("이 PC의 체험 연결을 해제했어요. 남은 횟수는 유지돼요.")

    def remote(self):
        if self.busy or self.demo:return
        slots=trial.fields(self.doc,self.items)
        if not slots:
            self.status.set("추가로 분석할 빈칸이 없어요. AI 횟수를 쓰지 않았어요.")
            return
        code=self.data.get("trial") or simpledialog.askstring("무료 체험 시작","발표자에게 받은 개인 초대 코드를 붙여 넣으세요.",show="•")
        if not code:return
        try:host,_=trial.unpack(code)
        except ValueError as err:self.status.set(str(err));return
        if not messagebox.askyesno("0km AI로 작성",host+" 서버에서 아래 항목명과 주변 종류만 분류합니다.\n공식 0km는 Cloudflare Workers AI를 사용해요. 서버에는 쪽 수, 파일 크기와 칸 식별자도 전달해요.\n원본, 입력값과 서명은 보내지 않아요. 항목명에 개인정보가 없는지 확인하세요.\n\n"+
          "\n".join(a["label"]+"   "+", ".join(a["near"]) for a in slots)+"\n\n이 작업을 분석할까요?"):return
        pages=len(self.doc);size=Path(self.src).stat().st_size
        def run():
            limits=trial.request(code,"session")
            if pages>limits["pages"] or size>limits["bytes"]: raise ValueError("체험 문서 크기나 쪽 수 한도를 넘었어요.")
            return trial.analyze(code,self.digest,pages,size,slots)
        def ready(reply):
            self.data["trial"]=code;self.core.save_profile(self.data)
            self.ai_button.configure(text="0km AI로 작성")
            if reply["state"]=="running":
                self.status.set("처리 중이에요. 같은 버튼으로 상태를 확인하세요.");return
            if reply["state"]!="done":raise ValueError("결과를 확인할 수 없어요. 중복 요청 없이 직접 작성할 수 있어요.")
            count=trial.apply_result(self.doc,self.items,slots,reply["matches"])
            if count:
                self.tools.select(0)
                self.choose(next(i for i,row in enumerate(self.items) if row.get("source")=="0km AI"))
            self.status.set(f"AI 제안 {count}개 · 남은 체험 {reply['left']}회. 각 칸에서 수정 · 확인을 누르세요.")
            self.refresh()
        self.status.set("0km AI가 항목의 의미를 살펴보고 있어요…");self.job(run,ready)
    def change_profile(self,*_):
        self.selected=None;self.value.set("");self.deselect_ink()
        for i in self.items:i.pop("value",None)
        self.keys["values"]=self.available();self.choose(self.selected) if self.selected is not None else self.refresh()
    def turn(self,n):self.page=max(0,min(self.page+n,len(self.doc)-1));self.render()
    def magnify(self,f):self.zoom=max(.5,min(self.zoom*f,3));self.render()
    def refresh(self):
        self.list.delete(0,"end")
        for i in self.items:
            key=i.get("key")
            value=i.get("value",self.values().get(key,""))
            state=("서명 선택됨" if i.get("chosen") else "서명 확인 필요") if key==SIGN else "확인 필요" if i.get("review") or not key else value if value else "직접 입력"
            name=(i.get("role","본인")+" "+i.get("markText","서명")) if key==SIGN else key or i.get("label") or "빈칸"
            self.list.insert("end",f"{i['page']+1}쪽 · {'* ' if i.get('required') else ''}{name} · {state}")
        if self.selected is not None and self.selected<len(self.items):
            self.list.selection_set(self.selected);self.list.see(self.selected)
        self.signing_panel()
        self.render()
    def choose(self,idx,center=True):
        if self.selected is not None and self.selected!=idx and self.selected<len(self.items):
            old=self.items[self.selected]
            if old.get("key")!=SIGN and self.key.get() in self.available() and self.key.get()!=SIGN and self.value.get().strip() and self.value.get()!=value_for(old,self.values()):
                old.update(key=self.key.get(),value=self.value.get(),review=False)
        self.selected=idx;item=self.items[idx];self.key.set(item.get("key") or "");self.value.set(value_for(item,self.values()));self.size.set(item.get("style",{}).get("size",11));self.page=item["page"]
        self.tools.select(1 if item.get("key")==SIGN else 0)
        self.status.set(f"{item.get('label',self.key.get())} → {self.key.get() or '확인 필요'} · {item.get('source','직접 지정')}")
        if item.get("key") in DATES and item.get("review") and self.value.get():self.status.set("오늘 날짜 제안 · 원본의 연도와 날짜를 확인한 뒤 수정 · 확인을 누르세요.")
        self.refresh()
        if center:self.center_item(idx)
    def select_list(self,*_):
        if self.list.curselection():self.choose(self.list.curselection()[0])
    def apply(self):
        if self.selected is None or self.key.get() not in self.available():return
        i=self.items[self.selected]
        if (i.get("key")==SIGN)!=(self.key.get()==SIGN):
            self.status.set("본인 서명 탭에서 서명 위치를 별도로 지정하세요.");return
        i.update(key=self.key.get(),value=self.value.get(),review=self.key.get()==SIGN)
        self.refresh()
    def remove(self):
        if self.selected is not None:self.items.pop(self.selected);self.selected=None;self.refresh()
    def format_panel(self):
        if self.selected is None:return
        item=self.items[self.selected]
        page=self.doc[item["page"]]
        if "style" not in item:typeset.decorate(page,[item])
        st=item["style"]
        pop=tk.Toplevel(self.root);pop.title("글꼴과 배치");pop.transient(self.root);pop.grab_set()
        frame=ttk.Frame(pop,padding=16);frame.pack()
        ttk.Label(frame,text=(item.get("key") or "입력칸")+"   /   "+item["reason"],font=("Malgun Gothic",11,"bold")).grid(row=0,columnspan=2,pady=6)
        controls={}
        for j,(key,title,opts) in enumerate([("face","글꼴",list(typeset.FACES)),("size","크기 (pt)",None),("bold","굵기",["보통","굵게"]),("color","색상 (#RRGGBB)",None),("align","가로",["왼쪽","가운데","오른쪽"]),("vertical","세로",["위","가운데","아래"]),("wrap","줄바꿈",["허용","한 줄"])],1):
            ttk.Label(frame,text=title).grid(row=j,column=0,sticky="w",pady=3,padx=4)
            v=tk.StringVar(value={"bold":"굵게" if st["bold"] else "보통","wrap":"허용" if st["wrap"] else "한 줄"}.get(key,st[key]))
            controls[key]=v
            field=ttk.Combobox(frame,values=opts,textvariable=v,state="readonly",width=19) if opts else ttk.Entry(frame,textvariable=v,width=22)
            field.grid(row=j,column=1,sticky="ew",pady=3)
        ttk.Label(frame,text="칸 이동과 크기 변경은 문서에서 드래그하세요.").grid(row=8,columnspan=2,pady=8)
        def commit(reset):
            import re
            try:
                values={k:v.get() for k,v in controls.items()}
                values.update(bold=values["bold"]=="굵게",wrap=values["wrap"]=="허용",size=float(values["size"]))
                if not 6<=values["size"]<=40 or not re.fullmatch("#[0-9a-fA-F]{6}",values["color"]):raise ValueError()
            except ValueError:
                if not reset:messagebox.showinfo("입력 확인","6~40pt 크기와 #232329 형식의 색상을 지정하세요.",parent=pop);return
            if reset:
                item.pop("override",None)
                item["style"]=dict(item.get("autoStyle") or st)
            else:
                auto=item.setdefault("autoStyle",dict(st))
                item["override"]={k:v for k,v in values.items() if auto[k]!=v}
                st.update(values)
            pop.destroy();self.refresh()
        ttk.Button(frame,text="원본에 맞추기",command=lambda:commit(True)).grid(row=9,column=0)
        ttk.Button(frame,text="적용",style="Accent.TButton",command=lambda:commit(False)).grid(row=9,column=1,sticky="ew")
    def draft_page(self):
        if self.original.get() or not self.items:return self.doc[self.page]
        rows=[i for i in self.items if i["page"]==self.page and i.get("key") and (i.get("chosen") if i["key"]==SIGN else not i.get("review"))]
        ink=self.ink_bytes() if any(i.get("chosen") for i in rows) else b""
        key=(self.page,repr(rows),repr(self.values()),ink)
        if self.draft_key!=key:
            if self.draft:self.draft.close()
            self.draft=None;self.problem=""
            if not self.busy:
                try:
                    self.draft=pdf.open(self.src)
                    proof.paint(self.draft,copy.deepcopy(rows),self.values(),ink,bool(ink))
                except Exception as err:
                    if self.draft:self.draft.close()
                    self.draft=None;self.problem=str(err)
                    self.status.set(self.problem[:125])
                self.draft_key=key
        return (self.draft or self.doc)[self.page]
    def render(self):
        if not hasattr(self,"guides"):return
        page=self.draft_page()
        done=sum(1 for i in self.items if (i.get("chosen") if i.get("key")==SIGN else not i.get("review") and i.get("value",self.values().get(i.get("key"),""))))
        self.progress.set(f"{self.profile.get()[:12]}   ·   {done}/{len(self.items)}칸   ·   "+("원본" if self.original.get() else "확인 필요" if self.problem else "작성본"))
        if self.selected is not None and self.selected<len(self.items):
            st=self.items[self.selected].get("style",{})
            if st:self.summary.set(("직접 설정" if self.items[self.selected].get("override") else "원본 맞춤")+f"   {st['face']} · {st['size']:g}pt · {st['align']}")
        self.scale=max(.18,min(max(100,self.canvas.winfo_width()-18)/page.rect.width,max(120,self.canvas.winfo_height()-18)/page.rect.height))*self.zoom
        pix=page.get_pixmap(matrix=pdf.Matrix(self.scale,self.scale),alpha=False,colorspace=pdf.csRGB);self.photo=ImageTk.PhotoImage(Image.frombytes("RGB",(pix.width,pix.height),pix.samples))
        c=self.canvas;c.delete("all");c.create_image(8,8,anchor="nw",image=self.photo);c.configure(scrollregion=(0,0,pix.width+16,pix.height+16));self.position.set(f"{self.page+1} / {len(self.doc)}")
        if self.original.get() or not self.guides.get():return
        for n,i in enumerate(self.items):
            if i["page"]!=self.page:continue
            r=pdf.Rect(i["rect"])*page.rotation_matrix;x,y,x1,y1=[v*self.scale+8 for v in r]
            c.create_rectangle(x,y,x1,y1,outline="#F18F60" if n==self.selected else "#FFB08A",width=2 if n==self.selected else 1)
            if n==self.selected:c.create_rectangle(x1-5,y1-5,x1,y1,fill="#a44926")
    def point(self,e):
        return pdf.Point((self.canvas.canvasx(e.x)-8)/self.scale,(self.canvas.canvasy(e.y)-8)/self.scale)*self.doc[self.page].derotation_matrix
    def begin(self,e):
        if self.original.get() or self.busy:return
        self.canvas.focus_set()
        pt=self.point(e);idx=next((n for n,i in enumerate(self.items) if i["page"]==self.page and pdf.Rect(i["rect"]).contains(pt)),None)
        if idx is not None:self.choose(idx,False)
        r=pdf.Rect(self.items[idx]["rect"]) if idx is not None else None
        self.drag=(pt,idx,r);self.hint=self.canvas.create_rectangle(e.x,e.y,e.x,e.y,outline="#a44926")
    def geometry(self,end):
        start,idx,r=self.drag
        if r is None:return pdf.Rect(min(start.x,end.x),min(start.y,end.y),max(start.x,end.x),max(start.y,end.y))
        dx=end.x-start.x;dy=end.y-start.y
        rotation=self.doc[self.page].rotation_matrix
        screen=r*rotation
        cursor=start*rotation
        if abs(cursor-screen.br)<16/self.scale:
            new=screen.br+((end*rotation)-cursor)
            box=self.resize_sign(self.items[idx],screen,new) if self.items[idx].get("key")==SIGN else pdf.Rect(screen.tl,new)
            return box*self.doc[self.page].derotation_matrix
        return r+(dx,dy,dx,dy)
    def motion(self,e):
        if self.drag:
            r=self.geometry(self.point(e))*self.doc[self.page].rotation_matrix;self.canvas.coords(self.hint,*[v*self.scale+8 for v in r])
    def release(self,e):
        if not self.drag:return
        start,idx,old=self.drag;end=self.point(e);r=self.geometry(end);self.drag=None
        if abs(end-start)>3 and r.width>4 and r.height>4 and (self.doc[self.page].rect*self.doc[self.page].derotation_matrix).contains(r):
            if idx is None and self.key.get() in self.available():
                self.items.append(dict(page=self.page,rect=list(r),key=self.key.get(),source="직접 지정",confidence=1,value=self.value.get() or self.values().get(self.key.get(),""),review=self.key.get()==SIGN));self.selected=len(self.items)-1
                typeset.decorate(self.doc[self.page],[self.items[-1]])
                self.items[-1]["recommended"]=list(r)
                if self.key.get()==SIGN:self.tools.select(1)
            elif idx is not None:
                if self.items[idx].get("parts") or self.items[idx].get("xref"):
                    self.status.set("분할 칸과 원래 입력 필드는 위치가 고정돼요.")
                else:
                    item=self.items[idx]
                    if item.get("key")==SIGN and abs(old.width-r.width)>.01:item["resized"]=True
                    item["rect"]=list(r)
        self.refresh()
    def generate(self):
        if self.busy:return
        if self.selected is not None and self.key.get()!=SIGN and self.value.get().strip():
            active=self.items[self.selected]
            if active.get("key")!=SIGN and (self.key.get()!=active.get("key") or self.value.get()!=value_for(active,self.values())):
                self.apply()
        pending=[i for i in self.items if i.get("review") and i.get("key")!=SIGN]
        if pending:
            self.choose(self.items.index(pending[0]))
            if not messagebox.askyesno("스캔 항목 검토" if pending[0].get("source")=="OCR" else "확인 필요",
                f"아직 확인하지 않은 항목 {len(pending)}개를 비워 둘까요? ‘아니요’를 누르면 첫 항목으로 이동해요."):return
        missing=[i for i in self.items if i.get("required") and not (i.get("chosen") if i.get("key")==SIGN else not i.get("review") and value_for(i,self.values()))]
        if missing and not messagebox.askyesno("필수 표시 확인",f"필수 표시 {len(missing)}칸이 비어 있어요. 빈칸으로 남겨 미리 볼까요?",default="no"):
            self.choose(self.items.index(missing[0]));return
        rows=[dict(i) for i in self.items if i.get("key") and not i.get("review") and i["key"]!=SIGN]
        signs=[i for i in self.items if i.get("key")==SIGN]
        signature=b""
        chosen=[i for i in signs if i.get("chosen")]
        if len(signs)==1 and self.use_sign.get():chosen=signs
        if chosen:
            if self.inline_sign is not None and self.inline_sign.getbbox():
                signature=base64.b64decode(png_data(self.inline_sign))
            elif self.inline_sign is None and self.sig.get() in self.data["signatures"]:
                signature=base64.b64decode(self.data["signatures"][self.sig.get()])
            else:
                messagebox.showinfo("내 서명","서명을 선택하거나 그려 주세요.");return
            self.original.set(False)
            for n,item in enumerate(chosen):
                self.choose(self.items.index(item));self.root.update_idletasks()
                context=item.get("markText") or item.get("role") or "본인 서명"
                if not messagebox.askyesno("본인 서명 확인",f"{n+1}/{len(chosen)}  ·  {self.page+1}쪽 {context}\n지금 보이는 위치가 본인의 서명란인가요? 이번 사본에만 넣어요.",default="no",parent=self.root):return
            rows+=chosen
        try:
            with open(self.src,"rb") as f:
                if hashlib.file_digest(f,"sha256").hexdigest()!=self.digest: raise ValueError("원본이 변경됐어요. 다시 열어 주세요.")
            self.core.write_copy(self.src,self.output,rows,self.values(),signature,bool(signature))
            preview=tk.Toplevel(self.root)
            view=self.core.Editor(preview,"view",self.output)
            preview.title("0km MATE · 작성한 PDF 미리보기")
            preview.geometry(f"{min(886,self.root.winfo_screenwidth()-40)}x{min(776,self.root.winfo_screenheight()-78)}")
            preview.grab_set()
            def accept():
                if self.direct:
                    chosen=filedialog.asksaveasfilename(parent=preview,title="PC에 사본 저장",defaultextension=".pdf",filetypes=[("PDF","*.pdf")],
                            initialfile="호두_예제_작성본.pdf" if self.demo else filename(self.src,self.filename_mode.get(),next((i.get("value",self.values().get("이름","")) for i in rows if i.get("key")=="이름"),"")))
                    if not chosen:return
                    dest=Path(chosen)
                    if dest.suffix.lower()!=".pdf" or dest.exists():
                        messagebox.showinfo("새 사본","기존 파일을 덮어쓰지 않도록 새 PDF 이름을 지정하세요.",parent=preview);return
                    try:
                        with dest.open("xb") as out, open(self.output,"rb") as inp:
                            shutil.copyfileobj(inp,out)
                        with dest.open("rb") as stored, open(self.output,"rb") as inp:
                            if hashlib.file_digest(stored,"sha256").digest()!=hashlib.file_digest(inp,"sha256").digest():raise OSError()
                        Path(str(self.output)+".saved").write_text(str(dest),encoding="utf-8")
                    except OSError:
                        messagebox.showerror("저장 실패","저장 위치와 권한을 확인한 뒤 다른 이름으로 다시 시도해 주세요.",parent=preview);return
                if not self.demo:
                    if self.reuse.get():
                        self.values().update({i["key"]:i["value"] for i in rows if i.get("value") and i["key"] not in (SIGN,*DATES,"날짜 확인")})
                    if self.reuse_ink.get() and signature and self.inline_sign is not None:
                        name="내 서명 "+str(len(self.data["signatures"])+1)
                        while name in self.data["signatures"]:name+="+"
                        self.data["signatures"][name]=base64.b64encode(signature).decode()
                        self.data["activeSign"]=name
                    if self.remember.get():
                        maps=self.data["templates"]
                        maps[self.digest]=dict(name="양식 "+self.digest[:8],**trial.structure(self.doc,self.items),last=str(date.today()),star=maps.get(self.digest,{}).get("star",False))
                    if self.reuse.get() or self.reuse_ink.get() or self.remember.get():
                        try:self.core.save_profile(self.data)
                        except OSError:messagebox.showwarning("내 정보","사본은 만들었지만 설정은 저장하지 못했어요.",parent=preview)
                self.done=True
                if self.direct:
                    primary.configure(text="완료",command=preview.destroy)
                    revise.configure(text="메일 · Drive로 보내기",command=lambda:(Path(str(self.output)+".bag").touch(),preview.destroy()))
                    msg.configure(text="저장 완료   ·   "+dest.name)
                else:preview.destroy()
            bar=ttk.Frame(preview,padding=8)
            bar.pack(before=preview.winfo_children()[0],fill="x")
            primary=ttk.Button(bar,text="PC에 저장" if self.direct else "검토한 사본을 가방에 담기",style="Accent.TButton",command=accept)
            primary.pack(side="right")
            revise=ttk.Button(bar,text="수정하기",command=preview.destroy);revise.pack(side="right",padx=6)
            msg=ttk.Label(bar,text="저장할 사본   /   "+("서명 포함" if signature else "서명 없음"),wraplength=350);msg.pack(side="left")
            if self.direct and not self.demo:
                ttk.Label(bar,text="파일명").pack(side="left",padx=(16,4))
                ttk.Combobox(bar,values=("작성완료","날짜","이름"),textvariable=self.filename_mode,width=9,state="readonly").pack(side="left")
            self.root.wait_window(preview);view.doc.close()
            if self.done:self.close()
            else:Path(self.output).unlink(missing_ok=True)
        except typeset.Review as err:
            target=next((i for i,v in enumerate(self.items) if v["rect"]==err.row["rect"] and v["page"]==err.row["page"]),None)
            if target is not None:self.choose(target)
            self.status.set(str(err));messagebox.showinfo("확인 필요",str(err),parent=self.root)
        except Exception as e:messagebox.showerror("사본 작성",str(e))
