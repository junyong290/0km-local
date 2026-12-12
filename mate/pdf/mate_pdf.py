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
                    if page.insert_textbox(rect, value, fontname="MateKorean" if FONT.exists() else "korea", fontfile=str(FONT) if FONT.exists() else None,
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
        self.canvas.bind("<Configure>", lambda _: self.render())
        self.render()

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
        self.canvas.create_image((w+18)//2, (h+18)//2, anchor="center", image=self.photo)
        self.counter.config(text=f"{self.page+1} / {len(self.doc)}")


if __name__ == "__main__":
    import msvcrt
    from vault import Vault, migrate
    from workbench import Workbench
    root=tk.Tk()
    from appearance import apply_theme
    apply_theme(root)
    try:
        mode=sys.argv[1]
        if mode not in ("profiles","signatures","templates","view","sign","fill","direct","example"):raise ValueError("지원하지 않는 작업이에요.")
        if mode!="view":
            ROOT.mkdir(parents=True,exist_ok=True)
            lock=(ROOT/"document.lock").open("a+b");lock.seek(0)
            try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            except OSError:raise ValueError("먼저 열려 있는 문서 창을 닫아 주세요.")
            data=migrate(json.loads(protect(PROFILE.read_bytes(),True)) if mode!="example" and PROFILE.exists() else {})
        if mode in ("profiles","signatures","templates"):
            Vault(root,mode,data,save_profile);root.mainloop();sys.exit(0)
        if mode=="view":editor=Editor(root,*sys.argv[1:])
        else:editor=Workbench(root,*sys.argv[1:],sys.modules[__name__],data)
        root.mainloop()
        sys.exit(0 if editor.done or mode=="view" else 2)
    except Exception as error:
        root.withdraw()
        messagebox.showerror("문서 도구",str(error))
        sys.exit(1)
