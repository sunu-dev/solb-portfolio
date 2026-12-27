#!/usr/bin/env python3
"""제목 글꼴(Sunflower Bold 부분 파일)에 '새'와 '첫'을 더한다.

원본 Sunflower-Bold.ttf가 없을 때만 쓴다. 이미 들어 있는 글자의 자음·모음을 그대로 가져오고, 모양이 맞는 ㅅ이 없는 두 자리만
같은 굵기(118)와 같은 끝 모양으로 그린다. 글꼴 사용 허가(OFL 1.1)는 고쳐 쓰는 것을 허용한다.
원본으로 scripts/subset-title-font.mjs를 다시 돌리면 진짜 글자로 바뀐다.

    /opt/homebrew/bin/python3.13 scripts/compose-title-glyphs.py [넣을 파일] [쓸 파일]
"""
import math
import sys
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

DEFAULT = 'public/fonts/brand/joobi-title-sunflower-bold.woff'
source, target = (sys.argv[1:] + [DEFAULT, DEFAULT])[:2] if len(sys.argv) > 1 else (DEFAULT, DEFAULT)
font = TTFont(source)
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
STROKE = 118


def contours(char):
    """글자 하나를 획(닫힌 선)으로 나눈다."""
    pen = DecomposingRecordingPen(glyphs)
    glyphs[cmap[ord(char)]].draw(pen)
    parts, part = [], []
    for op, args in pen.value:
        part.append((op, args))
        if op == 'closePath':
            parts.append(part)
            part = []
    return parts


def box(part):
    points = [p for _, args in part for p in args if p]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def siot(center, half, top, foot):
    """ㅅ. 두 다리의 굵기가 같고 발끝은 다리와 직각으로 잘린다."""
    length = math.hypot(half, top - foot)
    dx, dy = half / length, (top - foot) / length
    in_x, in_y = STROKE * dy, STROKE * dx
    points = [(center + half, foot), (center, top), (center - half, foot), (center - half + in_x, foot - in_y), (center, top - STROKE / dx), (center + half - in_x, foot - in_y)]
    points = [(round(x), round(y)) for x, y in points]
    return [('moveTo', (points[0],)), *(('lineTo', (p,)) for p in points[1:]), ('closePath', ())]


def leftmost(char):
    return min(contours(char), key=lambda part: box(part)[0])


def stem(char):
    """세로 모음. 가장 높이 뻗은 획."""
    return max(contours(char), key=lambda part: box(part)[3] - box(part)[1])


COMPOSED = {
    # ㅅ은 '챙'의 ㅊ과 같은 폭에 놓고, ㅐ는 '대'의 것을 쓴다.
    '새': [siot(260, 191, 803, 366), stem('대')],
    # ㅊ은 '침', ㅓ는 '턴'의 것이고 받침 ㅅ은 '늦'의 ㅈ만큼 벌린다.
    '첫': [leftmost('침'), stem('턴'), siot(509, 256, 226, -120)],
}

for char, parts in COMPOSED.items():
    if ord(char) in cmap:
        print(f'{char}: 이미 있어 그대로 둔다')
        continue
    pen = TTGlyphPen(None)
    for part in parts:
        for op, args in part:
            getattr(pen, op)(*args)
    name = f'uni{ord(char):04X}'
    font.setGlyphOrder([*font.getGlyphOrder(), name])
    font['glyf'][name] = pen.glyph()
    font['glyf'][name].recalcBounds(font['glyf'])
    font['hmtx'][name] = (900, font['glyf'][name].xMin)
    for table in font['cmap'].tables:
        if table.isUnicode():
            table.cmap[ord(char)] = name
    print(f'{char}: {name} {box([item for part in parts for item in part])}')

font.flavor = 'woff'
font.save(target)
print(target, len(font.getGlyphOrder()), 'glyphs')
