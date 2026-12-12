"""Black-box UI check against the installed publisher binaries using synthetic data only."""
import ctypes
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import time
import tempfile

import pymupdf as pdf
import win32gui as g
import win32con as con
import win32process as proc
from pywinauto import Desktop
from pywinauto import mouse, keyboard

ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
ui=Desktop(backend="uia")
program=Path(os.environ["LOCALAPPDATA"])/"Programs/0km MATE"
base=Path(tempfile.mkdtemp(prefix="mate-smoke-",dir=os.environ.get("RUNNER_TEMP")))
env=dict(os.environ, LOCALAPPDATA=str(base/"empty"), OPENAI_API_KEY="")
home="0km MATE · 호두의 항공 우편"
edit="0km MATE · 신청서 작성"
preview="0km MATE · 작성한 PDF 미리보기"
stamp=time.monotonic
physical=os.environ.get("GITHUB_ACTIONS")=="true"

def wait(fn,seconds=90):
    end=stamp()+seconds
    while stamp()<end:
        try:
            value=fn()
            if value:return value
        except (RuntimeError, OSError):pass
        time.sleep(.12)
    raise TimeoutError("Expected application state did not appear")

def window(title,pid=None):
    def find():
        found=[]
        def collect(h,_):
            if (g.IsWindowVisible(h) and (pid is None or owner(h)==pid)
                    and g.GetWindowText(h)==title):
                found.append(h)
        g.EnumWindows(collect,None)
        if found:return found[0]
    print("Waiting for",title,flush=True)
    return wait(find)

def owner(h):
    return proc.GetWindowThreadProcessId(h)[1]

def bounds(h):
    a,b,c,d=g.GetClientRect(h)
    return c-a,d-b

def children(h):
    results=[]
    def check(k,_):
        if g.IsWindowVisible(k):
            x,y=g.ScreenToClient(h,g.ClientToScreen(k,(0,0)))
            w,z=bounds(k)
            results.append((x,y,w,z,k))
    g.EnumChildWindows(h,check,None)
    return results

def control(h,check,index=0):
    return sorted(((x,y,w,z,k) for x,y,w,z,k in children(h) if check(x,y,w,z)),key=lambda r:r[1])[index]

def event(k,msg,x,y,state=0):
    g.PostMessage(k,msg,state,(int(y)<<16)+int(x))

def click(item,px=None,py=None):
    a,b,w,z,k=item
    x=w//2 if px is None else px
    y=z//2 if py is None else py
    if physical:
        pt=g.ClientToScreen(k,(x,y))
        assert owner(g.WindowFromPoint(pt))==owner(k), 'Test window is obscured'
        mouse.click(coords=pt)
    else:
        event(k,con.WM_MOUSEMOVE,x,y)
        event(k,con.WM_LBUTTONDOWN,x,y,1)
        event(k,con.WM_LBUTTONUP,x,y)
    time.sleep(.35)

def form_ready(h):
    time.sleep(1.4)
    w,z=bounds(h)
    if physical:
        g.SetWindowPos(h,-1,min(120,ctypes.windll.user32.GetSystemMetrics(0)-w-20),4,0,0,con.SWP_NOSIZE|con.SWP_SHOWWINDOW)
    if physical:
        ui.window(handle=h).set_focus(); time.sleep(.35)
    print("Form size",w,z,flush=True)

def edit_name(h):
    w,z=bounds(h)
    click(control(h,lambda x,y,a,b:x>w-410 and 48<y<125 and b>50),40,12)
    # The style toolbar and value entry have the same width. The entry sits
    # immediately above the row containing both the Apply and Remove buttons.
    controls=children(h)
    def value_entry(x,y,a,b):
        if not (x>w-410 and y>190 and 230<a<440 and 26<=b<=42):return False
        row=[col for col,top,width,height,_ in controls if x-4<=col<x+a and y+b<top<=y+b+15
             and 65<width<155 and height>=25]
        return len(set(row))>=2 and min(row)<x+8
    field=control(h,value_entry)
    click(field)
    if physical:
        assert owner(g.GetForegroundWindow())==owner(h)
        keyboard.send_keys("testmate",pause=.09)
    else:
        for c in "testmate":
            g.PostMessage(field[-1],con.WM_CHAR,ord(c),0)
    time.sleep(.45)
    button=control(h,lambda x,y,a,b:abs(x-field[0])<8 and field[1]+20<y<field[1]+68 and 65<a<155 and b>=25)
    click(button)
    # Applying text renders the PDF synchronously. Wait for that window to
    # process input before measuring the reuse checkbox and switching tabs.
    g.SendMessageTimeout(h,con.WM_NULL,0,0,con.SMTO_ABORTIFHUNG,15000)
    time.sleep(1.5)
    reuse=control(h,lambda x,y,a,b:abs(x-field[0])<8 and 100<a<315 and 18<=b<=30 and button[1]+24<y<button[1]+79)
    print("Profile reuse control",reuse[:4],flush=True)
    click(reuse,10)
    time.sleep(.8)

