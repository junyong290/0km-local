"""Local profile and handwritten signature manager. The caller owns DPAPI persistence."""
import base64
import io
import tkinter as tk
from tkinter import ttk, messagebox, simpledialog, filedialog, colorchooser
from PIL import Image, ImageTk, ImageDraw, ImageChops
from analysis import ALIASES,SIGN

def migrate(data):
    if "profiles" not in data:data["profiles"]={"개인":dict(data.get("values",{}))}
    data.setdefault("active",next(iter(data["profiles"]),"개인"))
    if "signatures" not in data:data["signatures"]={"기본":data["signature"]} if data.get("signature") else {}
    data.setdefault("activeSign",next(iter(data["signatures"]),""))
    data.setdefault("templates",{})
    data.pop("signature",None);data.pop("values",None)
    return data

def png_data(im):
    buf=io.BytesIO();im.save(buf,"PNG");return base64.b64encode(buf.getvalue()).decode()

class Vault:
    def __init__(self,root,mode,data,save):
        from appearance import apply_theme
        apply_theme(root)
        self.root,self.data,self.save=root,data,save
        root.title("0km MATE · 내 보관함");root.geometry("670x605")
        self.tabs=ttk.Notebook(root);self.tabs.pack(fill="both",expand=True,padx=16,pady=16)
        for title,builder in [("내 정보",self.profiles),("내 서명",self.signatures),("AI 연결",self.api),("저장 양식",self.templates)]:
            frame=ttk.Frame(self.tabs,padding=12);self.tabs.add(frame,text=title);builder(frame)
        self.tabs.select({"profiles":0,"signatures":1,"api":2,"templates":3}.get(mode,0))
    def profiles(self,p):
        d=self.data;profiles=d["profiles"];top=ttk.Frame(p);top.pack(fill="x")
        name=tk.StringVar(value=d["active"]);combo=ttk.Combobox(top,textvariable=name,values=list(profiles),state="readonly",width=16);combo.pack(side="left")
        tree=ttk.Treeview(p,columns=("value",),height=8);tree.heading("#0",text="항목");tree.heading("value",text="저장한 값");tree.column("#0",width=130);tree.pack(fill="both",expand=True,pady=10)
        reveal=tk.BooleanVar()
        def refresh(*_):
            tree.delete(*tree.get_children());combo["values"]=list(profiles)
            for k,v in profiles.get(name.get(),{}).items():tree.insert("","end",iid=k,text=k,values=(v if reveal.get() else "••••••",))
        def select(*_):d["active"]=name.get();self.save(d);reveal.set(False);val.configure(show="•");val.delete(0,"end");refresh()
        combo.bind("<<ComboboxSelected>>",select)
        def new(duplicate=False):
            n=simpledialog.askstring("새 프로필","프로필 이름 (예: 학교 · SSAFY, 취업, 회사)")
            if n and n.strip() and n.strip() not in profiles:profiles[n.strip()]=dict(profiles[name.get()]) if duplicate else {};name.set(n.strip());select()
        def delete():
            if name.get() in profiles and messagebox.askyesno("삭제",name.get()+" 프로필을 삭제할까요?"):
                del profiles[name.get()]
                if not profiles:profiles["개인"]={}
                name.set(next(iter(profiles)));select()
        for title,fn in [("새 프로필",new),("복제",lambda:new(True)),("프로필 삭제",delete)]:ttk.Button(top,text=title,command=fn).pack(side="left",padx=3)
        key=ttk.Combobox(p,values=[k for k in ALIASES if k!=SIGN]);key.set("이름");key.pack(fill="x")
        val=ttk.Entry(p,show="•");val.pack(fill="x",pady=4)
        def picked(*_):
            if tree.selection():
                k=tree.selection()[0];key.set(k);val.delete(0,"end");val.insert(0,profiles[name.get()][k])
        tree.bind("<<TreeviewSelect>>",picked)
        def commit(remove=False):
            k=key.get().strip();v=val.get().strip()
            if not k or k==SIGN:return
            if remove:profiles[name.get()].pop(k,None)
            elif v:profiles[name.get()][k]=v
            self.save(d);refresh();val.delete(0,"end")
        row=ttk.Frame(p);row.pack(fill="x");ttk.Button(row,text="항목 저장",command=commit).pack(side="left");ttk.Button(row,text="항목 삭제",command=lambda:commit(True)).pack(side="left")
        def toggle():val.configure(show="" if reveal.get() else "•");refresh()
        ttk.Checkbutton(row,text="값 보기",variable=reveal,command=toggle).pack(side="right");refresh()
    def signatures(self,p):
        d=self.data;signs=d["signatures"];name=tk.StringVar(value=d["activeSign"] or "내 서명")
        combo=ttk.Combobox(p,textvariable=name,values=list(signs));combo.pack(fill="x")
        ttk.Label(p,text="이름을 입력하고 아래에 마우스 또는 펜으로 서명하세요.").pack(anchor="w",pady=8)
        canvas=tk.Canvas(p,width=520,height=170,bg="white",highlightthickness=1,highlightbackground="#D9D4CA");canvas.pack(anchor="w")
        state={"im":Image.new("RGBA",(520,170)),"undo":[],"color":"#232329","last":None}
        width=tk.IntVar(value=4);margin=tk.IntVar(value=6)
        def draw():
            bg=Image.new("RGBA",(520,170),"white");bg.alpha_composite(state["im"]);self.photo=ImageTk.PhotoImage(bg);canvas.delete("all");canvas.create_image(0,0,anchor="nw",image=self.photo)
        def checkpoint():state["undo"]=(state["undo"]+[state["im"].copy()])[-16:]
        def begin(e):checkpoint();state["last"]=(e.x,e.y)
        def line(e):
            old=state["last"]
            if old:ImageDraw.Draw(state["im"]).line([old,(e.x,e.y)],fill=state["color"],width=max(1,width.get()))
            state["last"]=(e.x,e.y);draw()
        canvas.bind("<Button-1>",begin);canvas.bind("<B1-Motion>",line);canvas.bind("<ButtonRelease-1>",lambda e:state.update(last=None))
        def fit(im):
            im=im.convert("RGBA");im.thumbnail((510,160));state["im"]=Image.new("RGBA",(520,170));state["im"].alpha_composite(im,((520-im.width)//2,(170-im.height)//2));draw()
        def load(*_):
            if name.get() in signs:fit(Image.open(io.BytesIO(base64.b64decode(signs[name.get()]))));state["undo"]=[]
        combo.bind("<<ComboboxSelected>>",load)
        def import_png():
            f=filedialog.askopenfilename(filetypes=[("서명 PNG","*.png")])
            if not f:return
            try:
                with Image.open(f) as src:
                    if src.format!="PNG" or max(src.size)>6000:raise ValueError("6000픽셀 이하 PNG를 선택하세요.")
                    im=src.convert("RGBA");rgb=im.convert("RGB");mask=ImageChops.difference(rgb,Image.new("RGB",im.size,"white")).convert("L").point(lambda x:0 if x<12 else 255);im.putalpha(ImageChops.multiply(im.getchannel("A"),mask));checkpoint();fit(im)
            except Exception as e:messagebox.showerror("서명",str(e))
        def color():
            c=colorchooser.askcolor(state["color"])[1]
            if c:state["color"]=c
        def undo():
            if state["undo"]:state["im"]=state["undo"].pop();draw()
        def clear():checkpoint();state["im"]=Image.new("RGBA",(520,170));draw()
        def save():
            box=state["im"].getbbox();n=name.get().strip()
            if not n or not box:return
            im=state["im"].crop(box);m=max(0,min(40,margin.get()));out=Image.new("RGBA",(im.width+2*m,im.height+2*m));out.alpha_composite(im,(m,m))
            signs[n]=png_data(out);d["activeSign"]=n;self.save(d);combo["values"]=list(signs);messagebox.showinfo("내 서명","이 PC에 저장했어요.")
        def delete():
            if name.get() in signs and messagebox.askyesno("내 서명","선택한 서명을 삭제할까요?"):
                del signs[name.get()];d["activeSign"]=next(iter(signs),"");name.set(d["activeSign"]);combo["values"]=list(signs);self.save(d);clear();load()
        row=ttk.Frame(p);row.pack(fill="x",pady=8)
        for t,fn in [("PNG 불러오기",import_png),("펜 색",color),("실행 취소",undo),("다시 그리기",clear)]:ttk.Button(row,text=t,command=fn).pack(side="left")
        for title,var,lo,hi in [("펜 두께",width,1,20),("여백",margin,0,40)]:
            row=ttk.Frame(p);row.pack(anchor="w");ttk.Label(row,text=title).pack(side="left");ttk.Spinbox(row,from_=lo,to=hi,textvariable=var,width=5).pack(side="left")
        ttk.Button(p,text="이 이름으로 저장",command=save).pack(anchor="w",pady=8);ttk.Button(p,text="선택한 서명 삭제",command=delete).pack(anchor="w");draw();load()
    def api(self,p):
        ttk.Label(p,text="OpenAI · GPT-4.1 mini",font=("Malgun Gothic",16)).pack(anchor="w")
        ttk.Label(p,text="로컬 분석은 무료예요. 외부 분석은 빈칸 이름을 확인하고 승인할 때만 실행돼요.\n100만 토큰 기준 입력 $0.40, 출력 $1.60 (USD).").pack(anchor="w",pady=12)
        entry=ttk.Entry(p,show="•");entry.pack(fill="x")
        state=ttk.Label(p);state.pack(anchor="w")
        def refresh():state.configure(text="API 키 등록됨" if self.data.get("apiKey") else "API 키 없음")
        def commit(value):self.data["apiKey"]=value;self.save(self.data);entry.delete(0,"end");refresh()
        ttk.Button(p,text="키 저장",command=lambda:commit(entry.get().strip()) if entry.get().strip() else None).pack(anchor="w");ttk.Button(p,text="키 삭제",command=lambda:commit("")).pack(anchor="w");refresh()
    def templates(self,p):
        maps=self.data["templates"];box=tk.Listbox(p);box.pack(fill="both",expand=True);ids=[]
        def refresh():
            ids[:]=sorted(maps,key=lambda k:(maps[k].get("star",False),maps[k].get("last","")),reverse=True);box.delete(0,"end")
            for k in ids:box.insert("end",("★ " if maps[k].get("star") else "")+maps[k]["name"]+"  ·  "+maps[k].get("last","")+"  ·  "+maps[k].get("profile",""))
        def act(kind):
            if not box.curselection():return
            k=ids[box.curselection()[0]]
            if kind=="delete":
                if not messagebox.askyesno("저장 양식","이 매핑을 삭제할까요?"):return
                del maps[k]
            elif kind=="star":maps[k]["star"]=not maps[k].get("star",False)
            else:
                n=simpledialog.askstring("양식","양식 이름",initialvalue=maps[k]["name"])
                if n:maps[k]["name"]=n
            self.save(self.data);refresh()
        for t,k in [("즐겨찾기","star"),("이름 수정","rename"),("삭제","delete")]:ttk.Button(p,text=t,command=lambda k=k:act(k)).pack(side="left")
        refresh()
