from pathlib import Path
import re, json, html, datetime,sys
def read(n):return Path(n).read_text()
esc=html.escape
base='https://kaligeo.by/blog/'
app='https://app.kaligeo.by/'
preview=len(sys.argv)==1
today=datetime.date.today().isoformat()
cutoff='2099-12-31' if preview else sys.argv[1]
assert not preview and cutoff in ['2026-12-23','2026-12-29','2027-01-05','2027-01-12','2027-01-19','2027-01-26','2027-02-02']
out=Path('preview/blog' if preview else 'release/'+cutoff+'/blog')
out.mkdir(parents=True,exist_ok=True)
css=read('base.css')+read('extra.css')
nav=read('nav').replace('href="/"','href="https://kaligeo.by/"').replace('href="/blog/"','href="https://kaligeo.by/blog/"')
nav=nav.replace('href="index.html"','href="https://kaligeo.by/blog/"')
foot=read('foot').replace('href="/"','href="https://kaligeo.by/"').replace('href="/blog/"','href="https://kaligeo.by/blog/"').replace('© 2026','© 2026–2027' if not preview and cutoff>'2026-12-31' else '© 2026')
def date(d):
 y,m,day=d.split('-')
 return str(int(day))+' '+['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'][int(m)-1]+' '+y
items=[
('geo-belarus','2026-12-29','Локальный бизнес','GEO в Беларуси — как продвигать местный бизнес в ИИ','Как описать цену в BYN, доставку и районы обслуживания, чтобы клиент мог выбрать компанию. Пример аренды проектора в Минске.','service-page','kak-popast-v-ai'),
('geo-kpi','2027-01-05','Аналитика','Как измерить эффективность GEO — пример отчёта','Какие показатели включить в отчёт для руководителя и как проверить связь с заявками. Пример таблицы для мастерской в Минске.','visibility-six-months','metodika-geo-audita'),
('sravnenie-neyrosetey','2027-01-12','Аналитика','Как сравнить видимость бренда в разных нейросетях','Как сравнить ответы нескольких ИИ на один запрос и понять, почему в списке оказалась другая компания. План проверки на 27 ответах.','alice-webmaster','pochemu-chatgpt-ne-znaet'),
('personalizaciya','2027-01-19','Аналитика','История чата и видимость бренда — контрольный тест','Как отделить эффект предыдущей переписки от самостоятельного упоминания бренда. Три условия проверки и шаблон журнала.','visibility-six-months','metodika-geo-audita'),
('geo-dlya-agentstv','2027-01-26','Для агентств','GEO-аудит для агентств — от брифа до приёмки','Как согласовать объём работ, рассчитать затраты на GEO-аудит и передать клиенту задачу с понятным критерием проверки.','service-page','audit-vs-monitoring'),
('vybor-geo-servisa','2027-02-02','Выбор сервиса','Как выбрать сервис GEO-мониторинга — шкала оценки','Как сравнить две сметы на мониторинг видимости в ИИ. Тестовое задание, шкала из десяти баллов и вопросы перед оплатой.','visibility-six-months','5-voprosov-geo-instrument')]
guides={'alice-webmaster':('Как проверить видимость сайта в ответах Алисы AI','Где смотреть данные в Яндекс Вебмастере и как сопоставить их со своими проверками.'),'visibility-six-months':('Как сравнить видимость бренда в ИИ за полгода','Как читать график по месяцам и отличить рост упоминаний от пропущенных ответов.'),'service-page':('Как подготовить страницу услуги для поиска и ИИ','Пример для сервисного центра. Как показать стоимость диагностики и условия ремонта.')}
old={f[:-5]:(t,d) for f,t,d,_ in json.loads(read('old.json'))}
titles=['Перед покупкой инструмента проверьте, как он хранит ответы, показывает источники и сравнивает периоды.','Когда достаточно одной проверки и в каких случаях стоит повторять вопросы каждый месяц.','Чем оптимизация для ответов ИИ отличается от работы с обычной поисковой выдачей.','Почему позиции сайта в поиске и упоминания бренда в ответах могут различаться.','С чего начать работу над страницами, которые могут стать источниками для ответов.','Архивный разбор производственной компании и изменений на её сайте.','Как разделить прямые вопросы о компании и выбор без подсказки, проверить цитаты и повторить замер.','Три возможные причины, по которым модель пропускает компанию, и порядок проверки.','Как оценивать переходы и заявки, когда ответ на вопрос появляется раньше клика по ссылке.']
cats=['Выбор сервиса','Выбор сервиса','Основы GEO','Основы GEO','Основы GEO','Аналитика','Аналитика','Основы GEO','Аналитика']
cards=[]
for i,(slug,(t,d)) in enumerate(old.items()):cards.append((base+slug+'.html',t,d,cats[i],titles[i],False))
cards.sort(key=lambda c:0 if 'декабря' in c[2] else 1 if 'сентября' in c[2] else 2)
for k,(t,s) in guides.items():cards.insert(1,(app+'guides/'+k,t,'18 декабря 2026','Руководства',s,False))
def head(title,desc,url,ld,article=False):
 title=esc(title+' | KaliGEO')
 return f'''<!doctype html><html lang="ru"><head><meta charset="utf-8"><!-- GEO update: 33/40 — 83% | geo-update-33-of-40-83pct-blog18-2026-12-23 --><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title><meta name="description" content="{esc(desc)}"><meta name="robots" content="{'noindex,nofollow' if preview else 'index,follow,max-image-preview:large'}"><link rel="canonical" href="{url}"><link rel="icon" href="https://kaligeo.by/favicon.svg"><meta property="og:url" content="{url}"><meta property="og:locale" content="ru_BY"><meta property="og:type" content="{'article' if article else 'website'}"><meta property="og:title" content="{title}"><meta property="og:description" content="{esc(desc)}"><meta property="og:image" content="https://kaligeo.by/og-image.png"><meta name="twitter:card" content="summary_large_image"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;display=swap"><style>{css}</style><script type="application/ld+json">{json.dumps({'@context':'https://schema.org','@graph':ld},ensure_ascii=False)}</script></head><body>{nav}'''
