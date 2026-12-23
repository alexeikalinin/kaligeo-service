from pathlib import Path
import tempfile,subprocess,os,shutil,json,hashlib,xml.etree.ElementTree as ET
shell=Path('batch/kaligeo-blog18.sh').read_text()
manifest=json.load(open('schedule.json'))
with tempfile.TemporaryDirectory() as temp:
 home=Path(temp);root=home/'www/kaligeo.by';(root/'blog').mkdir(parents=True)
 for f in ('blog/index.html','sitemap.xml'):shutil.copyfile(Path('live-before')/Path(f).name,root/f)
 def check(when,code=0):
  script=home/'test.sh';script.write_text(shell.replace('now=$(date +%Y%m%d%H)','now='+when.replace('-','')))
  r=subprocess.run(['/bin/sh',str(script)],env={**os.environ,'HOME':temp})
  assert r.returncode==code,(when,(home/'kaligeo-blog18-state/history.log').read_text()[-250:])
 for i,(day,entries) in enumerate(manifest.items()):
  check(day+'08')
  assert len(list((root/'blog').glob('*.html')))==max(i,1)
  if i==1:
   p=root/'blog/index.html';before=p.read_bytes();p.write_bytes(before+b'edit')
   check(day+'09',5);assert len(list((root/'blog').glob('*.html')))==1;p.write_bytes(before)
  check(day+'09');check(day+'10')
  for f,sha in entries.items():assert hashlib.sha256((root/f).read_bytes()).hexdigest()==sha
  assert (root/'blog/index.html').read_text().count('data-category="')==12+i
  assert len([p for p in ET.parse(root/'sitemap.xml').findall('.//{*}loc') if '/blog/' in p.text and '.html' in p.text])==9+i
 print('7 releases verified, safe re-run + conflict protection')
