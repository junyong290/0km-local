"""The document tools use the desktop palette and the native Korean UI font."""
from tkinter import ttk

INK = "#232329"
CLOUD = "#F3F0EA"
SURFACE = "#FCFBF8"
EDGE = "#D8D1C8"
ACCENT = "#FFB08A"

def apply_theme(root):
    style = ttk.Style(root)
    if style.theme_use() != "clam":
        style.theme_use("clam")
    root.configure(background=CLOUD)
    style.configure(".", background=CLOUD, foreground=INK, font=("Malgun Gothic", 10))
    style.configure("TFrame", background=CLOUD)
    style.configure("TButton", padding=(9, 5), background=SURFACE, bordercolor=EDGE, relief="flat")
    style.map("TButton", background=[("pressed", ACCENT), ("active", "#FFE1D1")])
    style.configure("Accent.TButton", background=ACCENT)
    style.configure("TEntry", fieldbackground="#FFFFFF", padding=4, bordercolor=EDGE)
    style.configure("TNotebook", background=CLOUD, borderwidth=0, tabmargins=(0, 3, 0, 6))
    style.configure("TNotebook.Tab", padding=(14, 6), background=CLOUD)
    style.map("TNotebook.Tab", background=[("selected", "#FFDDC9")])
    style.configure("Treeview", rowheight=26, fieldbackground=SURFACE, background=SURFACE, bordercolor=EDGE)
    style.configure("Treeview.Heading", background="#E9E4DD", padding=5)
    style.map("Treeview", background=[("selected", "#FBDAC7")], foreground=[("selected", INK)])
