"""Check six measured PowerPoint exports against private decision briefs, including notes.
Usage: python3 scripts/experiment/check-decks.py DATA_DIR REPORT_DIR
"""
from pathlib import Path
import json, re, sys, zipfile
import xml.etree.ElementTree as ET

def compact(value):
    return re.sub(r'\s+', '', value).casefold()

for tier in ('BASIC','STANDARD','ADVANCED','MONITOR_START','MONITOR_PRO','MONITOR_AGENT'):
    brief = json.loads((Path(sys.argv[1]) / ('brief32-'+tier+'.json')).read_text())
    path, = list(Path(sys.argv[2]).glob('KaliGEO-'+tier+'*.pptx'))
    with zipfile.ZipFile(path) as archive:
        def parts(folder):
            for name in archive.namelist():
                if re.fullmatch('ppt/'+folder+'s/'+folder+r'\d+\.xml', name):
                    yield compact(''.join(n.text or '' for n in ET.fromstring(archive.read(name)).findall('.//{*}t')))
        slides = list(parts('slide'))
        notes = list(parts('notesSlide'))
        for section in brief['sections']:
            for line in section['lines']:
                if not any(compact(line) in page for page in slides + notes):
                    raise ValueError(f"{tier}: missing text in {section['id']}")
                if section['id']=='competitors' and len(section['lines'])==1 and not brief.get('rivals'):
                    if not any(compact(line) in slide for slide in slides):
                        raise ValueError(f'{tier}: missing visible ranking limitation')
        print(tier,len(slides),'slides checked')