def illustration(i):
 marks=['<path d="M170 181Q80 78 170 63Q260 78 170 181Z"/><circle cx="170" cy="106" r="13"/>','<path d="M99 171H241M113 145V123M152 145V89M191 145V107M230 145V65"/>','<path d="M96 82H184V134H133L112 151V134H96Z"/><path d="M202 111H247V164H234V182L212 164H169V151"/>','<path d="M112 92A62 62 0 1 1 109 146M108 62V98H144M170 87V123L198 137"/>','<rect x="104" y="88" width="132" height="88" rx="10"/><path d="M147 86V66H193V86M104 120H236M170 115V134"/>','<path d="M103 80L114 91L134 65M103 126L114 137L134 111M103 172L114 183L134 157M159 82H234M159 127H234M159 171H213"/>'][i]
 return f'''<svg class="illustration" aria-hidden="true" viewBox="0 0 340 248"><circle cx="175" cy="125" r="117" fill="#facb48"/><g transform="rotate(-7 170 125)"><rect x="55" y="31" width="238" height="184" rx="26" fill="#111318"/><g fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">{marks}</g></g><circle cx="270" cy="183" r="36" fill="#fff" stroke="#111318" stroke-width="6"/><path d="M254 184L266 196L286 171" fill="none" stroke="#111318" stroke-width="8" stroke-linecap="round"/><path d="M54 1Q58 35 90 38Q58 42 54 74Q50 42 18 38Q50 34 54 1" fill="#111318"/></svg>'''
def render(text):
 parts=[];toc=[];listing=''
 def close():
  nonlocal listing
  if listing:parts.append('</table></div>' if listing=='table' else '</'+listing+'>');listing=''
 for line in text.splitlines():
  if not line:close();continue
  if line.startswith('|'):
   if not listing:listing='table';parts.append('<div class="tablebox" tabindex="0" role="region" aria-label="Сравнительная таблица"><table>');cell='th'
   if '---' not in line:
    parts.append('<tr>'+''.join(f'<{cell}>{esc(x.strip())}</{cell}>' for x in line.strip('|').split('|'))+'</tr>');cell='td'
   continue
  if line.startswith('## '):
   anchor='part-'+str(len(toc)+1);title=esc(line[3:]);toc.append(f'<a href="#{anchor}">{title}</a>');parts.append(f'<h2 id="{anchor}">{title}</h2>');continue
  if re.match(r'^(-|\d+\.) ',line):
   if not listing:listing='ul' if line[0]=='-' else 'ol';parts.append('<'+listing+'>')
   parts.append('<li>'+esc(line.split(' ',1)[1])+'</li>');continue
  tag='blockquote' if line.startswith('> ') else 'p'
  t=re.sub(r'\[([^]]+)\]\((https://[^)]+)\)',r'<a href="\2">\1</a>',esc(line.removeprefix('> ')))
  parts.append(f'<{tag}>{t}</{tag}>')
 close()
 return ''.join(parts),''.join(toc)
