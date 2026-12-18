#!/usr/bin/env node
// Offline cohort selection only. Never calls AI, loads secrets, writes a database or changes source captures.
import {createRequire} from 'node:module'
import {readFileSync,readdirSync,writeFileSync,mkdirSync,chmodSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=fileURLToPath(new URL('../../',import.meta.url)),require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(readFileSync(f,'utf8').replace(/import\.meta\.url/g,JSON.stringify(pathToFileURL(f).href)),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)
if(process.argv.length!==2)throw Error('Fixed offline inputs only; no execution or network flags')
process.env.ASPECT_SENTIMENT_ENABLED='false'
const oldDir=join(root,'.geo-pilot-local/basic-live-2026-12-08'),freshDir=join(root,'.geo-pilot-local/basic-yandex-refresh-2026-12-09'),out=join(root,'.geo-pilot-local/basic-complete-2026-12-09')
const read=path=>JSON.parse(readFileSync(path,'utf8')),hash=text=>createHash('sha256').update(text).digest('hex')
const save=(name,data)=>{const path=join(out,name);writeFileSync(path,typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{mode:0o600});chmodSync(path,0o600)}
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(',')}]`:`{${Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')}}`
if(!existsSync(join(freshDir,'summary.json')))throw Error('Yandex refresh incomplete: summary required')
const panel=read(join(root,'docs/quality/pilots/gamepark-viodent-clickmedia-panel-2026-12-08.json')),oldRun=read(join(oldDir,'run.json')),oldSummary=read(join(oldDir,'summary.json')),freshSummary=read(join(freshDir,'summary.json')),authorization=read(join(freshDir,'authorization.json'))
const {contentHash,...content}=panel
if(hash(canonical(content))!==contentHash||oldRun.panelHash!==contentHash||authorization.panelHash!==contentHash||authorization.surveyCells!==45||authorization.maximumRequests!==46)throw Error('Scope/authorization binding changed')
if(oldSummary.cells!==135||freshSummary.cells!==45||freshSummary.eligible!==45||!freshSummary.smokePassed||freshSummary.failed!==0||freshSummary.skipped!==0)throw Error('Full source acquisition required')
const loadCells=dir=>readdirSync(dir).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).map(name=>({path:join(dir,name),fileHash:hash(readFileSync(join(dir,name))),record:read(join(dir,name))}))
const old=loadCells(oldDir),fresh=loadCells(freshDir)
if(old.length!==135||fresh.length!==45)throw Error('Unexpected raw cell count')
const {responseEligibility}=require(join(root,'lib/ai-clients/response-metadata.ts'))
const {measurementConfig,measurementSystemPrompt}=require(join(root,'lib/ai-clients/measurement-config.ts'))
const {createMeasurementPassport}=require(join(root,'lib/analysis/measurement-passport.ts'))
const {buildSourceEvidence}=require(join(root,'lib/analysis/source-evidence.ts'))
const {currentAnswerEligibility}=require(join(root,'lib/analysis/current-answer-evidence.ts'))
const {summarizeModelIdentity}=require(join(root,'lib/analysis/model-identity.ts'))
const {literalMention}=require(join(root,'lib/analysis/entity-visibility.ts'))
const {buildGeoReportPayload}=require(join(root,'lib/report/geo-payload.ts'))
const {basicClientPresentationForJob}=require(join(root,'lib/report/basic-client-presentation.ts'))
const {basicClientHtml}=require(join(root,'lib/report/basic-html.ts'))
function validateRaw(source,isFresh){
 const r=source.record,c=panel.cases.find(c=>c.id===r.caseId),q=c?.questions.find(q=>q.id===r.questionId)
 if(!q||r.query!==q.query||r.state!=='responded'||!Number.isFinite(Date.parse(r.observedAt))||r.responseHash!==hash(r.measured.response)||JSON.stringify(r.requestedConfig)!==JSON.stringify(measurementConfig(r.platform)))throw Error('Raw response/config scope invalid')
 if(isFresh){if(r.platform!=='YANDEXGPT'||r.run!=='metadata-refresh-2026-12-09'||r.panelHash!==contentHash||r.systemPromptHash!==hash(measurementSystemPrompt('YANDEXGPT'))||r.key!==hash(JSON.stringify([contentHash,c.id,'YANDEXGPT',q.id,r.run])))throw Error('Refresh identity changed')}
 else if(r.contractHash!==oldRun.contractHash||r.key!==hash(JSON.stringify([oldRun.contractHash,c.id,r.platform,q.id])))throw Error('Original identity changed')
}
old.forEach(source=>validateRaw(source,false));fresh.forEach(source=>validateRaw(source,true))
const oldUnknown=old.filter(s=>s.record.platform==='YANDEXGPT')
if(oldUnknown.length!==45||oldUnknown.some(s=>responseEligibility(s.record.measured.metadata,s.record.measured.response).mention||s.record.measured.metadata.completionStatus!=='unknown'))throw Error('Original unknown history was changed or reclassified')
const selected=[...old.filter(s=>['CHATGPT','GEMINI'].includes(s.record.platform)),...fresh]
if(selected.length!==135||new Set(selected.map(s=>JSON.stringify([s.record.caseId,s.record.platform,s.record.questionId]))).size!==135||selected.some(s=>!responseEligibility(s.record.measured.metadata,s.record.measured.response).mention))throw Error('Selected current panel is not 135 unique eligible cells')
mkdirSync(out,{recursive:true,mode:0o700});chmodSync(out,0o700)
const observations=read(join(oldDir,'review/agent-observations.json')).findings
const candidateConfigPath=join(root,'docs/quality/pilots/basic-alternative-name-pool-2026-12-09.json'),candidateConfig=read(candidateConfigPath)
if(candidateConfig.panelHash!==contentHash||candidateConfig.cases.length!==3)throw Error('Alternative candidate pool binding changed')
const alternativePoolReviews=[]
function groundedAlternativePool(caseId,cells){
 const config=candidateConfig.cases.find(c=>c.id===caseId)
 if(!config||!config.candidateNames.length||config.candidateNames.length>50||new Set(config.candidateNames).size!==config.candidateNames.length)throw Error('Invalid declared alternative pool')
 const candidates=config.candidateNames.map(name=>{
  const matched=cells.filter(r=>literalMention(r.measured.response,name)>=0)
  if(!matched.length)throw Error('Declared alternative has no literal evidence: '+name)
  const first=matched[0],at=literalMention(first.measured.response,name),start=Math.max(0,at-100),end=Math.min(first.measured.response.length,at+name.length+170)
  return{name,count:matched.length,denominator:cells.length,answerIds:matched.map(r=>r.key),proof:{answerId:first.key,responseHash:first.responseHash,query:first.query,platform:first.platform,quote:first.measured.response.slice(start,end),start,end},possibleDuplicateSetIds:config.possibleDuplicateSets.filter(group=>group.names.includes(name)).map(group=>group.id),lexicalOverlaps:config.candidateNames.filter(other=>other!==name&&literalMention(other,name)>=0)}
 }).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ru'))
 const chosen=[],usedSets=new Set(),exclusions=[]
 for(const c of candidates){
  const duplicate=c.possibleDuplicateSetIds.some(id=>usedSets.has(id))
  if(chosen.length<3&&!duplicate){chosen.push(c);c.possibleDuplicateSetIds.forEach(id=>usedSets.add(id))}
  else exclusions.push({name:c.name,count:c.count,reason:duplicate?'Potential duplicate of a selected name; not merged or asserted to be the same company':'Below the selected three under declared frequency/tie policy'})
 }
 if(chosen.length!==3)throw Error('Insufficient grounded, non-overlapping candidate names')
 const review={caseId,candidateConfigHash:hash(readFileSync(candidateConfigPath)),candidateCount:candidates.length,selectionLabel:'3 частые именованные альтернативы из разобранного списка',countPolicy:candidateConfig.countPolicy,selectionPolicy:candidateConfig.selectionPolicy,scope:candidateConfig.scope,possibleDuplicateSets:config.possibleDuplicateSets,candidates,selectedNames:chosen.map(c=>c.name),selected:chosen.map(c=>({name:c.name,count:c.count,denominator:c.denominator})),exclusions,marketCensus:false,aliasesMerged:false,companiesAndGeographyVerified:false}
 alternativePoolReviews.push(review);return review
}
const result=[]
for(const c of panel.cases){
 const original=read(join(oldDir,'review',c.id+'-report-input.json')),sources=selected.filter(s=>s.record.caseId===c.id),cells=sources.map(s=>s.record),times=cells.map(r=>r.observedAt).sort(),jobId=`live-basic-selected-${c.id}-2026-12-09`
 if(cells.length!==45)throw Error('Case is not complete')
 const queryResults=cells.map(r=>({id:r.key,platform:r.platform,query:r.query,response:r.measured.response,createdAt:r.observedAt,brandMentioned:literalMention(r.measured.response,c.name)>=0,positionScore:0,sentiment:'not_measured',competitors:[],sources:[]}))
 const passport=createMeasurementPassport(oldRun.platforms,original.generatedQueries);passport.recordedAt=oldRun.startedAt
 const answerProvenance=Object.fromEntries(cells.map(r=>{
  const originalProof=original.analysisSnapshot.answerProvenance[r.key],source=sources.find(s=>s.record.key===r.key)
  const requestContract=originalProof?.requestContract??createMeasurementPassport([r.platform],[r.query]);if(!originalProof)requestContract.recordedAt=r.observedAt
  const sourceEvidence=originalProof?.sourceEvidence??{...buildSourceEvidence(r.measured.response,r.measured.citations,r.requestedConfig.nativeCitations),responseMetadata:r.measured.metadata}
  return[r.key,{version:'answer-measurement-v1',answerId:r.key,jobId,platform:r.platform,query:r.query,responseHash:r.responseHash,runKey:'audit',trial:0,journalPersisted:false,observationId:null,observedAt:r.observedAt,requestContract,sourceEvidence,captureMethod:'offline-current-projection-from-unaltered-live-captures',requestContractReconstructed:!originalProof,sourceCohort:r.platform==='YANDEXGPT'?'yandex-refresh-2026-12-09':'original-2026-12-08',sourceCapture:{path:source.path,fileHash:source.fileHash,originalRun:r.run??'original-basic-live-2026-12-08'},projectionScope:'offline-only; not a production worker completion'}]
 }))
 const analysisSnapshot={...original.analysisSnapshot,measurementPassport:passport,answerProvenance,acquisitionSelection:{version:'basic-cohort-selection-v1',observedFrom:times[0],observedUntil:times.at(-1),sourceCohorts:[{id:'original-2026-12-08',platforms:['CHATGPT','GEMINI'],cells:30},{id:'yandex-refresh-2026-12-09',platforms:['YANDEXGPT'],cells:15}],excludedOriginalYandexCells:15,repeatOrRetry:false,simultaneousWave:false,meaning:'One selected response per question/platform across two explicit acquisition dates; no temporal delta computed'},offlineReview:{...original.analysisSnapshot.offlineReview,currentPanel:'selected-cohorts-2026-12-09',productionDatabaseWrites:false,workerExecutionVerified:false}}
 analysisSnapshot.modelIdentity=summarizeModelIdentity(oldRun.platforms,original.generatedQueries,passport.hash,queryResults.map(row=>({platform:row.platform,query:row.query,status:'COMPLETED',trial:0,runKey:'audit',sourceEvidence:answerProvenance[row.id].sourceEvidence})))
 const job={...original,id:jobId,status:'COMPLETED',createdAt:times[0],completedAt:times.at(-1),queryResults,analysisSnapshot,report:null}
 if(queryResults.some(row=>!currentAnswerEligibility(jobId,row,analysisSnapshot).usable))throw Error('Selected row failed production current eligibility')
 const payload=buildGeoReportPayload(job)
 if(payload.state!=='measured'||payload.discovery.coverage.numerator!==45||payload.discovery.coverage.denominator!==45)throw Error('Full measured projection failed')
 const alternativeSelection=groundedAlternativePool(c.id,cells)
 const presentation=basicClientPresentationForJob(job,cells,{alternativeNames:alternativeSelection.selectedNames,observations})
 const finding=presentation.findings.find(f=>f.title==='Альтернативы в ответах')
 if(finding)finding.detail=`Показаны 3 частые именованные альтернативы из разобранного списка из ${alternativeSelection.candidateCount} названий. Частоты вычислены по ${cells.length} пригодным ответам; возможные дубли не объединены, в тройку взято не более одного названия из помеченной группы. Это не топ-3 рынка и не проверка реальности, географии или качества компаний.`
 if(c.id==='gamepark-minsk'){
  const channelNote='Wildberries и Ozon показаны как названные в ответах каналы покупки / маркетплейсы, а не как проверенные конкретные продавцы или подтверждение наличия товара в Минске.'
  if(finding)finding.detail+=' '+channelNote
  presentation.limitations.push(channelNote)
 }
 presentation.alternativeSelection=alternativeSelection
 presentation.limitations.push(`Альтернативы: объявленный пул ${alternativeSelection.candidateCount} наблюдаемых названий, не полный список рынка. Считается буквальное название не более одного раза в ответе, без объединения aliases/ребрендинга. Встречаемость общего токена внутри более длинного названия не доказывает тождество компаний.`,...alternativeSelection.possibleDuplicateSets.filter(group=>group.names.some(name=>alternativeSelection.selectedNames.includes(name))).map(group=>`Возможное пересечение названий: ${group.names.join(' / ')}. Это не утверждение aliases; частоты не суммированы. Выбран максимум один вариант.`))
 presentation.limitations.push('Период наблюдения: 8–9 декабря 2026. OpenAI и Gemini сохранены из 8 декабря, Яндекс получен 9 декабря после исправления relay. Это выбранный набор по двум датам, не одновременная волна, не повтор и не динамика.','COMPLETED относится только к полноте offline acquisition/projection. Production job, web/worker end-to-end и независимая оценка качества этим не подтверждены.')
 if(presentation.completionState!=='complete'||presentation.rate===null||presentation.eligibleAnswerCount!==45||presentation.journal.length!==45)throw Error('Client presentation is not complete')
 save(c.id+'-report-input.json',job);save(c.id+'-raw-current-cells.json',cells);save(c.id+'-payload.json',payload);save(c.id+'-presentation.json',presentation);save(c.id+'.html',basicClientHtml(presentation))
 result.push({id:c.id,observedFrom:times[0],observedUntil:times.at(-1),selected:45,eligible:45,mentions:presentation.mentions,rate:presentation.rate,evidence:presentation.evidence.length,alternatives:presentation.alternatives.length,platforms:presentation.platforms.map(p=>({platform:p.platform,eligible:p.eligible,expected:p.expected,mentions:p.mentions,rate:p.rate,requestedModel:p.requestedModel,reportedModels:p.reportedModels,modelMismatch:p.modelMismatch})),alternativeNames:presentation.alternatives.map(a=>({name:a.name,mentions:a.mentions,denominator:a.denominator})),fingerprint:payload.fingerprint})
}
// All input bytes, including excluded unknown Yandex answers, must still be identical after projection.
for(const source of [...old,...fresh])if(hash(readFileSync(source.path))!==source.fileHash)throw Error('Source capture changed during merge')
save('source-selection.json',{version:'basic-cohort-selection-manifest-v1',panelHash:contentHash,selected:selected.map(s=>({answerId:s.record.key,caseId:s.record.caseId,platform:s.record.platform,questionId:s.record.questionId,observedAt:s.record.observedAt,sourceFile:s.path,sourceFileHash:s.fileHash,cohort:s.record.platform==='YANDEXGPT'?'yandex-refresh-2026-12-09':'original-2026-12-08'})),alternativeCandidatePools:alternativePoolReviews,excludedOriginalYandex:oldUnknown.map(s=>({answerId:s.record.key,sourceFile:s.path,sourceFileHash:s.fileHash,originalCompletionStatus:s.record.measured.metadata.completionStatus,reason:'unknown original metadata; retained unchanged, not backfilled'})),repeatOrRetry:false})
const report={version:'basic-complete-offline-selection-v1',generatedAt:new Date().toISOString(),period:'2026-12-08/2026-12-09',cases:result,selectedCells:135,currentEligibilityValidated:135,excludedOriginalUnknownCells:45,sourceBytesPreserved:true,aiCalls:0,databaseWrites:0,workerVerified:false,independentSemanticEvaluation:false,roadmapAcceptanceVerified:false}
save('summary.json',report);console.log(JSON.stringify(report))
