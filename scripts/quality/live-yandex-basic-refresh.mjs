#!/usr/bin/env node
// Explicitly approved 2026-12-09: one smoke + at most 45 replacement Yandex cells.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdirSync,existsSync,chmodSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import dotenv from 'dotenv'
if(!process.argv.includes('--execute')||!process.argv.includes('--allow-paid'))throw Error('Explicit paid execution flags required')
const root=fileURLToPath(new URL('../../',import.meta.url)),require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f)
const read=path=>JSON.parse(readFileSync(path,'utf8')),hash=text=>createHash('sha256').update(text).digest('hex')
const local={};for(const f of ['.env','.env.local','.env.keys.local'])if(existsSync(join(root,f)))Object.assign(local,dotenv.parse(readFileSync(join(root,f))))
for(const key of ['YANDEX_RELAY_URL','YANDEX_RELAY_SECRET'])if(local[key])process.env[key]=local[key]
process.env.DATABASE_URL='postgresql://unused:unused@127.0.0.1:1/no_database_calls'
const {yandexgptClient}=require(join(root,'lib/ai-clients/yandexgpt.ts'))
const {responseEligibility}=require(join(root,'lib/ai-clients/response-metadata.ts'))
const {measurementConfig,measurementSystemPrompt}=require(join(root,'lib/ai-clients/measurement-config.ts'))
const {classifyProbeError}=require(join(root,'lib/ai-clients/provider-error.ts'))
const panel=read(join(root,'docs/quality/pilots/gamepark-viodent-clickmedia-panel-2026-12-08.json'))
const approval=read(join(root,'docs/quality/pilots/gamepark-viodent-clickmedia-question-approval-2026-12-08.json'))
if(approval.draftContentHash!==panel.contentHash||approval.decision!=='accepted'||panel.cases.length!==3||panel.cases.some(c=>c.questions.length!==15))throw Error('BASIC scope changed')
const dir=join(root,'.geo-pilot-local/basic-yandex-refresh-2026-12-09');mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700)
const save=(name,data)=>{const path=join(dir,name);writeFileSync(path,JSON.stringify(data,null,2)+'\n',{mode:0o600});chmodSync(path,0o600)}
const lock=join(dir,'.running');mkdirSync(lock,{mode:0o700})
if(!existsSync(join(dir,'authorization.json')))save('authorization.json',{date:'2026-12-09',source:'explicit-user-message',statement:'Разрешаю relay и 46 запросов',maximumRequests:46,smoke:1,surveyCells:45,platform:'YANDEXGPT',panelHash:panel.contentHash,relayRelease:'geo-update-31-of-40-78pct-relay-2026-12-09'})
const systemPrompt=measurementSystemPrompt('YANDEXGPT'),requestedConfig=measurementConfig('YANDEXGPT')
async function call(name,base,query){
 const path=join(dir,name)
 if(existsSync(path)){const previous=read(path);if(previous.state==='started')throw Error('Unresolved prior paid attempt: no automatic retry');return previous}
 save(name,{...base,state:'started',query,startedAt:new Date().toISOString(),requestedConfig,systemPromptHash:hash(systemPrompt)})
 try{
  const measured=await yandexgptClient.queryMeasured(query,systemPrompt,{signal:AbortSignal.timeout(60000)})
  const record={...base,state:'responded',query,observedAt:new Date().toISOString(),requestedConfig,systemPromptHash:hash(systemPrompt),responseHash:hash(measured.response),measured,quality:responseEligibility(measured.metadata,measured.response)}
  save(name,record);console.log(JSON.stringify({caseId:base.caseId??'smoke',questionId:base.questionId??'smoke',state:record.state,quality:record.quality.status,eligible:record.quality.mention,model:measured.metadata.resolvedModel}));return record
 }catch(error){const record={...base,state:'failed',query,observedAt:new Date().toISOString(),failure:classifyProbeError(error)};save(name,record);return record}
}
const smoke=await call('smoke.json',{version:'yandex-relay-live-smoke-v1'},'Сколько будет 2 + 2? Ответь одним числом.')
const smokeMetadata=smoke.measured?.metadata
if(!smoke.quality?.mention||!smokeMetadata?.resolvedModel||smokeMetadata.inputTokens==null||smokeMetadata.outputTokens==null){save('summary.json',{smokePassed:false,reason:smoke.failure??'Metadata contract remains incomplete',surveyCalls:0,gateComplete:false});rmSync(lock,{recursive:true});console.log('Smoke contract incomplete; no survey requests sent');process.exitCode=1}
else{
 const records=[];let stopped=null
 for(const c of panel.cases)for(const q of c.questions){
  const key=hash(JSON.stringify([panel.contentHash,c.id,'YANDEXGPT',q.id,'metadata-refresh-2026-12-09'])),name=key+'.json'
  if(stopped&&!existsSync(join(dir,name))){const record={version:'live-basic-cell-v1',key,caseId:c.id,questionId:q.id,platform:'YANDEXGPT',state:'skipped',query:q.query,failure:stopped};save(name,record);records.push(record);continue}
  const record=await call(name,{version:'live-basic-cell-v1',key,caseId:c.id,questionId:q.id,platform:'YANDEXGPT',run:'metadata-refresh-2026-12-09',panelHash:panel.contentHash},q.query);records.push(record)
  if(record.state==='failed')stopped=record.failure
  await new Promise(resolve=>setTimeout(resolve,300))
 }
 save('summary.json',{version:'yandex-basic-refresh-summary-v1',finishedAt:new Date().toISOString(),smokePassed:true,cells:records.length,responded:records.filter(r=>r.state==='responded').length,eligible:records.filter(r=>r.quality?.mention).length,failed:records.filter(r=>r.state==='failed').length,skipped:records.filter(r=>r.state==='skipped').length,reportedModels:[...new Set(records.map(r=>r.measured?.metadata?.resolvedModel).filter(Boolean))],gateComplete:false})
 console.log(JSON.stringify(read(join(dir,'summary.json'))));rmSync(lock,{recursive:true})
}
