"""Selection, review and signing controls shared by local and online proposals."""
import base64,io
import tkinter as tk
from tkinter import messagebox,ttk
from PIL import Image
import pymupdf as pdf
from typeset import SIGN,ink_png
from vault import png_data
from domestic_forms import review_lines,value_for,DATES,limited

class ReviewTools:
    def signature_index(self):
        choices=[i for i,r in enumerate(self.items) if r.get('key')==SIGN]
        if self.selected in choices:return self.selected
        return choices[0] if len(choices)==1 else None

    def signing_panel(self):
        idx=self.signature_index()
        self.use_sign.set(bool(idx is not None and self.items[idx].get("chosen")))
        if idx is None:
            self.context.set("목록에서 본인 서명란을 선택하세요." if any(r.get("key")==SIGN for r in self.items) else "위치 지정 후 본인 서명란을 그리세요.")
        else:
            r=self.items[idx]
            where=r.get("markText") or r.get("source","")
            self.context.set(f"{r['page']+1}쪽 · {r.get('role','본인 확인')} · {where}  /  방향키로 이동")

    def ink_bytes(self):
        if self.inline_sign is not None:
            if not self.inline_sign.getbbox():return b""
            return base64.b64decode(png_data(self.inline_sign))
        return base64.b64decode(self.data["signatures"].get(self.sig.get(),""))

    def deselect_ink(self):
        self.use_sign.set(False)
        for r in self.items:
            for k in ("chosen","sealAllowed","approvedMarker"):r.pop(k,None)

    def toggle_signature(self):
        idx=self.signature_index()
        use=self.use_sign.get()
        self.use_sign.set(False)
        if idx is None:
            self.status.set("상단 목록에서 본인의 서명란을 하나씩 선택하세요.")
            return
        r=self.items[idx]
        if use:
            if limited(self.doc[r['page']]):
                messagebox.showinfo("서명 방식 확인","지정된 직인이나 인증서가 필요한 문서예요.",parent=self.root)
                return
            if not self.ink_bytes():
                self.status.set("등록한 서명을 고르거나 흰 칸에 먼저 그리세요.")
                return
            if r.get("seal"):
                if not messagebox.askyesno("날인 방식 확인",f"{r['page']+1}쪽은 (인) 또는 (날인) 표시가 있어요. 도장 대신 자필 서명을 허용하는 문서인지 확인하셨나요?",default="no",parent=self.root):return
                r["sealAllowed"]=True
            if r.get('marker'):
                if not messagebox.askyesno("표식 위에 미리보기",f"{r['page']+1}쪽 {r['markText']}이 본인 서명 위치인가요? 인쇄 표식을 지우지 않고 그 위에 겹쳐 보여 드려요.",default="no",parent=self.root):return
                r["approvedMarker"]=True
            if r.get('role')=="작성자" and not messagebox.askyesno("작성자 역할 확인","본인이 해당 문서의 작성자이며 이 칸에 서명할 사람인가요?",default="no",parent=self.root):return
            r["chosen"]=True
            self.original.set(False)
        else:
            for k in ("chosen","approvedMarker","sealAllowed"):r.pop(k,None)
        self.choose(idx)
        self.canvas.focus_set()

    def restore_sign(self):
        idx=self.signature_index()
        if idx is None:return
        row=self.items[idx]
        row["rect"]=list(row.get("recommended",row["rect"]))
        row.pop("resized",None)
        self.choose(idx)
        self.canvas.focus_set()

    def remove_sign(self):
        idx=self.signature_index()
        if idx is None:return
        row=self.items[idx]
        for k in ("chosen","approvedMarker","sealAllowed"):row.pop(k,None)
        self.choose(idx)

    def navigate(self,event):
        if self.busy or self.selected is None or self.original.get():return
        r=self.items[self.selected]
        if r.get('key')!=SIGN or r.get("xref"):return
        dx,dy={"Up":(0,-1),"Down":(0,1),"Left":(-1,0),"Right":(1,0)}[event.keysym]
        page=self.doc[self.page]
        shifted=pdf.Rect(r["rect"])*page.rotation_matrix+(dx,dy,dx,dy)
        if page.rect.contains(shifted):
            r["rect"]=list(shifted*page.derotation_matrix)
            self.refresh()
        return "break"

    def resize_sign(self,row,screen,new):
        ratio=screen.width/screen.height
        ink=self.ink_bytes()
        if ink:
            _,ratio=ink_png(ink)
            if (self.doc[row["page"]].rotation-row["style"].get("direction",0))%180:ratio=1/ratio
        dx,dy=new-screen.tl
        # Nearest corner on the ray preserving the cropped pen strokes.
        height=max(5,(dx*ratio+dy)/(ratio**2+1))
        return pdf.Rect(screen.x0,screen.y0,screen.x0+height*ratio,screen.y0+height)

    def center_item(self,i):
        page=self.doc[self.page]
        c=self.canvas
        shown=pdf.Rect(self.items[i]['rect'])*page.rotation_matrix
        for axis,length,viewport,midpoint in (("x",page.rect.width,c.winfo_width(),(shown.x0+shown.x1)/2),
                                               ("y",page.rect.height,c.winfo_height(),(shown.y0+shown.y1)/2)):
            if length*self.scale+16>viewport:
                getattr(c,axis+"view_moveto")(max(0,(midpoint*self.scale+8-viewport/2)/(length*self.scale+16)))

    def check_list(self):
        top=tk.Toplevel(self.root)
        top.title("호두가 서류를 확인했어요")
        top.geometry("620x460")
        top.transient(self.root)
        panel=ttk.Frame(top,padding=16);panel.pack(fill="both",expand=True)
        ttk.Label(panel,text="제출 전 확인",font=("Malgun Gothic",16,"bold")).pack(anchor="w")
        ttk.Label(panel,text="필수 표기가 있는 칸만 필수로 보여요. 항목을 누르면 해당 위치로 이동해요.").pack(anchor="w",pady=6)
        fields=("쪽","구분","항목","상태")
        table=ttk.Treeview(panel,columns=fields,show="headings",selectmode="browse")
        for k,width in zip(fields,(55,75,210,197)):
            table.heading(k,text=k);table.column(k,width=width,minwidth=40,anchor="w")
        scroll=ttk.Scrollbar(panel,orient="vertical",command=table.yview)
        table.configure(yscrollcommand=scroll.set)
        bar=ttk.Frame(panel);bar.pack(side="bottom",fill="x",pady=(10,0))
        ttk.Label(bar,text="확인된 작성 칸 기준이며 접수를 보장하지 않아요.").pack(side="left")
        ttk.Button(bar,text="작성본 미리보기",command=lambda:(top.destroy(),self.generate()),style="Accent.TButton").pack(side="right")
        table.pack(side="left",fill="both",expand=True);scroll.pack(side="right",fill="y")
        table.tag_configure("필수",background="#FFDFC9")
        table.tag_configure("확인",background="#F3F0EA")
        rows=list(review_lines(self.items,self.values()))
        for i,level,key,state in sorted(rows,key=lambda v:(v[3] in ("작성 완료","서명 선택됨"),v[1]!="필수")):
            row=self.items[i]
            if key==SIGN:key=row.get("role","본인")+" "+row.get("markText","서명")
            table.insert("","end",iid=str(i),values=(row["page"]+1,level,key,state),tags=(level,))
        def jump(event):
            item=table.identify_row(event.y) if event.keysym!="Return" else table.focus()
            if not item:return
            top.destroy();self.original.set(False);self.choose(int(item))
            if self.items[int(item)].get('key')!=SIGN:self.entry.focus_set()
        table.bind("<ButtonRelease-1>",jump)
        table.bind("<Return>",jump)
        top.grab_set()
