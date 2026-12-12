"""Synthetic forms drawn in pixel space. Boxes in the answer key are PDF points."""
from pathlib import Path
import io
import os

from PIL import Image, ImageDraw, ImageFont
import pymupdf as pdf

FONTS = Path(os.environ["WINDIR"]) / "Fonts"


class Scan:
    def __init__(self, title, font="malgun.ttf", size=27, height=560):
        self.image = Image.new("RGB", (1000, height * 2), "white")
        self.pen = ImageDraw.Draw(self.image)
        self.font = ImageFont.truetype(str(FONTS / font), size)
        self.text(30, 30, title, 39)
        self.line(30, 67, 470, 67)
        self.expected = []

    def text(self, x, y, label, size=None):
        font = self.font if not size else ImageFont.truetype(str(FONTS / "malgunbd.ttf"), size)
        self.pen.text((2*x, 2*y), label, font=font, fill="#22252c")

    def line(self, x, y, x1, y1):
        self.pen.line((2*x, 2*y, 2*x1, 2*y1), fill="#63656b", width=2)

    def grid(self, xs, ys):
        for y in ys:
            self.line(xs[0], y, xs[-1], y)
        for x in xs:
            self.line(x, ys[0], x, ys[-1])

    def field(self, key, x, y, right, bottom):
        self.expected.append((key, (x, y, right, bottom)))

    def append(self, doc, jpeg=False):
        buf = io.BytesIO()
        self.image.save(buf, "JPEG" if jpeg else "PNG", quality=84)
        page = doc.new_page(width=self.image.width / 2, height=self.image.height / 2)
        page.insert_image(page.rect, stream=buf.getvalue())
        return [(page.number, *r) for r in self.expected]


def examples():
    # The sparse two-label scan that lost the name under 4.1.0.
    sparse = Scan("", size=35)
    sparse.image = Image.new("RGB", (840, 640), "white")
    pen = ImageDraw.Draw(sparse.image)
    for y, label in [(70, "성명"), (200, "연락처")]:
        pen.text((60, y), label, font=sparse.font, fill="black")
    sparse.field("이름", 64, 28, 411, 75)
    sparse.field("연락처", 79, 95, 411, 142)
    yield "원본_누락_재현", [sparse], False

    course = Scan("평생교육 수강 신청서", size=35)
    for y, label in [(105, "성명"), (170, "연락처"), (235, "이메일"), (300, "주소"),
                     (392, "신청인 서명"), (464, "담당자 서명")]:
        course.text(34, y, label)
        course.line(166, y+28, 462, y+28)
    for y, key in [(105, "이름"), (170, "연락처"), (235, "이메일"),
                   (300, "주소"), (392, "본인 서명")]:
        course.field(key, 166, y-6, 462, y+28)
    yield "수강_밑줄", [course], False

    grant = Scan("교내 장학금 신청서", "batang.ttc", 29)
    grant.grid([30, 158, 470], [100, 152, 204, 256, 308, 360, 412, 464, 516])
    for i, label in enumerate(["성 명", "생년월일", "학교명", "학과", "학번",
                               "지원자 서명", "지도교수 서명", "보호자 성명"]):
        grant.text(44, 116+i*52, label)
    for i, key in enumerate(["이름", "생년월일", "학교", "학과", "학번", "본인 서명"]):
        grant.field(key, 158, 100+i*52, 470, 152+i*52)
    yield "장학금_세로표", [grant], True

    club = Scan("동아리 가입 신청서", "gulim.ttc", 26, 400)
    club.grid([25, 121, 245, 346, 475], [98, 151, 204, 257, 310])
    for i, pair in enumerate([("이름", "생년월일"), ("전화번호", "학번"), ("학과", "이메일"),
                              ("본인 서명", "교수 서명")]):
        club.text(32, 116+i*53, pair[0])
        club.text(255, 116+i*53, pair[1])
    for i, key in enumerate(["이름", "연락처", "학과", "본인 서명"]):
        club.field(key, 121, 98+i*53, 245, 151+i*53)
    for i, key in enumerate(["생년월일", "학번", "이메일"]):
        club.field(key, 346, 98+i*53, 475, 151+i*53)
    yield "동아리_한줄두항목", [club], False

    travel = Scan("현장학습 참가 신청서", "malgunbd.ttf", 30, 394)
    travel.grid([30, 164, 315, 470], [89, 137, 201, 249, 313])
    for r, labels in enumerate([("이름", "연락처", "이메일"), ("학교명", "신청인 서명", "보호자 서명")]):
        for x, label in zip([45, 182, 333], labels):
            travel.text(x, 102+r*112, label)
    travel.field("이름", 30, 137, 164, 201)
    travel.field("연락처", 164, 137, 315, 201)
    travel.field("이메일", 315, 137, 470, 201)
    travel.field("학교", 30, 249, 164, 313)
    travel.field("본인 서명", 164, 249, 315, 313)
    yield "체험학습_제목아래빈칸", [travel], True

    first = Scan("시설 대관 신청서", "malgun.ttf", 32, 440)
    first.text(32, 90, "신청인 정보")
    for y, label in [(145, "신청인 성명"), (215, "휴대전화"), (285, "주소")]:
        first.text(36, y, label)
    first.field("이름", 110, 138, 464, 179)
    first.field("연락처", 96, 208, 464, 249)
    first.field("주소", 65, 278, 464, 319)
    second = Scan("대관 확인서", "malgun.ttf", 28, 450)
    second.text(35, 105, "신청자 서명")
    second.line(155, 131, 460, 131)
    second.field("본인 서명", 155, 94, 460, 131)
    second.text(35, 188, "담당자 정보")
    second.text(35, 245, "성명")
    second.text(35, 292, "연락처")
    second.text(35, 345, "서명")
    yield "대관_두쪽_담당자구역", [first, second], False

    controls = Scan("심사 기록", size=30)
    controls.grid([30, 188, 470], [94, 148, 202, 256, 310, 364, 418])
    for i, label in enumerate(["성명", "서명", "기관장 서명", "보호자 성명", "담당자 서명", "교수 서명"]):
        controls.text(42, 110+i*54, label)
    controls.text(210, 110, "이미 작성됨")
    yield "역할제외_대조군", [controls], False


def make_forms(folder):
    folder.mkdir(exist_ok=False, parents=True)
    for name, pages, jpeg in examples():
        path = folder / (name + ".pdf")
        expected = []
        with pdf.open() as doc:
            for page in pages:
                expected.extend(page.append(doc, jpeg))
            doc.save(path)
        yield path, expected
