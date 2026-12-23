from pathlib import Path
Path("batch").mkdir(exist_ok=True)
import hashlib,datetime,subprocess,sys,json
dates=['2026-12-23']+[(datetime.date(2026,12,29)+datetime.timedelta(days=7*i)).isoformat() for i in range(6)]
sha=lambda file:hashlib.sha256(file.read_bytes()).hexdigest()
shell="""#!/bin/sh
# GEO update: 33/40 — 83% | geo-update-33-of-40-83pct-blog18-2026-12-23
set -eu
umask 077
export TZ=Europe/Minsk
cd "$HOME"
site="$HOME/www/kaligeo.by"
test -f "$site/blog/index.html" && test -f "$site/sitemap.xml" || exit 2
state="$HOME/kaligeo-blog18-state"
mkdir -p "$state"
test ! -e "$state/complete" || exit 0
exec >>"$state/history.log" 2>&1
now=$(date +%Y%m%d%H)
echo "$now checking blog"
mkdir "$state/locked" || exit 3
tmp=
trap 'if test -n "$tmp"; then rm -f "$tmp"; fi; rmdir "$state/locked"' EXIT
hash() { sha256sum "$1" | cut -d' ' -f1; }
verify() {
  path="$site/$1"
  test ! -L "$path" || exit 4
  actual=missing
  if test -f "$path"; then actual=$(hash "$path"); fi
  if test "$actual" != "$2" && test "$actual" != "$3"; then echo "$1 changed independently"; exit 5; fi
}
publish() {
  verify "$1" "$2" "$3"
  test "$actual" != "$3" || return 0
  tmp=$(mktemp "$path.stage.XXXXXX")
  cat >"$tmp"
  test "$(hash "$tmp")" = "$3" || exit 6
  chmod 644 "$tmp"
  mv -f "$tmp" "$path"
  tmp=
}
"""
prev=Path('live-before')
manifest={}
for i,day in enumerate(dates):
 subprocess.run([sys.executable,'batch-build.py',day],check=True)
 root=Path('release')/day
 known=set(p.name for p in (prev/'blog').glob('*.html')) if i else set()
 new=[p for p in (root/'blog').glob('*.html') if p.name!='index.html' and p.name not in known]
 assert len(new)==int(i>0)
 pairs=[(p,None) for p in new]+[(root/'blog/index.html',prev/('blog/index.html' if i else 'index.html')),(root/'sitemap.xml',prev/'sitemap.xml')]
 shell+=f'if test "$now" -ge {day.replace("-","")}09 && test ! -f "$state/{day}"; then\n'
 cmd=[]
 manifest[day]={}
 for file,old in pairs:
  path=file.relative_to(root).as_posix()
  assert 'noindex' not in file.read_text() and 'Предпросмотр' not in file.read_text()
  args=f'{path} {sha(old) if old else "missing"} {sha(file)}'
  manifest[day][path]=sha(file)
  shell+='verify '+args+'\n'
  body=file.read_text()
  if not body.endswith('\n'):body+='\n'
  cmd.append((args,body))
 for args,body in cmd:
  shell+="publish "+args+" <<'KALIGEO_END'\n"+body+"KALIGEO_END\n"
 shell+=f'touch "$state/{day}"\necho "done {day}"\nfi\n'
 prev=root
shell+='if test -f "$state/2027-02-02"; then touch "$state/complete"; fi\n'
Path('batch/kaligeo-blog18.sh').write_text(shell)
Path('schedule.json').write_text(json.dumps(manifest,indent=2))