org={'@type':'Organization','name':'KaliGEO','url':'https://kaligeo.by/'}
for i,(slug,day,cat,short,desc,guide,related) in enumerate(items):
 if day>cutoff:continue
 f=slug+'.html';url=base+f;title,body=read('texts/'+slug+'.md')[2:].split('\n',1)
 dt=('План · ' if preview else '')+date(day)
 cards.insert(0,(url,title,dt,cat,desc,True))
 article,toc=render(body)
 meta={'@type':'BlogPosting','headline':title,'description':desc,'inLanguage':'ru','author':org,'publisher':org,'url':url,'mainEntityOfPage':url,'image':'https://kaligeo.by/og-image.png','articleSection':cat}
 if not preview:meta['datePublished']=day
 crumb={'@type':'BreadcrumbList','itemListElement':[{'@type':'ListItem','position':i+1,'name':n,'item':v} for i,(n,v) in enumerate([('KaliGEO',org['url']),('Блог',base),(title,url)])]}
 page=head(short,desc,url,[meta,crumb],True)
 action=['Посмотрите, какие условия видит поисковый робот','Откройте пример отчёта с ответами и источниками','Посмотрите, как сравнивать ответы моделей','Проверьте, как устроена выборка вопросов','Покажите клиенту пример результата','Оцените отчёт по своей шкале'][i]
 target=app+('tools/domain-check' if i==0 else 'report/demo')
 button='Проверить сайт бесплатно →' if i==0 else 'Посмотреть пример отчёта →'
 page+=f'''<main class="shell"><header class="hero"><div><div><a class="crumb" href="https://kaligeo.by/blog/">← Все материалы</a></div><div class="tag">{cat} · {max(3,round(len(body.split())/150))} мин</div><h1>{esc(title)}</h1><p class="meta">KaliGEO · {dt}</p></div>{illustration(i)}</header><div class="grid"><article class="story">{article}<section class="resources" aria-label="По теме"><div class="code">По теме</div><a href="{app}guides/{guide}"><span>{guides[guide][0]}<small>Руководство KaliGEO</small></span></a><a href="{base}{related}.html"><span>{esc(old[related][0])}<small>Из блога</small></span></a></section><div class="cta-box"><h3>{action}</h3><a class="btn" href="{target}">{button}</a></div></article><nav class="toc" aria-label="Содержание"><div class="code">В этой статье</div>{toc}<a class="back" href="https://kaligeo.by/blog/">← Все материалы</a></nav></div></main>'''
 if i==1:page=page.replace('href="https://kaligeo.by/blog/metodika-geo-audita.html">методику GEO-аудита</a>','методику GEO-аудита').replace('<a методику GEO-аудита','методику GEO-аудита')
 (out/f).write_text(page+foot+'</body></html>'+chr(10))
def href(link,new):return link.split('/')[-1] if new else link
def card(c):
 link,t,d,cat,s,new=c
 return f'''<a data-category="{cat}" class="tile {'guide' if cat=='Руководства' else ''}" href="{href(link,new)}"><div class="tag">{cat}</div><h2>{esc(t)}</h2><p>{esc(s)}</p><div class="end">{d}<b aria-hidden="true">{'↗' if link.startswith(app) else '→'}</b></div></a>'''
# Keep the latest editorial feature first, then alternate subjects.
if preview:cards.insert(0,cards.pop(5))
link,t,d,cat,s,new=cards[0]
ld={'@type':'CollectionPage','name':'Блог KaliGEO','url':base,'inLanguage':'ru','mainEntity':{'@type':'ItemList','numberOfItems':len(cards),'itemListElement':[{'@type':'ListItem','position':j+1,'url':r[0],'name':r[1]} for j,r in enumerate(cards)]}}
page=head('Блог о GEO, SEO и видимости бренда в нейросетях','Как проверить упоминания бренда в ответах ИИ, сравнить источники и улучшить страницы сайта. Статьи и практические руководства KaliGEO.',base,[ld])
filters=''.join(f'<button type="button" aria-pressed="{str(v=="Все").lower()}">{v}</button>' for v in ['Все','Основы GEO','Локальный бизнес','Аналитика','Выбор сервиса','Для агентств','Руководства'] if v=='Все' or any(c[3]==v for c in cards))
icon=next((i for i,it in enumerate(items) if link==base+it[0]+'.html'),1)
page+=f'''<main class="shell shelf"><div class="lead"><h1>Блог KaliGEO</h1><p>{'Предпросмотр · 6 новых статей и 3 руководства' if preview else 'Практика GEO и поискового продвижения'}</p></div>
<a class="feature" data-category="{cat}" href="{href(link,new)}"><div><div class="tag">{cat} · {d}</div><h2>{esc(t)}</h2><p>{esc(s)}</p><span class="btn">Читать статью →</span></div>{illustration(icon)}</a>
<div class="filters" role="group" aria-label="Фильтр по темам">{filters}<output aria-live="polite">{len(cards)} из {len(cards)}</output></div><div class="tiles">{''.join(map(card,cards[1:]))}</div></main>'''
page+='''<script>
const buttons=document.querySelectorAll('.filters button'),cards=document.querySelectorAll('[data-category]');
function filter(button){
 buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
 let count=0;
 cards.forEach(c=>{c.hidden=button!==buttons[0]&&c.dataset.category!==button.textContent;if(!c.hidden)count++});
 document.querySelector('output').textContent=count+' из '+cards.length
}
buttons.forEach(b=>b.onclick=()=>filter(b))
</script>'''
(out/'index.html').write_text(page+foot+'</body></html>'+chr(10))
if not preview:
 xml=read('original.xml').replace('blog/</loc><lastmod>2026-12-22','blog/</loc><lastmod>'+cutoff)
 extra=''.join('<url><loc>'+base+slug+'.html</loc><lastmod>'+day+'</lastmod></url>\n' for slug,day,*_ in items if day<=cutoff)
 (out.parent/'sitemap.xml').write_text(xml.replace('</urlset>',extra+'</urlset>'))
print(out,len(cards))
