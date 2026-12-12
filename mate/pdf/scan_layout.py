"""Local scan processing in displayed page coordinates. Never read the file name."""
from functools import lru_cache
import math
import os
import json
from pathlib import Path
import re
import subprocess
import tempfile

from PIL import Image, ImageOps, ImageDraw, ImageFont, ImageChops
import pymupdf as pdf


def rules(mask, minimum):
    """Find long runs of ink. Merge the two edges of a thick printed rule."""
    run = re.compile(b"\xff{%d,}" % minimum)
    width = mask.width
    data = mask.tobytes()
    found = []
    for y in range(mask.height):
        for match in run.finditer(data[y*width:(y+1)*width]):
            start, end = match.span()
            previous = next((r for r in reversed(found[-16:])
                             if r[0] == y-1 and abs(r[1]-start) < 6 and abs(r[2]-end) < 6), None)
            if previous:
                previous[0] = y
            else:
                found.append([y, start, end])
    return found


def spans(counts, gap):
    start = last = None
    for pos, present in enumerate(counts):
        if not present:
            continue
        if last is not None and pos - last > gap:
            yield start, last + 1
            start = None
        if start is None:
            start = pos
        last = pos
    if start is not None:
        yield start, last + 1


def label_blocks(ink):
    """Join nearby syllables, keeping distant columns separate."""
    for top, bottom in spans(ink.getprojection()[1], 4):
        h = bottom - top
        if not 8 <= h <= 110:
            continue
        row = ink.crop((0, top, ink.width, bottom))
        for left, right in spans(row.getprojection()[0], max(5, int(.85*h))):
            box = row.crop((left, 0, right, h)).getbbox()
            if not box:
                continue
            x0, y0, x1, y1 = box
            if x1 - x0 >= 6 and y1 - y0 >= 7:
                yield (left+x0, top+y0, left+x1, top+y1)


def engine(image, tool):
    with tempfile.TemporaryDirectory(prefix="MateOCR-") as folder:
        path = Path(folder) / "scan.png"
        image.convert("RGB").save(path)
        try:
            proc = subprocess.run([str(tool), str(path)], capture_output=True, timeout=35,
                                  creationflags=subprocess.CREATE_NO_WINDOW)
        except subprocess.TimeoutExpired as error:
            raise TimeoutError("Windows OCR 응답이 지연됐어요.") from error
        if proc.returncode:
            raise ValueError("Windows OCR 언어 팩 또는 실행 권한을 확인하세요. 수동 작성은 가능해요.")
        return json.loads(proc.stdout.decode("utf-8-sig"))


def deskew(gray):
    # Rotate only an analysis bitmap. Maximize the length of uninterrupted rules.
    sample=gray.copy()
    sample.thumbnail((840,840))
    def score(angle):
        im=sample.rotate(angle,fillcolor=255) if angle else sample
        rows=rules(im.point(lambda v:255 if v<187 else 0),max(36,int(im.width*.09)))
        return sum((b-a)**2 for _,a,b in rows)
    base=score(0)
    if base>sample.width**2*2:return 0.
    scores=[(score(t/4),t/4) for t in range(-12,13)]
    best,a=max(scores,key=lambda v:v[0])
    return a if best>max(base*1.6,sample.width**2*.32) else 0.

def scan_style(layout,box,label,rotation):
    # This is a local similarity estimate of printed text, never font identification.
    ink=layout.ink.crop(box)
    mask=compact(ink)
    samples=[]
    for fn,face in [("malgun.ttf","맑은 고딕"),("malgunbd.ttf","맑은 고딕"),("batang.ttc","바탕"),("gulim.ttc","굴림")]:
        try:font=ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts"/fn),36)
        except OSError:continue
        tile=Image.new("L",(560,70))
        ImageDraw.Draw(tile).text((2,2),label,font=font,fill=255)
        bounds=tile.getbbox()
        if not bounds:continue
        distance=ImageChops.difference(mask,compact(tile.crop(bounds)))
        samples.append((sum(i*n for i,n in enumerate(distance.histogram())),face,fn,bounds[3]-bounds[1]))
    _,face,fn,height=min(samples) if samples else (0,"맑은 고딕","",32)
    size=round(ink.height/layout.scale*36/height,1)
    shade=min(90,layout.original_gray.crop(box).getextrema()[0])
    return dict(face=face,size=max(7,min(18,size)),bold=False,printWeight="굵게" if "bd" in fn else "보통",
                color="#" + ("%02x"%shade)*3,skew=layout.angle,direction=rotation,scale=layout.scale)