def signature_canvas(h):
    w,z=bounds(h)
    # The ink canvas is the wide, fixed-height child below the selector.
    # The list and status text change height with DPI, screen size and text.
    for x,y,a,b,k in children(h):
        if x>w-410 and y>175 and a>210 and 55<=b<=85:
            below=[t for c,t,v,u,_ in children(h) if x-4<=c<x+24 and t>y+b+34 and 17<=u<=31 and v>100]
            if below:return (x,y,a,b,k)

def show_signature(h):
    w,z=bounds(h)
    for offset in (103,91,115,127,79):
        if signature_canvas(h):return
        book=control(h,lambda x,y,a,b:x>w-410 and 100<=y<=242 and a>245 and b>200)
        click(book,offset,13)
        time.sleep(.6)
    if not signature_canvas(h):
        print("Side panel geometry",[(x,y,a,b) for x,y,a,b,k in children(h) if x>w-410 and y>90])
        raise AssertionError("Signature panel did not appear")

def signature(h,draw=False):
    w,z=bounds(h)
    pad=wait(lambda:signature_canvas(h),4)
    if draw:
        k=pad[-1]
        pts=[(20,44),(50,11),(75,47),(98,23),(121,49),(150,16),(140,52),(245,33)]
        if physical:
            assert owner(g.WindowFromPoint(g.ClientToScreen(k,pts[0])))==owner(h)
            mouse.press(coords=g.ClientToScreen(k,pts[0]))
        else:event(k,con.WM_LBUTTONDOWN,*pts[0],1)
        for x,y in pts[1:]:
            if physical:mouse.move(coords=g.ClientToScreen(k,(x,y)))
            else:event(k,con.WM_MOUSEMOVE,x,y,1)
            time.sleep(.14)
        if physical:mouse.release(coords=g.ClientToScreen(k,pts[-1]))
        else:event(k,con.WM_LBUTTONUP,*pts[-1])
    pick=lambda x,y,a,b:x>w-400 and y>pad[1]+pad[3]+34 and 17<=b<=31 and a>100
    click(control(h,pick),9)
    if draw:click(control(h,pick,1),9)

def confirm(h):
    w,z=bounds(h)
    click(control(h,lambda x,y,a,b:x>w-410 and y>z-62 and a>260 and b>=28,-1))
    dialog=window("본인 서명 확인",owner(h))
    g.PostMessage(dialog,con.WM_COMMAND,con.IDYES,g.GetDlgItem(dialog,con.IDYES))
    view=window(preview,owner(h))
    time.sleep(.7)
    if physical:
        g.SetWindowPos(h,-2,0,0,0,0,con.SWP_NOMOVE|con.SWP_NOSIZE|con.SWP_NOACTIVATE)
        g.SetWindowPos(view,0,48,0,0,0,con.SWP_NOSIZE|con.SWP_SHOWWINDOW)
        ui.window(handle=view).set_focus();time.sleep(.7)
    return view

def save(view,dest):
    w,z=bounds(view)
    item=control(view,lambda x,y,a,b:x>w-175 and y<42 and b>25 and a>60)
    click(item)
    time.sleep(1.1)
    titles=[]
    g.EnumWindows(lambda h,_:titles.append(g.GetWindowText(h)) if owner(h)==owner(view) and g.IsWindowVisible(h) else None,None)
    print("Preview save",item[:4],titles,flush=True)
    dialog=window("PC에 사본 저장",owner(view))
    win=ui.window(handle=dialog)
    def find_entry():
        edits=[el for el in win.descendants(control_type="Edit") if el.is_visible() and el.is_enabled()]
        return max(edits,key=lambda a:a.rectangle().top) if edits else None
    field=wait(find_entry,22)
    print('Filename control',field.element_info.automation_id,field.rectangle(), 'dialog',win.rectangle(),flush=True)
    win.set_focus()
    field.set_focus()
    assert owner(g.GetForegroundWindow())==owner(view)
    # Direct SetValue changes what UIA reads but can leave the Save As
    # dialog's internal filename unchanged. Use real input and escape e.g.
    # '~' in Windows 8.3 paths. The host's RUNNER_TEMP avoids short paths.
    literal="".join("{"+c+"}" if c in "~+^%(){}" else c for c in str(dest))
    keyboard.send_keys("^a")
    keyboard.send_keys(literal,with_spaces=True,pause=.03,vk_packet=True)
    time.sleep(.7)
    assert field.get_value().casefold()==str(dest).casefold(), "Wrong filename in Save As"
    btn=win.child_window(auto_id="1",control_type="Button").wrapper_object()
    btn.invoke()
    time.sleep(2)
    if not dest.exists():
        titles=[]
        g.EnumWindows(lambda h,_:titles.append(g.GetWindowText(h)) if owner(h)==owner(view) and g.IsWindowVisible(h) else None,None)
        print("App windows",titles,flush=True)
    wait(lambda:dest.is_file(),12)
    time.sleep(.8)
    g.PostMessage(view,con.WM_CLOSE,0,0)
    wait(lambda:not g.IsWindow(view))

