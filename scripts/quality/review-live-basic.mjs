#!/usr/bin/env node
// Offline projection of preserved live responses. Never loads dotenv, calls AI, writes DB or sends email.
import {createRequire} from 'node:module'
import {readFileSync,readdirSync,writeFileSync,mkdirSync,chmodSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=fileURLToPath(new URL('../../',import.meta.url))
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8').replace(/import\.meta\.url/g,JSON.stringify(pathToFileURL(filename).href)),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const {buildGeoReportPayload,geoPayloadNotes}=require(join(root,'lib/report/geo-payload.ts'))
const {currentAnswerEligibility}=require(join(root,'lib/analysis/current-answer-evidence.ts'))
const {basicAnalysisForJob}=require(join(root,'lib/report/basic-report.ts'))
const {buildSourceEvidence}=require(join(root,'lib/analysis/source-evidence.ts'))
const {responseEligibility}=require(join(root,'lib/ai-clients/response-metadata.ts'))
const {measurementVersion,literalMention}=require(join(root,'lib/analysis/entity-visibility.ts'))
const {createMeasurementPassport}=require(join(root,'lib/analysis/measurement-passport.ts'))
const {summarizeModelIdentity}=require(join(root,'lib/analysis/model-identity.ts'))
const {measurementConfig,measurementSystemPrompt}=require(join(root,'lib/ai-clients/measurement-config.ts'))
const {questionHash}=require(join(root,'lib/questions/review.ts'))
const hash=value=>createHash('sha256').update(value).digest('hex')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const save=(path,value)=>{writeFileSync(path,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n',{mode:0o600});chmodSync(path,0o600)}
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
function highlightTarget(text,name){
 const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
 const expression=new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(?=$|[^\\p{L}\\p{N}])`,'giu')
 let result='',end=0
 for(const match of text.matchAll(expression)){const start=match.index+match[1].length;result+=esc(text.slice(end,start))+`<mark>${esc(match[2])}</mark>`;end=start+match[2].length}
 return result+esc(text.slice(end))
}
const args=process.argv.slice(2)
if(args.length)throw Error('This review has a fixed private source; no arbitrary input or network targets')
process.env.ASPECT_SENTIMENT_ENABLED='false'
const dir=join(root,'.geo-pilot-local/basic-live-2026-12-08'),out=join(dir,'review')
if(!existsSync(join(dir,'summary.json')))throw Error('Acquisition is not complete; no summary.json')
const run=read(join(dir,'run.json')),summary=read(join(dir,'summary.json'))
const panel=read(join(root,'docs/quality/pilots/gamepark-viodent-clickmedia-panel-2026-12-08.json'))
if(run.panelHash!==panel.contentHash||summary.contractHash!==run.contractHash)throw Error('Panel/run/summary binding mismatch')
const records=readdirSync(dir).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).map(name=>read(join(dir,name)))
if(records.length!==135||summary.cells!==135||records.some(r=>r.contractHash!==run.contractHash||r.state==='started'))throw Error('Incomplete or ambiguous acquisition set')
for(const r of records){
 if(r.key!==hash(JSON.stringify([run.contractHash,r.caseId,r.platform,r.questionId])))throw Error('Cell identity mismatch')
 const c=panel.cases.find(c=>c.id===r.caseId),q=c?.questions.find(q=>q.id===r.questionId)
 if(!q||q.query!==r.query||!run.platforms.includes(r.platform))throw Error('Foreign cell')
 if(r.state==='responded'&&(typeof r.measured?.response!=='string'||r.responseHash!==hash(r.measured.response)||!Number.isFinite(Date.parse(r.observedAt))))throw Error('Invalid raw response binding')
}
if(new Set(records.map(r=>r.key)).size!==135)throw Error('Duplicate acquisition identity')
// Current projection may only reconstruct the documented request shape when it still equals preserved config.
for(const entry of run.systemPrompts)if(JSON.stringify(measurementConfig(entry.platform))!==JSON.stringify(entry.config)||hash(measurementSystemPrompt(entry.platform))!==entry.hash)throw Error('Request config drift; do not reconstruct current defaults as historical evidence')
mkdirSync(out,{recursive:true,mode:0o700});chmodSync(out,0o700)
const forbidden=[...new Set(panel.cases.flatMap(c=>[...c.proposedNames,new URL(c.websiteUrl).hostname]))]
const promptChecks=records.map(r=>({caseId:r.caseId,questionId:r.questionId,platform:r.platform,query:r.query,targetTokensFound:forbidden.filter(name=>r.query.toLocaleLowerCase('ru').includes(name.toLocaleLowerCase('ru')))}))
const systemEvidence=run.systemPrompts.map(entry=>({platform:entry.platform,systemPrompt:measurementSystemPrompt(entry.platform),hash:hash(measurementSystemPrompt(entry.platform))}))
if(promptChecks.some(check=>check.targetTokensFound.length)||systemEvidence.some(entry=>forbidden.some(name=>entry.systemPrompt.toLocaleLowerCase('ru').includes(name.toLocaleLowerCase('ru')))))throw Error('Target brand found in a pilot prompt')
save(join(out,'prompt-audit.json'),{version:'live-basic-prompt-audit-v1',runContractHash:run.contractHash,checkedCells:records.length,uniqueQuestions:new Set(records.map(r=>r.query)).size,brandHintsFound:0,systemEvidence,checks:promptChecks,scope:'Saved question text, preserved system hashes, and current collector/adapter request construction; not an independent provider-side wire log'})
const results=[]
for(const c of panel.cases){
 const queries=c.questions.map(q=>q.query),cells=records.filter(r=>r.caseId===c.id),jobId=`live-basic-${c.id}-2026-12-08`
 const audience=c.metric==='seller'?'Покупатели игровых товаров в Минске':c.id==='viodent-minsk'?'Люди, выбирающие стоматологию в Минске':'Компании, выбирающие маркетинговое агентство в Минске'
 const map={entities:[{id:'target',name:c.name,kind:'company',attributes:[],sources:[],confidence:'uncertain',clarification:'Offline exact-canonical-name pilot policy, no independent source review'}],relationships:[],audiences:[{id:'buyers',name:audience,needs:[...new Set(c.questions.map(q=>q.need))],entityIds:['target'],sources:[],confidence:'uncertain'}],geography:[{name:'Минск',sources:[],confidence:'uncertain'}],scope:[{entityId:'target',audienceId:'buyers',metric:c.metric,rationale:'User-selected business; offline canonical-target projection of accepted questions'}],unknowns:['Aliases and source grounding not human approved','Not all products/services or market-demand weights are covered']}
 const cards=c.questions.map(q=>({query:q.query,entityId:'target',audienceId:'buyers',need:q.need,intent:'choice',measurementIntent:'recommendation',rationale:'Accepted pilot question; offline canonical-only target policy',expectedAnswer:c.metric==='seller'?'sellers':'companies',mentionRule:{metric:c.metric,names:[c.name],explanation:'Only the exact canonical target; product brands are not the seller'},evidence:[],decision:'accept',critique:'Offline agent-reviewed target rule, not human source verification'}))
 const eligible=cells.filter(r=>r.state==='responded'&&responseEligibility(r.measured.metadata,r.measured.response).mention)
 const queryResults=eligible.map(r=>({id:r.key,platform:r.platform,query:r.query,response:r.measured.response,createdAt:r.observedAt,brandMentioned:literalMention(r.measured.response,c.name)>=0,positionScore:0,sentiment:'not_measured',competitors:[],sources:[]}))
 const passport=createMeasurementPassport(run.platforms,queries);passport.recordedAt=run.startedAt
 const provenance=Object.fromEntries(queryResults.map(row=>{
  const r=cells.find(r=>r.key===row.id),requestContract=createMeasurementPassport([row.platform],[row.query]);requestContract.recordedAt=run.startedAt
  const evidence={...buildSourceEvidence(row.response,r.measured.citations,r.requestedConfig.nativeCitations),responseMetadata:r.measured.metadata,...(r.measured.searchExecution?{searchExecution:r.measured.searchExecution}:{})}
  return[row.id,{version:'answer-measurement-v1',answerId:row.id,jobId,platform:row.platform,query:row.query,responseHash:r.responseHash,runKey:'audit',trial:0,journalPersisted:false,observationId:null,observedAt:row.createdAt,requestContract,sourceEvidence:evidence,captureMethod:'offline-import-of-preserved-live-adapter-response',requestContractReconstructed:true}]
 }))
 const sitePath=join(dir,c.id+'-site.json'),site=existsSync(sitePath)?read(sitePath):null
 const snapshot={...(site?.technicalAudit?{technicalAudit:site.technicalAudit}:{}),scoreVersion:'entity-frequency-v1',methodologyVersion:'basic-live-canonical-target-review-v1',entityMeasurementVersion:measurementVersion(map,cards),businessMap:map,businessMapReview:{state:'pending',notes:'No fake source/alias approval; this map records only the offline pilot target'},questionCards:cards,questionReview:{state:'approved',hash:questionHash(queries),notes:'User explicitly accepted the question texts in current conversation; source grounding not approved'},measurementPassport:passport,answerProvenance:provenance,offlineReview:{contractHash:run.contractHash,source:'preserved-live-adapter-evidence',aliases:'canonical-only',humanSourceReview:false,independentSemanticEvaluation:false}}
 snapshot.modelIdentity=summarizeModelIdentity(run.platforms,queries,passport.hash,queryResults.map(row=>({platform:row.platform,query:row.query,status:'COMPLETED',trial:0,runKey:'audit',sourceEvidence:provenance[row.id].sourceEvidence})))
 for(const row of queryResults)if(!currentAnswerEligibility(jobId,row,snapshot).usable)throw Error('Imported eligible row failed current provenance/quality validation')
 const complete=eligible.length===45
 const job={id:jobId,status:complete?'COMPLETED':'FAILED',tier:'BASIC',companyName:c.name,websiteUrl:c.websiteUrl,niche:c.profile,market:'by',createdAt:run.startedAt,completedAt:complete?summary.finishedAt:null,generatedQueries:queries,selectedPlatforms:run.platforms,competitors:[],analysisSnapshot:snapshot,queryResults,report:null}
 const payload=buildGeoReportPayload(job),basic=basicAnalysisForJob(job,payload)
 if(!complete&&(payload.state!=='partial'||payload.discovery.mention.value!==null||basic!==undefined))throw Error('Partial acquisition was promoted to full BASIC')
 save(join(out,c.id+'-report-input.json'),job);save(join(out,c.id+'-payload.json'),payload)
 if(basic)save(join(out,c.id+'-basic-analysis.json'),basic)
 const platformRows=run.platforms.map(platform=>{
  const rows=cells.filter(r=>r.platform===platform),projection=payload.platforms.find(p=>p.platform===platform)
  return{platform,expected:15,responded:rows.filter(r=>r.state==='responded').length,eligible:rows.filter(r=>r.state==='responded'&&responseEligibility(r.measured.metadata,r.measured.response).mention).length,failed:rows.filter(r=>r.state==='failed').length,skipped:rows.filter(r=>r.state==='skipped').length,requestedModel:run.systemPrompts.find(s=>s.platform===platform).config.model,quality:rows.filter(r=>r.state==='responded').reduce((acc,r)=>{const key=responseEligibility(r.measured.metadata,r.measured.response).status;acc[key]=(acc[key]??0)+1;return acc},{}),mention:projection.discovery,models:[...new Set(rows.filter(r=>r.state==='responded').map(r=>r.measured.metadata?.resolvedModel).filter(Boolean))]}
 })
 for(const p of platformRows)p.reportedModelFamilyMismatch=p.models.some(model=>model!==p.requestedModel&&!model.startsWith(p.requestedModel+'-'))
 const limitations=['Это offline review реальных ответов production adapters, не end-to-end worker/staging приёмка.','Общий показатель N/A при неполном наборе 45 пригодных ответов. Полные 15/15 по отдельной платформе можно рассмотреть отдельно; отличия reported model от запрошенной модели показываются явно и требуют разбора до сравнения динамики.','Названия для зачёта: только каноническое имя, без неутверждённых aliases. Карта источников pending; дополнительная семантика N/A.','Списки, адреса, цены и свойства из ответов нейросетей не подтверждены этим журналом. Низкое упоминание не устанавливает причину или дефект сайта.','Полный BASIC анализ/экспорт не создаётся для partial. Этот HTML — диагностический журнал, не оплаченный завершённый клиентский отчёт.']
 const meta={id:c.id,name:c.name,website:c.websiteUrl,overall:payload.discovery.mention,coverage:payload.discovery.coverage,state:payload.state,basicAnalysisAvailable:!!basic,platforms:platformRows,limitations,technicalAudit:site?.technicalAudit?{selected:site.technicalAudit.selected,discovered:site.technicalAudit.discovered,failedFindings:site.technicalAudit.pages.flatMap(p=>p.findings).filter(f=>f.status==='fail').length}:null,addressedRecommendationsState:payload.addressedRecommendations.state,inputEvidenceHash:hash(JSON.stringify(cells.sort((a,b)=>a.key.localeCompare(b.key))))}
 results.push(meta)
 const rowsHtml=platformRows.map(p=>`<tr><td>${esc(p.platform)}</td><td>${p.responded}/15</td><td>${p.eligible}/15</td><td>${p.failed}</td><td>${p.skipped}</td><td>${p.mention.value===null?'N/A':p.mention.value+'%'} (${p.mention.numerator}/${p.mention.denominator})</td><td>${esc(JSON.stringify(p.quality))}<br>Запрошена: ${esc(p.requestedModel)}<br>Сообщена: ${esc(p.models.join(', ')||'N/A')}${p.reportedModelFamilyMismatch?'<br><strong>Несоответствие семейства модели — требуется проверка</strong>':''}</td></tr>`).join('')
 const cellsHtml=c.questions.map((q,i)=>`<section id="${esc(q.id)}"><h2>${i+1}. ${esc(q.query)}</h2><p>Потребность: ${esc(q.need)}</p>${run.platforms.map(platform=>{const r=cells.find(r=>r.platform===platform&&r.questionId===q.id),quality=r.state==='responded'?responseEligibility(r.measured.metadata,r.measured.response):null;return `<details><summary>${esc(platform)} — ${esc(r.state)}${quality?' / '+esc(quality.status)+' / '+(quality.mention?'пригоден':'непригоден'):''}</summary><p>${esc(r.observedAt)}</p>${r.measured?`<p>Модель из ответа: ${esc(r.measured.metadata?.resolvedModel??'не сообщена')}; metadata: ${esc(JSON.stringify(r.measured.metadata))}</p><pre>${highlightTarget(r.measured.response,c.name)}</pre>`:`<p>${esc(r.failure?.message??'Запрос не выполнен')} (${esc(r.failure?.reason)})</p>`}<p class="muted">Evidence ID: ${esc(r.key)}</p></details>`}).join('')}</section>`).join('')
 const evidenceRows=c.questions.flatMap(q=>run.platforms.flatMap(platform=>{
  const r=cells.find(r=>r.platform===platform&&r.questionId===q.id)
  if(r.state!=='responded'||!responseEligibility(r.measured.metadata,r.measured.response).mention)return[]
  const index=literalMention(r.measured.response,c.name);if(index<0)return[]
  const excerpt=r.measured.response.slice(Math.max(0,index-75),Math.min(r.measured.response.length,index+c.name.length+200))
  const conflation=c.id==='gamepark-minsk'&&/GamePark\s*\/\s*GameZone/i.test(r.measured.response)
  return[`<tr><td><a href="#${esc(q.id)}">${esc(q.id)}</a></td><td>${esc(q.query)}</td><td>${esc(platform)}</td><td>${esc(excerpt)}${conflation?'<p><strong>Неоднозначность: модель смешала GamePark и GameZone. Это буквальное упоминание, не проверенная рекомендация именно этого магазина.</strong></p>':''}</td></tr>`]
 })).join('')
 const evidenceHtml=`<h2>Что с Яндексом</h2><p>Для этого бизнеса relay вернул 15 текстовых ответов без ошибок оплаты. Но статус завершения, фактическая модель и расход токенов не сообщены: ответы не допущены к метрикам. Баланс аккаунта не проверен, положительный остаток не подтверждён. Это YandexGPT API через relay, не проверка поисковой выдачи или приложения Алиса.</p><h2>Проверка отсутствия подсказки</h2><p>Проверено 15 вопросов этого бизнеса и общая системная инструкция: целевые названия и домены клиентов не найдены. Наш код отправлял текст вопроса и инструкцию ниже; название и сайт проверяемого клиента в них не добавлялись. Внутреннюю обработку внешнего relay этот журнал не раскрывает. Названия товаров PlayStation, Xbox и Nintendo задают товарный сценарий, а не имя продавца.</p><pre>${esc(measurementSystemPrompt(run.platforms[0]))}</pre><p class="muted">Проверка основана на сохранённых вопросах/system hashes и коде отправки; независимого provider-side wire log нет.</p><h2>Где найдено буквальное упоминание</h2><p>Имя выделено в полных ответах ниже. Упоминание не подтверждает правильность адресов, наличия, условий или тождество смешанных названий.</p>${evidenceRows?`<table><tr><th>Вопрос</th><th>Отправленный текст</th><th>Платформа</th><th>Точная выдержка</th></tr>${evidenceRows}</table>`:'<p>В пригодных ответах точное каноническое имя не найдено.</p>'}`
 const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>BASIC pilot — ${esc(c.name)}</title><style>body{font:16px/1.5 system-ui;max-width:1100px;margin:40px auto;padding:0 20px;color:#18202a}h1{font-size:30px}h2{font-size:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd3db;padding:8px;text-align:left}section{margin:28px 0;border-top:1px solid #ddd}summary{cursor:pointer;padding:12px;background:#f1f4f7;margin:4px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.5 system-ui}code,.muted{overflow-wrap:anywhere;font-size:13px;color:#526174}.notice{background:#fff5da;padding:18px}</style><h1>${esc(c.name)} — реальный BASIC-пилот</h1><p>${esc(c.websiteUrl)} · 15 вопросов × 3 платформы · ${esc(summary.finishedAt)}</p><p class="notice">Состояние: ${esc(payload.state)}. Общая частота упоминаний: ${payload.discovery.mention.value===null?'N/A':payload.discovery.mention.value+'%'}. Пригодно ${eligible.length}/45 ответов. Это диагностический журнал.</p><table><tr><th>Платформа</th><th>Ответы</th><th>Пригодно</th><th>Ошибки</th><th>Пропуски</th><th>Упоминания</th><th>Качество ответа</th></tr>${rowsHtml}</table>${evidenceHtml}<h2>Ограничения</h2><ul>${limitations.map(l=>`<li>${esc(l)}</li>`).join('')}</ul><details><summary>Примечания production projection</summary><ul>${geoPayloadNotes(payload).map(l=>`<li>${esc(l)}</li>`).join('')}</ul></details>${cellsHtml}</html>`
 save(join(out,c.id+'.html'),html)
}
const review={version:'live-basic-offline-review-v1',reviewedAt:new Date().toISOString(),runContractHash:run.contractHash,acquisitionSummary:summary,cases:results,gateComplete:false,humanAttestation:false,productionDatabaseWrites:false,aiCalls:0}
save(join(out,'summary.json'),review)
console.log(JSON.stringify({cases:results.map(r=>({id:r.id,state:r.state,coverage:r.coverage,overall:r.overall,platforms:r.platforms})),output:out,gateComplete:false}))
