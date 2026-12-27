#!/usr/bin/env python3
"""새해 첫 장(/new-year)의 손글씨 글꼴을 만든다. Single Day(OFL 1.1)를 웹에서 받기 가벼운 WOFF2로 다시 묶은 것이다.

한글 11,172자가 모두 들어 있어 무엇을 적어도 한 글씨체로 보인다. 화면은 종목을 고른 뒤에야 이 파일을 받는다(hand.module.css).
    /opt/homebrew/bin/python3.13 scripts/build-hand-font.py
"""
import subprocess
import sys
import types

# fontTools는 WOFF2를 쓸 때 brotli 모듈을 찾는다. 따로 설치하지 않고 Node에 들어 있는 것을 쓴다.
NODE = "const z=require('zlib'),c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>process.stdout.write(z.brotliCompressSync(Buffer.concat(c),{params:{[z.constants.BROTLI_PARAM_MODE]:z.constants.BROTLI_MODE_FONT,[z.constants.BROTLI_PARAM_QUALITY]:11,[z.constants.BROTLI_PARAM_LGWIN]:22}})))"
brotli = types.ModuleType('brotli')
brotli.MODE_FONT = 2
brotli.compress = lambda data, mode=2, **_: subprocess.run(['node', '-e', NODE], input=data, stdout=subprocess.PIPE, check=True).stdout
brotli.decompress = lambda data: subprocess.run(['node', '-e', "const z=require('zlib'),c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>process.stdout.write(z.brotliDecompressSync(Buffer.concat(c))))"], input=data, stdout=subprocess.PIPE, check=True).stdout
brotli.error = Exception
sys.modules['brotli'] = brotli

from fontTools import subset  # noqa: E402
from fontTools.ttLib import TTFont  # noqa: E402

SOURCE, TARGET = 'public/fonts/brand/joobi-single-day-regular.ttf', 'src/fonts/hand/joobi-hand.woff2'
NAME = 'Joobi Hand'

font = TTFont(SOURCE)
wanted = [*range(0x20, 0x7F), *range(0xA0, 0x100), *range(0x2010, 0x2027), 0x20A9, 0x2192, *range(0x3001, 0x3019), *range(0x3131, 0x318F), *range(0xAC00, 0xD7A4)]
options = subset.Options(flavor='woff2', hinting=False, desubroutinize=True, name_IDs=['*'], notdef_outline=True, layout_features=['*'])
cutter = subset.Subsetter(options)
cutter.populate(unicodes=wanted)
cutter.subset(font)
for record in list(font['name'].names):
    if record.nameID in (1, 3, 4, 16):
        record.string = NAME
    elif record.nameID == 6:
        record.string = NAME.replace(' ', '')
font.flavor = 'woff2'
font.save(TARGET)
check = TTFont(TARGET)
hangul = sum(1 for code in check.getBestCmap() if 0xAC00 <= code <= 0xD7A3)
print(TARGET, len(open(TARGET, 'rb').read()), 'bytes,', hangul, 'syllables,', check['name'].getDebugName(4), check['hhea'].ascent, check['hhea'].descent, check['head'].unitsPerEm)
