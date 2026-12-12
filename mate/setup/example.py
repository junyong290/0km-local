"""Generate a blank offline example during packaging. No profile inputs."""
from pathlib import Path
import os
import sys
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor

def build(path):
    for key, font in [('normal', 'malgun.ttf'), ('bold', 'malgunbd.ttf')]:
        pdfmetrics.registerFont(TTFont(key, str(Path(os.environ['WINDIR'])/'Fonts'/font)))
    c = Canvas(str(path), pagesize=(480, 582), invariant=1)
    c.setAuthor('0km Studio')
    c.setTitle('0km MATE | Sample')
    def text(x, top, value, size=12, color='#232329', bold=False):
        c.setFillColor(HexColor(color))
        c.setFont('bold' if bold else 'normal', size)
        c.drawString(x, 582-top, value)
    c.setFillColor(HexColor('#ffb08a'))
    c.rect(34, 535, 16, 7, fill=1, stroke=0)
    text(58, 47, '0km    /    STUDY ATLAS', 10, bold=True)
    text(370, 47, '체험용 양식', 11)
    text(34, 106, '여행 스터디 참가 신청서', 23, bold=True)
    text(34, 138, '다음 여행을 함께 준비하는 모임입니다. 참가할 분의 정보를 적어 주세요.', 11)
    c.setStrokeColor(HexColor('#C9C4BB'))
    for y in (184, 237, 290, 343, 408):
        c.line(34, 582-y, 446, 582-y)
    for x in (34, 162, 446):
        c.line(x, 398, x, 174)
    for y, s in zip((215, 268, 321, 380), ('성명', '연락처', '학교명', '본인 서명')):
        text(50, y, s, 13, bold=True)
    text(34, 460, '연습용 문서', 12, bold=True)
    text(34, 485, '예제에 사용한 인물과 서명은 가상이며 실제 신청으로 접수되지 않습니다.', 10)
    text(34, 547, '0km MATE     /     호두의 항공 우편', 10, '#756553')
    c.save()

if __name__ == '__main__':
    build(sys.argv[1])
