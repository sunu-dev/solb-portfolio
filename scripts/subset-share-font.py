#!/usr/bin/env python3
"""Rebuild the font of the link preview images (src/app/share-image).

    python3 scripts/subset-share-font.py

next/og cannot read WOFF2 or a variable font, so this takes the bold weight out of Pretendard and keeps
the 2,350 Hangul syllables of KS X 1001, ASCII and the punctuation the pages use. Needs fontTools and node.
Pretendard is a Reserved Font Name (OFL 1.1), so the changed copy carries another name.
src/__tests__/publicPages.test.tsx fails when a title needs a character the file does not hold.
"""
import subprocess
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'public/fonts/pretendard/PretendardVariable.woff2'
OUTPUT = ROOT / 'src/fonts/share/joobi-share-bold.woff'
NAME = 'Joobi Share Sans'
NODE_UNBROTLI = ('const parts = []; process.stdin.on("data", part => parts.push(part)).on("end", () => '
                 'process.stdout.write(require("zlib").brotliDecompressSync(Buffer.concat(parts))))')


def decompress(data):
    return subprocess.run(['node', '-e', NODE_UNBROTLI], input=data, capture_output=True, check=True).stdout


# fontTools reads WOFF2 through the brotli package. Node already has the same decoder.
stand_in = types.ModuleType('brotli')
stand_in.decompress = decompress
stand_in.error = Exception
sys.modules['brotli'] = stand_in

from fontTools import subset  # noqa: E402
from fontTools.ttLib import TTFont  # noqa: E402
from fontTools.varLib import instancer  # noqa: E402

hangul = ''.join(bytes([row, cell]).decode('euc-kr') for row in range(0xB0, 0xC9) for cell in range(0xA1, 0xFF))
text = hangul + ''.join(map(chr, range(0x20, 0x7F))) + '·…–—‘’“”→×÷±℃₩'

font = TTFont(SOURCE)
font.flavor = None
instancer.instantiateVariableFont(font, {'wght': 700}, inplace=True)
options = subset.Options()
options.hinting = False
options.layout_features = ['kern', 'mark', 'mkmk', 'ccmp']
options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
subsetter = subset.Subsetter(options)
subsetter.populate(text=text)
subsetter.subset(font)

postscript = NAME.replace(' ', '')
for record in list(font['name'].names):
    renamed = {1: NAME, 2: 'Bold', 3: f'{postscript}-Bold', 4: f'{NAME} Bold', 6: f'{postscript}-Bold'}.get(record.nameID)
    if renamed:
        font['name'].setName(renamed, record.nameID, record.platformID, record.platEncID, record.langID)
font.flavor = 'woff'
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
font.save(OUTPUT)
print(f'{OUTPUT.relative_to(ROOT)}: {OUTPUT.stat().st_size} bytes, {len(font.getBestCmap())} characters')
