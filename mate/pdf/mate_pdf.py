"""Local PDF preparation for 0km MATE. Coordinates are unrotated PDF points."""
import base64
import ctypes
from ctypes import wintypes
import hashlib
import io
import json
import os
from pathlib import Path
import sys
from analysis import BLOCK
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import pymupdf as pdf
from PIL import Image, ImageTk

FIELDS = ("이름", "연락처", "이메일", "주소", "학교/회사", "학과/부서")
SIGN = "본인 서명"
ROOT = Path(os.environ["LOCALAPPDATA"]) / "0kmMate"
PROFILE = ROOT / "document-profile.bin"
FONT = Path(os.environ["WINDIR"]) / "Fonts" / "malgun.ttf"


class Blob(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]


def protect(data, decrypt=False):
    buf = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)))
    out = Blob()
    api = ctypes.windll.crypt32
    fn = api.CryptUnprotectData if decrypt else api.CryptProtectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(out)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out.data, out.size)
    finally:
        ctypes.windll.kernel32.LocalFree(out.data)


def save_profile(data):
    ROOT.mkdir(parents=True, exist_ok=True)
    tmp = PROFILE.with_suffix(".new")
    tmp.write_bytes(protect(json.dumps(data, ensure_ascii=False).encode()))
    os.replace(tmp, PROFILE)


def validate(doc):
    encrypted = doc.xref_get_key(-1, "Encrypt")[0] != "null"
    if encrypted or doc.needs_pass or doc.is_repaired or not doc.is_pdf or not doc.page_count:
        raise ValueError("암호화·보호·복구된 PDF는 원본으로만 보낼 수 있어요.")
    if doc.get_sigflags() > 0:
        raise ValueError("전자서명 정보가 있어 편집을 중단했어요.")
    for x in range(1, doc.xref_length()):
        if (doc.xref_get_key(x, "ByteRange")[0] != "null" or
                doc.xref_get_key(x, "Type")[1] in ("/Sig", "/DocTimeStamp") or
                doc.xref_get_key(x, "DocMDP")[0] != "null"):
            raise ValueError("전자서명된 PDF는 원본으로 보내 주세요.")


def write_copy(src, dest, mappings, values, signature, signed):
    if Path(dest).exists() or Path(src).resolve() == Path(dest).resolve():
        raise ValueError("사본에 사용할 새 경로가 필요해요.")
    with pdf.open(src) as doc:
        validate(doc)
        count = 0
        for item in mappings:
            key = item["key"]
            if key == SIGN and not signed:
                continue
            value = item.get("value", values.get(key, "")).strip()
            if key != SIGN and not value:
                continue
            page = doc[item["page"]]
            rect = pdf.Rect(item["rect"])
            if rect.is_empty or not (page.rect * page.derotation_matrix).contains(rect):
                raise ValueError("선택한 칸이 종이 범위를 벗어났어요.")
            if item.get("xref"):
                widget = next((w for w in page.widgets() if w.xref == item["xref"]), None)
                if not widget or widget.field_type != pdf.PDF_WIDGET_TYPE_TEXT or widget.field_flags & 1:
                    raise ValueError("양식의 칸이 변경되었어요. 다시 지정하세요.")
                # Flatten only the explicitly mapped field. Embed Malgun Gothic for Korean.
                page.delete_widget(widget)
            if key == SIGN:
                nearby=page.get_textbox(pdf.Rect(max(0,rect.x0-110),max(0,rect.y0-5),rect.x1,rect.y1+3))
                if BLOCK.search(nearby):raise ValueError("담당자·기관 서명란에는 삽입할 수 없어요.")
                page.insert_image(rect, stream=signature, keep_proportion=True, rotate=page.rotation)
            else:
                for size in range(int(max(6,min(32,item.get("size",11)))),5,-1):
                    if page.insert_textbox(rect, value, fontname="MateKorean", fontfile=str(FONT),
                                           fontsize=size, rotate=page.rotation, lineheight=1.08) >= 0:
                        break
                else:
                    raise ValueError(key + " 값이 칸보다 길어요. 칸을 넓혀 주세요.")
            count += 1
        if not count:
            raise ValueError("값을 입력하고 문서에 넣을 칸을 지정하세요.")
        doc.subset_fonts()
        doc.save(dest, garbage=3, deflate=True)


