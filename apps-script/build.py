"""Builds apps-script/draft-sheet.gs from draft-sheet.src.gs and js/rules.js.

Run it from anywhere after changing either file:  python apps-script/build.py
"""
from pathlib import Path

here = Path(__file__).resolve().parent
source = (here / 'draft-sheet.src.gs').read_text(encoding='utf-8')
rules = (here.parent / 'js' / 'rules.js').read_text(encoding='utf-8')
rules = rules.replace("'use strict';\n", '', 1)   # only allowed at the top of a file
(here / 'draft-sheet.gs').write_text(source.rstrip('\n') + '\n\n' + rules, encoding='utf-8', newline='\n')
print('Wrote', here / 'draft-sheet.gs')