def check(dest,name):
    with pdf.open(dest) as d:
        p=d[0]
        assert name.lower() in p.get_text().lower(), "Expected name did not render"
        assert any(pdf.Rect(161,342,447,409).contains(pdf.Rect(i['bbox'])) for i in p.get_image_info()),"Signature outside destination cell"
        assert p.get_pixmap().height>200

def local_app():
    assert not (base/"empty/0kmMate").exists()
    app=subprocess.Popen([program/"0kmMate.exe"],env=env)
    h=window(home,app.pid)
    assert not (base/"empty/0kmMate/document-profile.bin").exists()
    return app,h

def example(h):
    start=stamp()
    ui.window(handle=h).child_window(title="예제로 바로 체험",control_type="Button").invoke()
    win=window(edit)
    form_ready(win);show_signature(win);signature(win)
    view=confirm(win)
    dest=base/"synthetic-example.pdf"
    save(view,dest)
    check(dest,"김호두")
    print("PASS installed home, local auto-fill, signature consent and PDF saved in",round(stamp()-start,2),"seconds",flush=True)
    wait(lambda:not g.IsWindow(win))
    assert not (base/"empty/0kmMate/document-profile.bin").exists()

def custom():
    target=base/"preview.pdf"
    path=base/"unseen.pdf"
    with pdf.open() as doc:
        page=doc.new_page(width=480,height=582)
        page.insert_text((34,65),"도서관 활동 신청서",fontsize=18,fontname="korea")
        for x in (34,162,446):page.draw_line((x,184),(x,408))
        for y in (184,237,290,343,408):page.draw_line((34,y),(446,y))
        for y,txt in ((215,"성명"),(268,"학과"),(321,"학교"),(380,"본인 서명")):
            page.insert_text((48,y),txt,fontsize=13,fontname="korea")
        second=doc.new_page(width=400,height=300)
        second.insert_text((35,75),"Test / 2")
        second.set_rotation(90)
        doc.save(path)
    original=hashlib.sha256(path.read_bytes()).digest()
    op=subprocess.Popen([program/"pdf/MatePdf.exe","direct",path,target],env=env)
    h=window(edit,op.pid);form_ready(h)
    edit_name(h);show_signature(h);signature(h,True)
    view=confirm(h)
    dest=base/"own.pdf"
    save(view,dest)
    assert op.wait(timeout=20)==0
    check(dest,"testmate")
    assert target.read_bytes()==dest.read_bytes()
    assert original==hashlib.sha256(path.read_bytes()).digest()
    store=(base/"empty/0kmMate/document-profile.bin").read_bytes()
    assert b"testmate" not in store
    # Read the temporary fixture vault only. Never inspect an existing user's data.
    import win32crypt,json
    fixture=json.loads(win32crypt.CryptUnprotectData(store,None,None,None,0)[1])
    assert fixture["profiles"]["개인"]["이름"]=="testmate" and len(fixture["signatures"])==1
    assert not fixture.get("trial") and not fixture.get("apiKey")
    with pdf.open(dest) as saved:
        assert len(saved)==2 and saved[1].rotation==90
    print("PASS new user profile, hand-drawn ink, original untouched, preview equals saved bytes",flush=True)

if __name__=="__main__":
    if not physical:raise SystemExit("For the disposable Windows runner only")
    for folder in ("0kmMate","PawPost"):
        assert not (Path(os.environ["LOCALAPPDATA"])/folder).exists()
    assert not os.getenv("OPENAI_API_KEY")
    app,h=local_app()
    try:
        example(h)
        custom()
    finally:
        if app.poll() is None:app.terminate()
