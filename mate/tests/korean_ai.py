"""Synthetic Korean benchmark. No profile or ink is read from the PC."""
import sys, hashlib, json, time, io
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"pdf"))
import pymupdf as pdf
import analysis,trial

CASES=[
 ("대학 연합 교류 신청서","malgun",[
 ("재학 대학교","학교"),("소속 학과","학과"),("학생 번호","학번"),("전자 메일","이메일"),("휴대 전화 번호","연락처"),("출생 일자","생년월일")]),
 ("직장인 교육 참가 신청서","batang",[
 ("소속 회사","회사"),("현재 직위","직책"),("사원 번호","사번"),("근무 부서","부서"),("거주지 주소","주소"),("영문 이름란","영문 이름")]),
 ("연구 동아리 활동 등록서","batang",[("국문 성명","이름"),("자택 전화 번호","연락처"),("재학 학과","학과"),("학생 학번","학번"),("생년월일란","생년월일"),("전자 우편 주소","이메일")])]
VALUES={"학교":"예제대학교","학과":"시각디자인학과","학번":"00001234","이메일":"demo@example.invalid",
"연락처":"010-0000-0000","생년월일":"2001. 01. 01.","회사":"가상문화사","직책":"사원","사번":"00000231",
"부서":"교육기획부","주소":"가상시 예제구 연습로 12","영문 이름":"HODU KIM","이름":"김호두"}
def generate(folder,index):
    title,font,labels=CASES[index]
    path=folder/f"form-{index+1}.pdf"
    folder.mkdir(parents=True,exist_ok=True)
    if path.is_file():return path
    with pdf.open() as d:
        p=d.new_page(width=500,height=615)
        face=Path("C:/Windows/Fonts")/("batang.ttc" if index else "malgun.ttf")
        if face.exists():p.insert_font(fontname=font,fontfile=str(face))
        else:font="korea"
        def line(y,text,size,x=42):p.insert_text((x,y),text,fontname=font,fontsize=size,color=(.14,.14,.16))
        line(52,"0km MATE    /    가상 문서     0"+str(index+1),10)
        line(93,title,20)
        line(122,"실제 제출용이 아닌 문서 작성 연습용 양식입니다.",10)
        for i,(label,_) in enumerate([("성명","이름")]+labels+[("본인 서명",analysis.SIGN)]):
            y=154+48*i
            p.draw_rect((42,y,201,y+48),color=None,fill=(.96,.95,.93))
            line(y+28,label,11,60)
        for x in [42,201,458]:p.draw_line((x,154),(x,538),width=.7,color=(.29,.29,.32))
        for y in range(154,540,48):p.draw_line((42,y),(458,y),width=.7,color=(.29,.29,.32))
        line(577,"예제 문서     /     서명은 본인이 확인한 뒤에만 넣으세요.",9)
        d.subset_fonts()
        d.save(path,garbage=4,deflate=True)
    return path

def inputs(doc,index):
    rows=analysis.candidates(doc)
    fields=trial.fields(doc,rows)
    gold={k.replace(" ",""):v for k,v in CASES[index][2]}
    assert {r["label"] for r in fields}==set(gold),(fields,gold)
    assert all(r["key"] in ("이름",analysis.SIGN,None) for r in rows) and len(rows)==8
    return rows,fields,gold

def check(code,folder,index,out):
    path=generate(folder,index)
    start=time.perf_counter()
    with pdf.open(path) as doc:
        digest=hashlib.sha256(path.read_bytes()).hexdigest()
        rows,fields,gold=inputs(doc,index)
        args=(code,digest,len(doc),path.stat().st_size,fields)
        result=trial.analyze(*args)
        ms=round((time.perf_counter()-start)*1000)
        report={k:v for k,v in result.items() if k!="matches"}
        report.update(form=index+1,elapsed_ms=ms)
        if result["state"]!="done":return report
        assert trial.analyze(*args)==result
        count=trial.apply_result(doc,rows,fields,result["matches"])
        pairs=[(f["label"],gold[f["label"]],rows[f["id"]]["key"]) for f in fields]
        score=sum(k==pred for _,k,pred in pairs)
        report.update(predictions=pairs,correct=score,total=len(fields),reused=True)
        if score!=len(fields) or count!=score:return report
        assert all(rows[f["id"]]["review"] for f in fields)
    from PIL import Image,ImageDraw
    import mate_pdf
    mark=Image.new("RGBA",(340,98))
    pen=ImageDraw.Draw(mark)
    pen.line([(14,62),(79,16),(120,70),(176,33),(210,71),(254,29)],width=6,fill="#213856")
    pen.text((259,48),"TEST",fill="#213856",font_size=24)
    b=io.BytesIO()
    mark.save(b,"PNG")
    for row in rows:row['review']=False
    saved=folder/f"{out}-{index+1}.pdf"
    if saved.exists():raise FileExistsError("Choose a new test output")
    begin=time.perf_counter()
    mate_pdf.write_copy(path,saved,rows,VALUES,b.getvalue(),True)
    with pdf.open(saved) as copy:
        p=copy[0]
        for i,r in enumerate(rows):
            if r["key"]==analysis.SIGN:continue
            expected=VALUES[r["key"]]
            box=pdf.Rect(201,154+48*i,458,202+48*i)
            assert expected.replace(" ","") in p.get_textbox(box).replace(" ","").replace("\n","")
        assert p.get_images()
        p.get_pixmap(matrix=pdf.Matrix(1.5,1.5)).save(saved.with_suffix(".png"))
    report.update(output_ms=round((time.perf_counter()-begin)*1000),qc=True)
    return report

if __name__=="__main__":
    folder=Path(sys.argv[1])
    for i in range(len(CASES)):
        path=generate(folder,i)
        with pdf.open(path) as doc:
            _,f,_=inputs(doc,i)
            print(path.name,[a['label'] for a in f])
