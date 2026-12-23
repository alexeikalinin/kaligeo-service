"""Publish only aggregate counts for the fixed, private KaliGEO panel."""
import hashlib
import json, sys, re, collections
from pathlib import Path
from urllib.parse import urlsplit
from datetime import datetime, timezone, timedelta

base = Path('.geo-pilot-local/kaligeo-agent-20261223')
dates = ['2026-12-23','2027-01-22','2027-02-22','2027-03-22']
slot = sys.argv[1]
assert slot in dates
folder = base if slot == dates[0] else base / slot
manifest = json.loads((base/'manifest.json').read_text())
assert len(manifest)==2006
brand = re.compile(r'(?<!\w)(kaligeo|калигео)(?!\w)',re.I)
def read(file):
    return json.loads(file.read_text()) if file.exists() else {}
def own(url):
    try:
        h=(urlsplit(url).hostname or '').rstrip('.').lower()
        return h=='kaligeo.by' or h.endswith('.kaligeo.by')
    except ValueError:
        return False

stats = dict(total=0, matched=0, discovery=0, mentions=0, direct=0, named=0,
             search=0, found=0, links=0, stable=0, questions=0)
def digest(url):
    try:
        p=urlsplit(url)
        if p.scheme not in ('http','https') or not p.hostname or p.username or p.password or p.port:
            return None
        host=re.sub(r'^www\.', '', p.hostname.lower().rstrip('.'))
        path=p.path.rstrip('/')
        # Only ignore known tracking parameters. Never store raw sources.
        query='&'.join(x for x in p.query.split('&') if x and not re.match(r'^(utm_[^=]+|gclid|fbclid|yclid)=',x,re.I))
        return hashlib.sha256((host+path+('?' + query if query else '')).encode()).hexdigest()
    except (ValueError,TypeError,AttributeError):
        return None

pages=collections.Counter()
systems = {}
pairs = collections.Counter()
questions = set()
for key,r in manifest.items():
    first = read(base/'answers'/key)
    now = read(folder/'answers'/key)
    if not now.get('response','').strip(): continue
    stats['total']+=1
    model=first['metadata'].get('resolvedModel')
    if not model or model != now['metadata'].get('resolvedModel'): continue
    stats['matched']+=1
    stats['links']+=int(any(own(u) for u in now.get('citations') or []))
    hit=int(bool(brand.search(now['response'])))
    if r['id'].startswith('OPENAI_'):
        stats['search']+=1
        stats['found']+=hit
    elif brand.search(r['q']):
        stats['direct']+=1
        stats['named']+=hit
    else:
        if r['id']=='PERPLEXITY':
            pages.update(set(filter(None,map(digest,now.get('citations') or []))))
        stats['discovery']+=1
        stats['mentions']+=hit
        row=systems.setdefault(r['id'],[0,0])
        row[0]+=hit
        row[1]+=1
        if hit:
            pairs[(r['id'],r['q'])]+=1
            questions.add(r['q'])
stats['questions']=len(questions)
stats['stable']=sum(n>=3 for n in pairs.values())
assert stats['matched'] and stats['total']<=2006
if slot==dates[0]:
    assert [stats[x] for x in ('discovery','mentions','named','search','links')]==[1920,0,80,6,0]
assert own('https://app.kaligeo.by/') and not own('https://hypestat.com/info/kaligeo.by')
data=dict(slot=slot, measured=slot if folder==base else datetime.fromtimestamp(
    min(p.stat().st_mtime for p in (folder/'answers').iterdir() if p.name in manifest),
    timezone(timedelta(hours=3))).date().isoformat(), citationPages=dict(pages), systems=systems, **stats)
print(json.dumps(data))
