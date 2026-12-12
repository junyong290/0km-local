from pathlib import Path
import sys,io
sys.path.insert(0,str(Path("mate/pdf").resolve()))
from PIL import Image,ImageDraw
import pymupdf as pdf,analysis,mate_pdf,workbench,scan_layout
work=Path(sys.argv[1])
src=next((work/'forms').glob('02-*/original.pdf'))
workbench.OCR_TOOL=Path(sys.argv[2])
with pdf.open(src) as d:
 pix=d[0].get_pixmap(matrix=pdf.Matrix(2.6,2.6))
 im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
 test=im.rotate(1.5,resample=Image.Resampling.BICUBIC,fillcolor='white')
 data=io.BytesIO();test.save(data,"PNG")
f=work/'tilt.pdf'
with pdf.open() as d:
 p=d.new_page(width=480,height=440);p.insert_image(p.rect,stream=data.getvalue())
 d.save(f)
with pdf.open(f) as d:
 lay=scan_layout.Layout(d[0])
 print('angle',lay.angle)
 maps=analysis.candidates(d,workbench.ocr)
 print([(a['key'],a['style']['face'],a['style']['size'],a['style'].get('skew')) for a in maps])
mark=Image.new('RGBA',(320,86));ImageDraw.Draw(mark).line([(20,52),(79,16),(114,60),(166,38),(182,51),(271,21)],width=6,fill="#343034")
b=io.BytesIO();mark.save(b,'PNG')
out=work/'tilt-result.pdf'
assert [a["key"] for a in maps]==["이름","연락처","본인 서명"]
if maps:
 print(mate_pdf.write_copy(f,out,maps,{"이름":"김호두","연락처":"010-0000-0000"},b.getvalue(),True))
 with pdf.open(out) as d:
  d[0].get_pixmap(matrix=pdf.Matrix(1.5,1.5)).save(work/'tilt.png')