class Layout:
    def __init__(self, page):
        self.scale = min(2, 2400 / max(page.rect.width, page.rect.height))
        pix = page.get_pixmap(matrix=pdf.Matrix(self.scale, self.scale), colorspace=pdf.csGRAY)
        self.original_gray=Image.frombytes("L",(pix.width,pix.height),pix.samples)
        self.angle=deskew(self.original_gray)
        if self.angle:
            self.original_gray=self.original_gray.rotate(self.angle,resample=Image.Resampling.BICUBIC,fillcolor=255)
        gray=ImageOps.autocontrast(self.original_gray)
        self.ink = gray.point(lambda p: 255 if p < 152 else 0)
        # Double resampling makes a thin rule much lighter than the lettering.
        # Recover the grid separately so the OCR mask does not absorb background noise.
        def grid(mask):
            self.horizontal=rules(mask,max(42,round(34*self.scale)))
            self.vertical=rules(mask.transpose(Image.Transpose.TRANSPOSE),max(35,round(19*self.scale)))
            return list(self.table_cells()),self.horizontal,self.vertical
        options=[grid(self.ink)]
        if self.angle or (self.horizontal and not options[0][0]):
            options.extend(grid(gray.point(lambda v:255 if v<level else 0)) for level in (172,190))
        _,self.horizontal,self.vertical=max(options,key=lambda candidate:(
            sum(r.width>30 and r.height>13 for r in candidate[0]),-len(candidate[1])-len(candidate[2])))
        pen = ImageDraw.Draw(self.ink)
        for y, a, b in self.horizontal:
            pen.rectangle((a-1, y-3, b+1, y+1), fill=0)
        for x, a, b in self.vertical:
            pen.rectangle((x-3, a-1, x+1, b+1), fill=0)
        self.blocks = list(label_blocks(self.ink))
        self.gray = gray
        self.cells = list(self.table_cells())

    def table_cells(self):
        # Use only printed boundaries spanning a complete cell.
        if len(self.horizontal) > 450 or len(self.vertical) > 450:
            return
        for i, (top, a, b) in enumerate(self.horizontal):
            bottom = next((y for y, l, r in self.horizontal[i+1:]
                           if y > top+8 and l <= a+3 and r >= b-3), None)
            if bottom is None:
                continue
            xs = [x for x, start, end in self.vertical
                  if a-3 <= x <= b+3 and start <= top+3 and end >= bottom-3]
            for left, right in zip(xs, xs[1:]):
                if right - left > 16:
                    yield pdf.Rect(left, top, right, bottom)

    def blank(self, cell):
        box = tuple(round(v) for v in cell + (4, 4, -4, -4))
        return self.ink.crop(box).getbbox() is None

    def target(self, label):
        """Locate a blank right-hand value cell, a column entry or a free line."""
        center = (label.tl + label.br) / 2
        cell = next((c for c in self.cells if c.contains(center)), None)
        if cell is not None:
            right = next((c for c in self.cells if c.x0 == cell.x1 and c.y0 < center.y < c.y1), None)
            below = next((c for c in self.cells if c.y0 == cell.y1 and c.x0 < center.x < c.x1), None)
            if right and self.blank(right):
                return right + (5, 5, -5, -5)
            row = [c for c in self.cells if c.y0 == cell.y0]
            if below and self.blank(below) and len(row) > 1 and all(not self.blank(c) for c in row):
                return below + (5, 5, -5, -5)
            return None

        unit = self.scale
        lines = [(y, a, b) for y, a, b in self.horizontal
                 if label.y0 <= y <= label.y1+15*unit and label.x1-2*unit <= a <= label.x1+125*unit]
        if lines:
            y, a, b = min(lines, key=lambda line: line[1])
            rect = pdf.Rect(a+2, min(label.y0-2, y-20*unit), b-2, y-4)
        else:
            stop = min([x for x, y, _, end in self.blocks if x > label.x1 and y < label.y1 and end > label.y0]
                       + [self.ink.width-8*unit, label.x1+160*unit])
            if stop - label.x1 < 36*unit:
                return None
            rect = pdf.Rect(label.x1+4*unit, label.y0-2*unit, stop-2*unit, label.y1+5*unit)
        return rect if rect.width > 12 and rect.height > 12 and self.blank(rect) else None

    def read(self, tool):
        """OCR the full page, then re-read the printed labels at two text sizes."""
        image = self.gray.resize((max(1, round(self.gray.width*.75)), max(1, round(self.gray.height*.75))),
                                 Image.Resampling.LANCZOS)
        alternatives = [[] for _ in self.blocks]
        grouped = [[] for _ in self.blocks]
        for word in engine(image, tool):
            x = (word["x"]+word["w"]/2) * self.gray.width/image.width
            y = (word["y"]+word["h"]/2) * self.gray.height/image.height
            for index, (a, top, b, bottom) in enumerate(self.blocks):
                if a-3 <= x <= b+3 and top-3 <= y <= bottom+3:
                    grouped[index].append((x, word["text"]))
                    break
        for index, words in enumerate(grouped):
            if words:
                alternatives[index].append(" ".join(t for x,t in sorted(words)))

        self.read_crops(tool, alternatives)
        return alternatives

    def read_crops(self, tool, alternatives):
        # Keep the OCR bitmap within 1760 x 2400 and map each reading
        # back to its original region, including gaps between syllables.
        slots = []
        for index, box in enumerate(self.blocks):
            left, top, right, bottom = box
            if (right-left) > 14*(bottom-top):
                continue
            for height in (19, 31):
                width = round((right-left)*height/(bottom-top))
                if 6 <= width <= 398:
                    slots.append((index, width, height))
            if len(slots) >= 159:
                break
        if not slots:
            return
        tile = Image.new("L", (1760, max(180, ((len(slots)+3)//4)*60)), 255)
        for pos, (index, width, height) in enumerate(slots):
            x, y = pos % 4 * 440 + 14, pos // 4 * 60 + 14
            cropped = self.gray.crop(self.blocks[index])
            tile.paste(cropped.resize((width, height), Image.Resampling.LANCZOS), (x, y))
        readings = [[] for slot in slots]
        for word in engine(tile, tool):
            pos = int((word["y"]+word["h"]/2)//60)*4 + int(word["x"]//440)
            if 0 <= pos < len(slots):
                readings[pos].append((word["x"], word["text"]))
        for (index, _, _), words in zip(slots, readings):
            if words:
                alternatives[index].append(" ".join(t for x,t in sorted(words)))


def compact(mask):
    """Normalize stroke boundaries and tracking before comparing short printed labels."""
    columns = mask.getprojection()[0]
    pieces = [mask.crop((start, 0, end, mask.height)) for start, end in spans(columns, 1)]
    result = Image.new("L", (sum(p.width for p in pieces), mask.height))
    offset = 0
    for piece in pieces:
        result.paste(piece, (offset, 0))
        offset += piece.width
    return result.resize((72, 22), Image.Resampling.BILINEAR)


@lru_cache(maxsize=1)
def printed_references(names):
    labels = []
    for filename in ("malgun.ttf", "malgunbd.ttf", "gulim.ttc", "batang.ttc"):
        try:
            font = ImageFont.truetype(str(Path(os.environ["WINDIR"]) / "Fonts" / filename), 32)
        except OSError:
            continue
        for name in names:
            image = Image.new("L", (256, 64))
            ImageDraw.Draw(image).text((0, 0), name, font=font, fill=255)
            if image.getbbox():
                labels.append((name, compact(image.crop(image.getbbox()))))
    return labels


def printed_label(mask, names):
    """Conservative fallback for short, unrecognized Korean print. Never infer a signature."""
    aspect = mask.width / mask.height
    if not 1.25 < aspect < 7.5 or mask.getbbox() is None:
        return None
    sample = compact(mask)
    distances = {}
    for name, reference in printed_references(names):
        if not .76*len(name) < aspect < 1.65*len(name):
            continue
        diff = ImageChops.difference(reference, sample)
        distance = sum(i*n for i,n in enumerate(diff.histogram())) / (255*sample.width*sample.height)
        distances[name] = min(distance, distances.get(name, 1))
    if not distances:
        return None
    best, *rest = sorted(distances, key=distances.get)
    if distances[best] < .12 and (not rest or distances[rest[0]]-distances[best] > .04):
        return best
    return None
