import {Document,Page,Text,View,StyleSheet,Font} from "@react-pdf/renderer"
import path from "node:path"
import type {BasicClientPresentation} from "../../lib/report/basic-client-presentation"
import {PLATFORM_NAMES} from "../../lib/report/platform-labels"

Font.register({family:"KaliBasic",src:path.join(process.cwd(),"public/fonts/PTSans-Regular.ttf")})
Font.register({family:"KaliBasicBold",src:path.join(process.cwd(),"public/fonts/PTSans-Bold.ttf")})
const s=StyleSheet.create({page:{fontFamily:"KaliBasic",backgroundColor:"#FAFAF7",padding:38,paddingBottom:46,fontSize:10,color:"#0F1115"},title:{fontFamily:"KaliBasicBold",fontSize:23,marginBottom:15},sub:{fontFamily:"KaliBasicBold",fontSize:11,marginBottom:5},p:{lineHeight:1.35,marginBottom:8},box:{padding:11,backgroundColor:"#F0F0E9",borderRadius:7,marginBottom:10},notice:{padding:11,backgroundColor:"#FFF0CC",borderRadius:7,marginBottom:12},small:{fontSize:8,lineHeight:1.35,color:"#515751"},row:{flexDirection:"row",borderBottomWidth:1,borderBottomColor:"#DDDFD5",paddingVertical:7},footer:{position:"absolute",left:38,right:38,bottom:22,fontSize:8,color:"#687064"},metric:{fontFamily:"KaliBasicBold",fontSize:55,marginVertical:14},quote:{fontSize:8.5,lineHeight:1.25,marginTop:4},code:{fontSize:7,color:"#515751",marginTop:3}})
function Footer({a}:{a:BasicClientPresentation}){return <Text fixed style={s.footer} render={({pageNumber,totalPages})=>`KaliGEO · ${a.companyName} · BASIC${a.completionState==="preliminary"?" · ПРЕДВАРИТЕЛЬНЫЙ":""} · ${pageNumber}/${totalPages}`}/>}
const percent=(value:number|null)=>value===null?"N/A":`${value}%`
function evidenceExcerpt(quote:string,name:string){
 const index=quote.toLocaleLowerCase("ru").indexOf(name.toLocaleLowerCase("ru"))
 const start=Math.max(0,index-45),end=Math.min(quote.length,start+180)
 return `${start?"…":""}${quote.slice(start,end)}${end<quote.length?"…":""}`
}
/** Client draft renderer. It never authorizes a completed report or bypasses export gates. */
export function BasicClientPDFDocument({presentation:a}:{presentation:BasicClientPresentation}){
 const date=a.observedAt?new Date(a.observedAt).toLocaleDateString("ru-RU",{timeZone:"Europe/Minsk"}):"Дата не установлена"
 const from=a.observedFrom?new Date(a.observedFrom).toLocaleDateString("ru-RU",{timeZone:"Europe/Minsk"}):date
 const period=from===date?date:`${from} — ${date}`
 const yandex=a.platforms.find(platform=>platform.platform==="YANDEXGPT")
 const yandexComplete=!!yandex&&yandex.eligible===yandex.expected
 const chosenEvidence:BasicClientPresentation["evidence"]=[]
 for(const platform of a.platforms){const entry=a.evidence.find(e=>e.platform===platform.platform);if(entry)chosenEvidence.push(entry)}
 for(const entry of [...a.evidence.filter(e=>e.warnings.length),...a.evidence])if(chosenEvidence.length<8&&!chosenEvidence.some(e=>e.id===entry.id))chosenEvidence.push(entry)
 const needs=[...new Set(a.questions.map(question=>question.need))].map(need=>{const questions=a.questions.filter(question=>question.need===need);return{need,questions:questions.length,mentions:questions.reduce((sum,q)=>sum+q.mentions,0),eligible:questions.reduce((sum,q)=>sum+q.eligible,0),expected:questions.reduce((sum,q)=>sum+q.expected,0)}})
 const readerNotes=[
  "Панель описывает выбранные потребности и географию бизнеса. Это не статистика частотности спроса и не исследование всего рынка.",
  `Период исходных ответов: ${period}. OpenAI/Gemini и Яндекс получены в разные даты. Одновременность замера и независимые временные повторы не заявляются.`,
  "Каждой платформе задан один и тот же набор из 15 вопросов. Общая доля считается по пригодным ответам только при полной панели 45/45; непригодные ответы не превращаются в нулевую видимость.",
  "Названия клиентов и их сайты не добавлялись в вопросы или общую системную инструкцию. Зачёт выполнен по каноническому названию без неподтверждённых вариантов написания.",
  "Это API-ответы без встроенного веб-поиска. Соответствие пользовательским ChatGPT Search, Google AI Overviews или Поиску с Алисой не установлено; цитирование сайта здесь отдельно не измерялось.",
  "Упоминание не равно однозначной рекомендации, положительной оценке или доказательству фактической достоверности ответа. Смешанные названия и другие риски отмечены рядом с выдержками; независимая человеческая оценка точности не проведена.",
  "Три альтернативы выбраны из разобранного списка реально встретившихся имён. Их частоты относятся к этой выборке ответов, а не к доле рынка. Возможные дубли и ребрендинг не объединялись без подтверждения.",
  "Техническая проверка охватывала ограниченный набор страниц. Отсутствие найденного дефекта не доказывает отсутствие проблем на всём сайте, фактическое индексирование или доступ поисковых AI-ботов.",
  "Причины отсутствия упоминаний не установлены одним замером. Адресные действия формируются только при сохранённом доказательстве проблемы; гарантии роста и выдуманные исправления не добавляются.",
  "Одна платформа может отвечать по-разному при повторе. Для динамики нужны сопоставимые вопросы, фактические модели и режимы. Расхождение Gemini требует отдельного разбора до таких сравнений.",
  "BASIC включает разовый замер, сравнение платформ, вопросы, доказательства, альтернативы и полный HTML-журнал. Мониторинг, внедрение и план 30/60/90 в этот тариф не входят.",
 ]
 return <Document title={`KaliGEO BASIC - ${a.companyName}${a.completionState==="preliminary"?" - предварительный":""}`} author="KaliGEO">
  <Page size="A4" style={s.page}>
   <Text style={s.small}>KALIGEO · РАЗОВЫЙ АУДИТ ВИДИМОСТИ В AI-ОТВЕТАХ</Text>
   <Text style={[s.title,{fontSize:35,marginTop:22}]}>{a.companyName}</Text><Text style={s.p}>{a.website}</Text><Text style={s.p}>Период измерения: {period}</Text>
   <View style={s.notice}><Text style={s.sub}>{a.completionState==="preliminary"?"ПРЕДВАРИТЕЛЬНЫЙ BASIC — ИЗМЕРЕНИЕ НЕ ЗАВЕРШЕНО":"BASIC — ЗАВЕРШЁННЫЙ ЗАМЕР"}</Text><Text style={s.p}>{a.summary}</Text></View>
   <Text style={s.metric}>{percent(a.rate)}</Text><Text style={s.sub}>Общая доля ответов с упоминанием</Text>
   <Text style={s.p}>{a.questionCount} вопросов × {a.platformCount} платформы = {a.expectedAnswerCount} ячеек. Получено {a.rawAnswerCount}; пригодно {a.eligibleAnswerCount}. Буквальных упоминаний в пригодных ответах: {a.mentions}.</Text>
   <View style={s.box}><Text style={s.sub}>Что внутри</Text><Text style={s.p}>Сравнение платформ, все вопросы, точные подтверждения, три альтернативы из ответов, доказательные действия и методика. Полные исходные ответы находятся в сопровождающем HTML-журнале.</Text></View>
   <Text style={s.sub}>Главный вывод</Text><Text style={s.p}>{a.findings.find(f=>f.title==="Потребности без упоминаний")?.detail}</Text>
   <Text style={s.small}>Это измерение сохранённых API-ответов. Оно не оценивает качество компании, не показывает долю рынка и не обещает рост видимости или продаж.</Text><Footer a={a}/>
  </Page>
  <Page size="A4" style={s.page}>
   <Text style={s.title}>Платформы и качество данных</Text>
   {a.platforms.map(p=><View key={p.platform} style={s.box} wrap={false}><Text style={s.sub}>{PLATFORM_NAMES[p.platform]??p.platform}: {percent(p.rate)}</Text><Text style={s.p}>Получено {p.received}/{p.expected}; пригодно {p.eligible}/{p.expected}; упоминаний {p.mentions}.</Text><Text style={s.small}>Запрошена: {p.requestedModel??"не установлена"}. Сообщена: {p.reportedModels.join(", ")||"не сообщена"}.</Text>{p.modelMismatch&&<Text style={[s.small,{marginTop:4}]}>Сообщённая модель отличается от запрошенной. Причина не установлена; сопоставимость динамики не подтверждена.</Text>}{p.diagnostics.map((d,i)=><Text key={i} style={[s.small,{marginTop:4}]}>{d}</Text>)}</View>)}
   <Text style={s.sub}>Как читать результат</Text><Text style={s.p}>Платформы получают одни и те же вопросы. При неполном пригодном составе общий показатель N/A; пропуски не превращаются в нулевую видимость. Отдельная доля по платформе относится только к её полным пригодным ответам.</Text>
   <Text style={s.p}>Вопросы и системная инструкция не подсказывали целевые названия клиентов. Контекст товаров в вопросах магазина не является подсказкой названия продавца.</Text>
   <Text style={s.small}>{yandexComplete?"Ответы Яндекс-relay имеют подтверждённое завершение, версию модели и usage. Ошибок оплаты в этой волне не было; положительный баланс отдельно не проверен.":"Ответы Яндекс-relay получены, но пригодность не подтверждена без terminal metadata. Ошибок оплаты в этой волне не было; положительный баланс отдельно не проверен."}</Text><Footer a={a}/>
  </Page>
  <Page size="A4" style={s.page}>
   <Text style={s.title}>Все вопросы и упоминания</Text><Text style={s.p}>Справа: число упоминаний / пригодных ответов / ожидаемых платформ. При неполноте вопросная доля остаётся N/A.</Text>
   {a.questions.map((q,i)=><View key={q.query} style={s.row} wrap={false}><Text style={{width:"6%",fontSize:8.5}}>{i+1}.</Text><View style={{width:"75%"}}><Text style={{fontSize:8.5,lineHeight:1.25}}>{q.query}</Text><Text style={{fontSize:7.5,color:"#687064",marginTop:2}}>Потребность: {q.need}. Упомянули: {q.mentionedPlatforms.map(p=>PLATFORM_NAMES[p]??p).join(", ")||"не найдено в пригодных ответах"}.</Text></View><Text style={{width:"19%",fontSize:9,textAlign:"right"}}>{q.mentions}/{q.eligible}/{q.expected}{"\n"}{percent(q.rate)}</Text></View>)}
   <Footer a={a}/>
  </Page>
  <Page size="A4" style={s.page}>
   <Text style={s.title}>Доказательства упоминаний</Text><Text style={s.p}>Это буквальные упоминания. Они не подтверждают правильность адресов, наличия, условий или тождество смешанных названий. Полный текст и все поля доступны в HTML. {a.evidence.length?`В PDF выбрано ${chosenEvidence.length} из ${a.evidence.length} доказательств: представлены все платформы с упоминаниями и отмеченные неоднозначности.`:"Ниже показано распределение результатов по потребностям бизнеса."}</Text>
   {chosenEvidence.length?chosenEvidence.map(e=><View key={e.id} style={{marginBottom:9}} wrap={false}><Text style={{fontFamily:"KaliBasicBold",fontSize:8.5}}>{PLATFORM_NAMES[e.platform]??e.platform} · {e.query}</Text><Text style={s.quote}>«{evidenceExcerpt(e.quote,a.companyName)}»</Text>{e.warnings.map((w,i)=><Text key={i} style={{fontSize:7.5,color:"#865B12",marginTop:3}}>Требует проверки: {w}</Text>)}<Text style={s.code} hyphenationCallback={word=>[word]}>ID: {e.id}</Text></View>):<View style={s.box}><Text style={s.p}>В пригодных ответах целевое каноническое имя не найдено. Это не означает, что нейросеть не знает компанию или не назовёт её при другой формулировке.</Text></View>}
   {chosenEvidence.length<4&&<View style={{marginTop:16}}><Text style={s.sub}>Наблюдения по потребностям</Text><Text style={s.small}>Упоминания / пригодные ответы / ожидаемые ячейки. Это описательные счётчики выбранных сценариев, не приоритеты рыночного спроса.</Text>{needs.map(need=><View key={need.need} style={s.row} wrap={false}><Text style={{width:"70%"}}>{need.need} · {need.questions} вопроса</Text><Text style={{width:"30%",textAlign:"right"}}>{need.mentions}/{need.eligible}/{need.expected}</Text></View>)}</View>}
   <Footer a={a}/>
  </Page>
  <Page size="A4" style={s.page}>
   <Text style={s.title}>Альтернативы и действия</Text><Text style={s.p}>Три названия из наблюдаемых пригодных ответов. Это не рейтинг рынка и не проверка реальности или качества компаний.</Text>
   {a.alternatives.map(c=><View key={c.name} style={s.box} wrap={false}><Text style={s.sub} hyphenationCallback={word=>[word]}>{`${c.name} · ${c.mentions}/${c.denominator} пригодных ответов`}</Text><Text style={s.small}>{c.query}</Text><Text style={s.quote}>«{c.quote}»</Text><Text style={s.code} hyphenationCallback={word=>[word]}>ID: {c.answerId}</Text></View>)}
   {!a.alternatives.length&&<Text style={s.p}>Три альтернативы не установлены по пригодным доказательствам.</Text>}
   <Text style={[s.sub,{marginTop:6}]}>Адресные действия</Text>{a.actions.length?a.actions.map((action,i)=><View key={action.title} style={s.box}><Text style={s.sub}>{i+1}. {action.title}</Text><Text style={s.small}>{action.observation}</Text><Text style={s.p}>{action.task}</Text><Text style={s.small}>Проверка: {action.check}</Text></View>):<Text style={s.p}>{a.actionsUnavailableReason}</Text>}
   <Text style={s.small}>{yandexComplete?"Metadata Яндекса восстановлены. Проверка семейства Gemini и контекста упоминаний остаётся отдельной задачей качества измерения; это не найденный дефект сайта клиента.":"Первая задача завершения измерения — восстановить пригодность metadata Яндекс-relay и разобрать модель Gemini. Это качество измерительной интеграции, а не найденный дефект сайта клиента."}</Text><Footer a={a}/>
  </Page>
  <Page size="A4" style={s.page}>
   <Text style={s.title}>Методика и дальнейшая работа</Text>
   <Text style={s.p}>После завершения замера: проверить контекст упоминаний и альтернатив; выполнить только действия с подтверждённым основанием; повторять измерение по сопоставимым вопросам и режимам. Без независимой второй волны динамика не устанавливается.</Text>
   {readerNotes.map((text,i)=><Text key={i} style={{fontSize:9,lineHeight:1.3,marginBottom:7}}>{text}</Text>)}<Text style={s.code} hyphenationCallback={word=>[word]}>Идентификатор исходной проекции: {a.fingerprint}</Text>
   <Text style={[s.small,{marginTop:8}]}>Полный журнал: {a.questionCount} вопросов и {a.rawAnswerCount} исходных ответов в сопровождающем HTML-файле. Непригодные ответы видны отдельно и не входят в доли упоминаний.</Text>
   <Footer a={a}/>
  </Page>
 </Document>
}
