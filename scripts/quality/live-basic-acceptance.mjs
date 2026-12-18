#!/usr/bin/env node
// Explicit paid pilot. Calls existing production adapters; no database, Trigger or email.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdirSync,existsSync,chmodSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import dotenv from 'dotenv'
const root=fileURLToPath(new URL('../../',import.meta.url))
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const canonical=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(',')}]`:`{${Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')}}`
const digest=text=>createHash('sha256').update(text).digest('hex')
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const save=(path,value)=>{writeFileSync(path,JSON.stringify(value,null,2)+'\n',{mode:0o600});chmodSync(path,0o600)}
if(!process.argv.includes('--execute')||!process.argv.includes('--allow-paid'))throw Error('Explicit --execute --allow-paid required')
const panel=read(join(root,'docs/quality/pilots/gamepark-viodent-clickmedia-panel-2026-12-08.json'))
const approval=read(join(root,'docs/quality/pilots/gamepark-viodent-clickmedia-question-approval-2026-12-08.json'))
if(panel.contentHash!==approval.draftContentHash||approval.decision!=='accepted'||panel.tier!=='BASIC'||panel.cases.length!==3||panel.cases.some(c=>c.questions.length!==15))throw Error('Unexpected or unapproved BASIC panel')
const {contentHash,...content}=panel
if(digest(canonical(content))!==contentHash)throw Error('Panel content hash mismatch')
const reviewedQuestions=panel.cases.map(c=>({caseId:c.id,questions:c.questions.map(q=>({id:q.id,query:q.query,needId:q.needId}))}))
if(digest(canonical(reviewedQuestions))!==approval.questionSetHash)throw Error('Question approval binding mismatch')
// Never import unrelated production credentials or a production database URL.
const local={};for(const name of ['.env','.env.local','.env.keys.local'])if(existsSync(join(root,name)))Object.assign(local,dotenv.parse(readFileSync(join(root,name))))
for(const key of ['OPENAI_API_KEY','GOOGLE_AI_API_KEY','YANDEX_RELAY_URL','YANDEX_RELAY_SECRET'])if(local[key])process.env[key]=local[key]
process.env.DATABASE_URL='postgresql://unused:unused@127.0.0.1:1/no_database_calls'
process.env.MEASUREMENT_JOURNAL_ENABLED='false';process.env.ASPECT_SENTIMENT_ENABLED='false'
const {AI_CLIENTS}=require(join(root,'lib/ai-clients/index.ts'))
const {measurementConfig,measurementSystemPrompt}=require(join(root,'lib/ai-clients/measurement-config.ts'))
const {responseEligibility}=require(join(root,'lib/ai-clients/response-metadata.ts'))
const {classifyProbeError,DASHBOARDS}=require(join(root,'lib/ai-clients/preflight.ts'))
const {TIER_CONFIG}=require(join(root,'lib/gates.ts'))
const platforms=[...TIER_CONFIG.BASIC.platforms]
if(platforms.join(',')!=='CHATGPT,GEMINI,YANDEXGPT')throw Error('Review changed BASIC platform configuration before spending')
const out=join(root,'.geo-pilot-local/basic-live-2026-12-08');mkdirSync(out,{recursive:true,mode:0o700});chmodSync(out,0o700)
const contract={version:'live-basic-acceptance-v1',panelHash:panel.contentHash,platforms,requests:platforms.length*45,systemPrompts:platforms.map(platform=>({platform,hash:digest(measurementSystemPrompt(platform)),config:measurementConfig(platform)}))}
const contractHash=digest(JSON.stringify(contract)),receiptPath=join(out,'run.json')
if(existsSync(receiptPath)){if(read(receiptPath).contractHash!==contractHash)throw Error('Resume contract changed; refusing new calls')}
else save(receiptPath,{...contract,contractHash,startedAt:new Date().toISOString(),authorization:{source:'user-in-current-conversation',scope:'one BASIC wave on three selected sites',previousPaidStopLiftedForThisRun:true,maximumCells:135,extendedTiers:false,repeatedWaves:false},limitations:['Direct production-adapter acquisition; not a deployed end-to-end worker run','Bounded call count, no claimed exact USD cap; provider billing remains authoritative']})
const lock=join(out,'.running');mkdirSync(lock,{mode:0o700}) // exclusive: never run two paid collectors concurrently
const statuses=[]
await Promise.all(platforms.map(async platform=>{
 const client=AI_CLIENTS[platform];let stop=null,consecutive=0,attempted=0
 for(const c of panel.cases)for(const q of c.questions){
  const key=digest(JSON.stringify([contractHash,c.id,platform,q.id])),path=join(out,key+'.json')
  if(existsSync(path)){const previous=read(path);if(previous.key!==key)throw Error('Invalid checkpoint');if(previous.state==='started')stop={reason:'unresolved_attempt',message:'Предыдущая попытка не завершена; автоматический повтор запрещён.'};if(previous.stopPlatform)stop=previous.failure;continue}
  const base={version:'live-basic-cell-v1',key,contractHash,caseId:c.id,questionId:q.id,platform,query:q.query,requestedConfig:measurementConfig(platform)}
  if(stop||!client.isConfigured()){save(path,{...base,state:'skipped',failure:stop??{reason:'unconfigured',message:'Ключ платформы не настроен.'},dashboardUrl:DASHBOARDS[platform]});continue}
  save(path,{...base,state:'started',startedAt:new Date().toISOString()});attempted++
  try{
   const measured=await client.queryMeasured(q.query,measurementSystemPrompt(platform),{signal:AbortSignal.timeout(60000)})
   const quality=responseEligibility(measured.metadata,measured.response),observedAt=new Date().toISOString()
   save(path,{...base,state:'responded',observedAt,responseHash:digest(measured.response),measured,quality})
   consecutive=0
   console.log(JSON.stringify({platform,caseId:c.id,questionId:q.id,state:'responded',quality:quality.status,eligible:quality.mention,characters:measured.response.length}))
  }catch(error){
   const failure=classifyProbeError(error);consecutive++
   const stopPlatform=['payment','quota','authentication','access','rate_limit'].includes(failure.reason)||consecutive>=3
   save(path,{...base,state:'failed',observedAt:new Date().toISOString(),failure,stopPlatform,dashboardUrl:DASHBOARDS[platform]})
   console.log(JSON.stringify({platform,caseId:c.id,questionId:q.id,state:'failed',...failure,stopPlatform}))
   if(stopPlatform)stop=failure
  }
  await new Promise(resolve=>setTimeout(resolve,300))
 }
 statuses.push({platform,attempted,stopped:stop,dashboardUrl:DASHBOARDS[platform]})
}))
const cells=panel.cases.flatMap(c=>platforms.flatMap(platform=>c.questions.map(q=>read(join(out,digest(JSON.stringify([contractHash,c.id,platform,q.id]))+'.json')))))
const summary={version:'live-basic-acquisition-summary-v1',finishedAt:new Date().toISOString(),contractHash,cells:cells.length,responded:cells.filter(r=>r.state==='responded').length,eligible:cells.filter(r=>r.quality?.mention).length,failed:cells.filter(r=>r.state==='failed').length,skipped:cells.filter(r=>r.state==='skipped').length,platforms:statuses,cases:panel.cases.map(c=>({id:c.id,planned:45,eligible:cells.filter(r=>r.caseId===c.id&&r.quality?.mention).length})),tokens:{input:cells.reduce((n,r)=>n+(r.measured?.metadata?.inputTokens??0),0),output:cells.reduce((n,r)=>n+(r.measured?.metadata?.outputTokens??0),0),unknownUsageCells:cells.filter(r=>r.state==='responded'&&(r.measured.metadata.inputTokens==null||r.measured.metadata.outputTokens==null)).length},gateComplete:false}
save(join(out,'summary.json'),summary)
console.log(JSON.stringify(summary))
rmSync(lock,{recursive:true})