class Editor:
    def __init__(self, root, mode, src, output=None):
        self.root, self.mode, self.src, self.output = root, mode, src, output
        self.doc = pdf.open(src)
        self.page = 0
        self.drag = None
        self.mappings = []
        self.done = False
        self.widgets = []
        self.rect_id = None
        self.editing = mode != "view"
        root.title("호두의 항공 우편 · " + ("PDF 사본 작성" if self.editing else "보낼 PDF 미리보기"))
        root.configure(bg="#f3f0ea")
        root.geometry("950x730")
        root.minsize(670, 460)
        pan = ttk.Panedwindow(root, orient="horizontal")
        pan.pack(fill="both", expand=True)
        left = ttk.Frame(pan, padding=8)
        pan.add(left, weight=3)
        self.canvas = tk.Canvas(left, bg="#dedad2", highlightthickness=0)
        self.canvas.pack(fill="both", expand=True)
        nav = ttk.Frame(left)
        nav.pack(fill="x")
        ttk.Button(nav, text="◀ 이전", command=lambda: self.turn(-1)).pack(side="left")
        self.counter = ttk.Label(nav)
        self.counter.pack(side="left", padx=16)
        ttk.Button(nav, text="다음 ▶", command=lambda: self.turn(1)).pack(side="left")
        if self.editing:
            validate(self.doc)
            self.fingerprint = hashlib.sha256(Path(src).read_bytes()).hexdigest()
            self.profile = json.loads(protect(PROFILE.read_bytes(), True)) if PROFILE.exists() else {}
            saved = self.profile.get("maps", {}).get(self.fingerprint, [])
            self.mappings = [i for i in saved if i["key"] in FIELDS]
            side = ttk.Frame(pan, padding=14)
            pan.add(side, weight=0)
            ttk.Label(side, text="내 정보로 사본 만들기", font=("Malgun Gothic", 15, "bold")).pack(anchor="w")
            ttk.Label(side, text="항목을 고른 뒤 종이에서 텍스트 필드를\n누르거나 사각형을 그려 주세요.").pack(anchor="w", pady=7)
            self.key = tk.StringVar(value=FIELDS[0])
            self.inputs = {}
            for key in FIELDS:
                row = ttk.Frame(side)
                row.pack(fill="x", pady=3)
                ttk.Radiobutton(row, text=key, variable=self.key, value=key, width=10).pack(side="left")
                var = tk.StringVar(value=self.profile.get("values", {}).get(key, ""))
                self.inputs[key] = var
                ttk.Entry(row, textvariable=var, width=19).pack(side="left")
            self.signature = self.profile.get("signature", "")
            if mode == "sign":
                ttk.Radiobutton(side, text="이 문서의 본인 서명 칸 지정", value=SIGN, variable=self.key).pack(anchor="w", pady=7)
                ttk.Button(side, text="본인 서명 PNG 등록 · 교체", command=self.signature_file).pack(fill="x")
            self.map_list = tk.Listbox(side, height=5)
            self.map_list.pack(fill="x", pady=6)
            ttk.Button(side, text="선택한 매핑 빼기", command=self.remove).pack(fill="x")
            self.remember = tk.BooleanVar(value=False)
            ttk.Checkbutton(side, text="내 정보와 이 양식 매핑 저장", variable=self.remember).pack(anchor="w", pady=6)
            ttk.Button(side, text="사본 만들고 검토", command=self.generate).pack(fill="x", pady=5)
            self.canvas.bind("<Button-1>", self.begin)
            self.canvas.bind("<B1-Motion>", self.motion)
            self.canvas.bind("<ButtonRelease-1>", self.release)
        self.canvas.bind("<Configure>", lambda _: self.render())
        self.render()

    def signature_file(self):
        path = filedialog.askopenfilename(filetypes=[("본인 서명 PNG", "*.png")])
        if path:
            try:
                if Path(path).stat().st_size > 5_000_000:
                    raise ValueError("서명은 5 MB 이하 PNG를 선택하세요.")
                with Image.open(path) as im:
                    if im.format != "PNG" or max(im.size) > 6000:
                        raise ValueError("가로·세로 6000픽셀 이하 PNG를 선택하세요.")
                    im.verify()
                self.signature = base64.b64encode(Path(path).read_bytes()).decode()
                self.key.set(SIGN)
            except Exception as ex:
                messagebox.showerror("서명", str(ex))

    def turn(self, step):
        self.page = max(0, min(len(self.doc) - 1, self.page + step))
        self.render()

    def render(self):
        page = self.doc[self.page]
        w, h = max(200, self.canvas.winfo_width()-18), max(200, self.canvas.winfo_height()-18)
        self.scale = min(w/page.rect.width, h/page.rect.height, 2)
        pix = page.get_pixmap(matrix=pdf.Matrix(self.scale, self.scale), alpha=False, colorspace=pdf.csRGB)
        self.photo = ImageTk.PhotoImage(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
        self.canvas.delete("all")
        self.canvas.create_image(8, 8, anchor="nw", image=self.photo)
        self.counter.config(text=f"{self.page+1} / {len(self.doc)}")
        if not self.editing:
            return
        self.widgets = list(page.widgets() or [])
        for widget in self.widgets:
            if widget.field_type == pdf.PDF_WIDGET_TYPE_TEXT and not widget.field_flags & 1:
                self.box(page, widget.rect, "#477986")
        self.map_list.delete(0, "end")
        for item in self.mappings:
            self.map_list.insert("end", f'{item["page"]+1}쪽 · {item["key"]}')
            if item["page"] == self.page:
                self.box(page, pdf.Rect(item["rect"]), "#db7448")

    def box(self, page, rect, color):
        r = rect * page.rotation_matrix
        self.canvas.create_rectangle(*(v*self.scale+8 for v in r), outline=color, width=2)

    def begin(self, event):
        self.drag = (event.x, event.y)
        self.rect_id = self.canvas.create_rectangle(event.x,event.y,event.x,event.y,outline="#db7448",width=2)

    def motion(self, event):
        if self.drag:
            self.canvas.coords(self.rect_id, *self.drag, event.x, event.y)

    def release(self, event):
        if not self.drag:
            return
        x, y = self.drag
        self.drag = None
        page = self.doc[self.page]
        point = pdf.Point((x-8)/self.scale, (y-8)/self.scale) * page.derotation_matrix
        xref = None
        if abs(x-event.x)+abs(y-event.y) < 8:
            widget = next((w for w in self.widgets if w.rect.contains(point)), None)
            if not widget or widget.field_type != pdf.PDF_WIDGET_TYPE_TEXT or widget.field_flags & 1:
                self.render()
                return
            rect, xref = widget.rect, widget.xref
        else:
            rect = pdf.Rect((min(x,event.x)-8)/self.scale,(min(y,event.y)-8)/self.scale,
                            (max(x,event.x)-8)/self.scale,(max(y,event.y)-8)/self.scale)
            rect = (rect & page.rect) * page.derotation_matrix
        if self.key.get() == SIGN:
            self.mappings = [i for i in self.mappings if i["key"] != SIGN]
        if rect.width > 2 and rect.height > 2:
            self.mappings = [i for i in self.mappings if not (i["page"]==self.page and pdf.Rect(i["rect"]).intersects(rect))]
            self.mappings.append(dict(page=self.page, rect=list(rect), xref=xref, key=self.key.get()))
        self.render()

    def remove(self):
        selected = self.map_list.curselection()
        if selected:
            self.mappings.pop(selected[0])
            self.render()

    def generate(self):
        try:
            values = {k:v.get() for k,v in self.inputs.items()}
            signed = self.mode == "sign"
            if signed and (not self.signature or not any(i["key"] == SIGN for i in self.mappings)):
                raise ValueError("본인 서명 이미지와 이 문서의 서명 칸을 선택하세요.")
            write_copy(self.src,self.output,self.mappings,values,base64.b64decode(self.signature),signed)
            if self.remember.get():
                self.profile.update(values=values,signature=self.signature)
                self.profile.setdefault("maps",{})[self.fingerprint] = [i for i in self.mappings if i["key"] != SIGN]
                save_profile(self.profile)
            preview = tk.Toplevel(self.root)
            view = Editor(preview, "view", self.output)
            preview.grab_set()
            ttk.Button(preview, text="검토한 사본을 가방에 담기", command=lambda: self.accept(preview)).pack(side="bottom",before=preview.winfo_children()[0],fill="x")
            self.root.wait_window(preview)
            view.doc.close()
            if self.done:
                self.root.destroy()
            else:
                Path(self.output).unlink(missing_ok=True)
        except Exception as ex:
            messagebox.showerror("PDF 작성",str(ex))

    def accept(self, preview):
        self.done = True
        preview.destroy()


if __name__ == "__main__":
    import msvcrt
    from vault import Vault, migrate
    from workbench import Workbench
    root=tk.Tk()
    from appearance import apply_theme
    apply_theme(root)
    try:
        mode=sys.argv[1]
        if mode!="view":
            ROOT.mkdir(parents=True,exist_ok=True)
            lock=(ROOT/"document.lock").open("a+b");lock.seek(0)
            try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            except OSError:raise ValueError("먼저 열려 있는 문서 창을 닫아 주세요.")
            data=migrate(json.loads(protect(PROFILE.read_bytes(),True)) if PROFILE.exists() else {})
        if mode in ("profiles","signatures","api","templates"):
            Vault(root,mode,data,save_profile);root.mainloop();sys.exit(0)
        if mode=="view":editor=Editor(root,*sys.argv[1:])
        else:editor=Workbench(root,*sys.argv[1:],sys.modules[__name__],data)
        root.mainloop()
        sys.exit(0 if editor.done or mode=="view" else 2)
    except Exception as error:
        root.withdraw()
        messagebox.showerror("문서 도구",str(error))
        sys.exit(1)
