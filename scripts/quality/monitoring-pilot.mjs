#!/usr/bin/env node
// Explicit isolated QA pilot. Default is offline dry-run; never a customer BASIC worker.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
import {pathToFileURL,fileURLToPath} from 'node:url'
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const cases=['gamepark-minsk','viodent-minsk','clickmedia-minsk']
export const stages=['baseline','short','followup','confirmation']
export const pilotPlan={version:'monitoring-live-pilot-v1',pilotId:'geo-monitor-2026-12-14',cases,platform:'CHATGPT',questionsPerCase:5,stages,maxPaidCallbacks:60,reservePerCallbackUsd:0.05,totalReserveUsd:3,minWaveIntervalHours:24,maxOutputTokens:1000,model:'gpt-4o',sdkRetries:0,delivery:false}
export function isolatedPilotTarget(raw){
 if(!raw)throw Error('Explicit GEO_MONITOR_PILOT_DATABASE_URL required')
 const u=new URL(raw)
 if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/kaligeo_monitor_pilot'||u.username!=='geo_monitor_pilot'||!u.password||u.search||u.hash)throw Error('Dedicated loopback geo_monitor_pilot/kaligeo_monitor_pilot only; no production fallback')
 return raw
}
export function pilotApproval(raw,scopeHash,now=new Date()){
 if(raw?.version!=='monitoring-pilot-approval-v1'||raw.pilotId!==pilotPlan.pilotId||raw.planHash!==digest(pilotPlan)||raw.scopeHash!==scopeHash||raw.maxPaidCallbacks!==60||raw.maxReserveUsd!==3||raw.allowPaid!==true||typeof raw.approvedBy!=='string'||raw.approvedBy.trim().length<2||typeof raw.approvalText!=='string'||raw.approvalText.trim().length<20||!Number.isFinite(Date.parse(raw.approvedAt))||Date.parse(raw.approvedAt)>now.getTime()||!Number.isFinite(Date.parse(raw.expiresAt))||Date.parse(raw.expiresAt)<=now.getTime())throw Error('Explicit unexpired exact-plan/scope paid approval required')
 return raw
}
export function waveReady(stage,ledger,now=new Date()){
 if(!stages.includes(stage))throw Error('Unknown pilot stage')
 const completed=ledger.completedStages??{}
 if(completed[stage])return 'already-complete'
 const previous=stage==='short'?'baseline':stage==='followup'?'baseline':stage==='confirmation'?'followup':null
 if(previous&&!completed[previous])throw Error('Prior stage not complete: '+previous)
 if(stage==='followup'||stage==='confirmation'){
  const at=Date.parse(completed[previous]);if(!Number.isFinite(at)||now.getTime()-at<86400000)throw Error('At least 24 elapsed hours since previous full QA wave required')
 }
 return 'ready'
}
function saveAtomic(file,value){const temp=file+'.tmp-'+process.pid;fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});fs.renameSync(temp,file)}
export function reservePilotCallback(ledger,identity,now=new Date()){
 if(ledger.attempts.some(a=>a.identity===identity))throw Error('Already attempted callback; no paid retry, inspect journal/checkpoint')
 if(ledger.attempts.length>=60||(ledger.attempts.length+1)*0.05>3)throw Error('Global 60-callback / $3 conservative reserve exhausted')
 ledger.attempts.push({identity,at:now.toISOString(),reservedUsd:0.05,status:'reserved'})
}
/** Conservative reviewed token envelope, never a provider invoice. */
export function pilotResponseCost(metadata){
 const input=metadata?.inputTokens,output=metadata?.outputTokens
 if(!Number.isSafeInteger(input)||!Number.isSafeInteger(output)||input<0||output<0)return{withinEnvelope:false,conservativeCostUsd:null}
 return{withinEnvelope:input<=835&&output<=1000,conservativeCostUsd:(input*5+output*20)/1000000}
}
function loadTs(){const require=createRequire(import.meta.url),ts=require('typescript');for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8').replace(/import\.meta\.url/g,JSON.stringify(pathToFileURL(f).href)),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f);return require}
export async function executePilot({stage,approvalFile,scopeFile,stateDir,env=process.env}){
 const pilotKey=env.GEO_MONITOR_PILOT_OPENAI_API_KEY
 const target=isolatedPilotTarget(env.GEO_MONITOR_PILOT_DATABASE_URL),repo=fileURLToPath(new URL('../../',import.meta.url))
 if(!approvalFile||!scopeFile||!stateDir)throw Error('Explicit approval/scope/state directory required')
 const scope=JSON.parse(fs.readFileSync(scopeFile,'utf8')),scopeHash=digest(scope),approval=pilotApproval(JSON.parse(fs.readFileSync(approvalFile,'utf8')),scopeHash)
 if(scope.version!=='monitoring-pilot-scope-v1'||scope.cases?.length!==3||scope.cases.some((c,i)=>c.caseId!==cases[i]||c.generatedQueries?.length!==5||c.selectedPlatforms?.join()!=='CHATGPT'))throw Error('Exact three-case five-question CHATGPT scope required')
 // This process never loads dotenv or inherits a production DB. Other integrations are blanked.
 for(const name of Object.keys(process.env))if(/API_KEY|SECRET|TOKEN|DATABASE_URL|DIRECT_URL|RELAY_URL|SHOP_ID|ALFABANK|UPSTASH/.test(name))delete process.env[name]
 if(!pilotKey||pilotKey.includes('[SENSITIVE]'))throw Error('Explicit pilot OpenAI credential required')
 process.env.OPENAI_API_KEY=pilotKey;process.env.DATABASE_URL=target;process.env.MEASUREMENT_JOURNAL_ENABLED='true'
 const require=loadTs(),{approvedMonitoringPanel}=require(repo+'/lib/analysis/monitoring-panel.ts'),{createMeasurementPassport}=require(repo+'/lib/analysis/measurement-passport.ts'),{measurementConfig,measurementSystemPrompt}=require(repo+'/lib/ai-clients/measurement-config.ts')
 const config=measurementConfig('CHATGPT'),system=measurementSystemPrompt('CHATGPT')
 if(config.model!=='gpt-4o'||config.maxOutputTokens!==1000||config.search!==false||config.nativeCitations!==false)throw Error('Adapter request bounds changed')
 if(approval.adapterSha256!==createHash('sha256').update(fs.readFileSync(repo+'/lib/ai-clients/openai.ts')).digest('hex')||approval.systemPromptHash!==createHash('sha256').update(system).digest('hex'))throw Error('Frozen adapter/system request changed')
 for(const c of scope.cases){
  const panel=approvedMonitoringPanel(c.analysisSnapshot,c.generatedQueries)
  if(!panel||panel.cards.length!==5||c.analysisSnapshot.entityMeasurementVersion!==panel.entityMeasurementVersion||c.generatedQueries.some(q=>Buffer.byteLength(q)+Buffer.byteLength(system)>323)||c.analysisSnapshot.measurementPassport?.hash!==createMeasurementPassport(['CHATGPT'],c.generatedQueries).hash)throw Error('Current genuine map/card/coverage approvals, version and bounded passport required: '+c.caseId)
 }
 fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.chmodSync(stateDir,0o700)
 const lock=path.join(stateDir,'execution.lock');fs.writeFileSync(lock,JSON.stringify({pid:process.pid,stage,at:new Date().toISOString()}),{flag:'wx',mode:0o600})
 const ledgerFile=path.join(stateDir,'ledger.json');let prisma,adapter,originalQueryMeasured
 try{
  const ledger=fs.existsSync(ledgerFile)?JSON.parse(fs.readFileSync(ledgerFile,'utf8')):{version:'monitoring-pilot-ledger-v1',pilotId:pilotPlan.pilotId,planHash:digest(pilotPlan),scopeHash,attempts:[],completedStages:{}}
  if(ledger.planHash!==digest(pilotPlan)||ledger.scopeHash!==scopeHash||!Array.isArray(ledger.attempts))throw Error('Checkpoint scope mismatch')
  if(waveReady(stage,ledger)==='already-complete')return {stage,alreadyComplete:true,paidCallbacks:ledger.attempts.length}
  ;({prisma}=require(repo+'/lib/prisma.ts'))
  const {AI_CLIENTS}=require(repo+'/lib/ai-clients/index.ts'),{currentInternalUsage}=require(repo+'/lib/analysis/internal-usage.ts'),{classifyProbeError}=require(repo+'/lib/ai-clients/provider-error.ts')
  adapter=AI_CLIENTS.CHATGPT;originalQueryMeasured=adapter.queryMeasured
  const original=originalQueryMeasured.bind(adapter)
  let currentJobId
  adapter.queryMeasured=async(query,prompt,options)=>{
   if(prompt!==system||!scope.cases.find(c=>currentJobId?.includes(c.caseId))?.generatedQueries.includes(query)||currentInternalUsage()?.jobId!==currentJobId)throw Error('Out-of-plan provider request')
   if(ledger.halted)throw Error('Pilot halted: model identity unknown or changed; no further paid callbacks')
   const counts=await prisma.$queryRaw`SELECT count(*)::int AS calls FROM "AuditJob" a CROSS JOIN LATERAL jsonb_each(COALESCE(a."aiUsage",'{}'::jsonb)) entry WHERE a.source='qa-acceptance' AND a."adminNotes"=${scopeHash} AND a.id LIKE ${pilotPlan.pilotId+'-%'}`
   if(!counts[0]||counts[0].calls<1||counts[0].calls>60)throw Error('Global DB reservation callback limit reached or meter missing')
   const identity=digest([stage,currentJobId,query]);reservePilotCallback(ledger,identity);saveAtomic(ledgerFile,ledger)
   try{const answer=await original(query,prompt,options);const entry=ledger.attempts.find(a=>a.identity===identity);entry.status='returned';entry.responseHash=createHash('sha256').update(answer.response).digest('hex');saveAtomic(path.join(stateDir,'callback-'+identity+'.json'),answer);const model=answer.metadata?.resolvedModel;if(!model||ledger.reportedModel&&ledger.reportedModel!==model)ledger.halted='model-identity-unknown-or-changed';else ledger.reportedModel=model;const cost=pilotResponseCost(answer.metadata);if(!cost.withinEnvelope)ledger.halted='usage-outside-reviewed-cost-envelope';entry.conservativeCostUsd=cost.conservativeCostUsd;saveAtomic(ledgerFile,ledger);return answer}catch(error){const entry=ledger.attempts.find(a=>a.identity===identity);entry.status='failed-or-unknown';entry.failure=classifyProbeError(error);saveAtomic(ledgerFile,ledger);throw error}
  }
  const {measureResponse}=require(repo+'/lib/analysis/measure-response.ts'),{persistMeasuredAnswer}=require(repo+'/lib/analysis/answer-provenance.ts'),{projectEntityAnswers}=require(repo+'/lib/analysis/entity-visibility.ts'),{canonicalReportMetrics}=require(repo+'/lib/report/geo-payload.ts'),{runMonitoringAgent}=require(repo+'/lib/agents/monitoring-agent.ts'),{summarizeModelIdentity}=require(repo+'/lib/analysis/model-identity.ts')
  const results=[]
  for(const c of scope.cases){
   const wave=stage==='short'?'baseline':stage;currentJobId=`${pilotPlan.pilotId}-${wave}-${c.caseId}`
   const snapshot={...c.analysisSnapshot,methodologyVersion:'qa-monitor-pilot-five-question-v1'}
   for(const key of ['answerProvenance','modelIdentity','measurementDiagnostics','monitoringResult','acquisitionSelection'])delete snapshot[key]
   let job=await prisma.auditJob.findUnique({where:{id:currentJobId}})
   if(job&&(job.source!=='qa-acceptance'||digest(job.generatedQueries)!==digest(c.generatedQueries)||job.adminNotes!==scopeHash))throw Error('Existing QA job conflict')
   if(!job){if(stage==='short')throw Error('Baseline job missing');job=await prisma.auditJob.create({data:{id:currentJobId,status:'EXECUTING_QUERIES',tier:'BASIC',clientEmail:`geo-qa+${c.caseId}@kaligeo.invalid`,websiteUrl:c.websiteUrl,companyName:c.companyName,niche:c.niche,market:'by',competitors:[],reportToken:randomBytes(32).toString('hex'),selectedPlatforms:['CHATGPT'],source:'qa-acceptance',emailOptOut:true,adminNotes:scopeHash,aiBudgetUsd:3,generatedQueries:c.generatedQueries,analysisSnapshot:snapshot}})}
   if(stage==='short'){
    const result=await runMonitoringAgent(currentJobId,pilotPlan.pilotId)
    results.push(result);saveAtomic(path.join(stateDir,stage+'-'+c.caseId+'.json'),result)
    if(result.coverage!==1)throw Error('Incomplete short wave; no paid retry')
   }else{
    for(const query of c.generatedQueries){
     const answer=await measureResponse(currentJobId,'CHATGPT',query,0,'audit'),id='qa-answer-'+digest([currentJobId,query])
     if(ledger.halted)throw Error('Reported model unknown or changed; raw journal retained, no further paid callbacks')
     const projected=projectEntityAnswers([{id,platform:'CHATGPT',query,response:answer.response,brandMentioned:false,positionScore:0,sentiment:'not_measured'}],snapshot.questionCards)[0]
     if(!projected)throw Error('No approved answer rule')
     await persistMeasuredAnswer({...projected,jobId:currentJobId,createdAt:answer.observedAt,competitors:[],sources:[]},answer.measurement)
    }
    const observations=await prisma.measurementObservation.findMany({where:{jobId:currentJobId,runKey:'audit',trial:0}})
    const modelIdentity=summarizeModelIdentity(['CHATGPT'],c.generatedQueries,snapshot.measurementPassport.hash,observations)
    await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set("analysisSnapshot",'{modelIdentity}',${JSON.stringify(modelIdentity)}::jsonb) WHERE id=${currentJobId}`
    const fresh=await prisma.auditJob.findUniqueOrThrow({where:{id:currentJobId},include:{queryResults:true,report:true}})
    const metrics=canonicalReportMetrics({...fresh,status:'COMPLETED'});if(!metrics.projection||fresh.queryResults.length!==5)throw Error('Incomplete canonical QA projection')
    const p=metrics.projection
    await prisma.$transaction(async tx=>{await tx.report.upsert({where:{jobId:currentJobId},update:{},create:{id:'qa-report-'+currentJobId,jobId:currentJobId,visibilityScores:p.visibilityScores,competitorMatrix:[],weakPoints:[],actionPlan:p.actionPlan,overallScore:p.overallScore}});if(fresh.status!=='COMPLETED')await tx.auditJob.update({where:{id:currentJobId},data:{status:'COMPLETED',completedAt:new Date()}})},{maxWait:10000,timeout:30000})
    results.push({jobId:currentJobId,score:p.overallScore,answers:5})
   }
  }
  ledger.completedStages[stage]=new Date().toISOString();saveAtomic(ledgerFile,ledger);saveAtomic(path.join(stateDir,stage+'-complete.json'),{stage,results,paidCallbacks:ledger.attempts.length})
  return {stage,complete:true,paidCallbacks:ledger.attempts.length,results}
 }finally{if(adapter&&originalQueryMeasured)adapter.queryMeasured=originalQueryMeasured;if(prisma)await prisma.$disconnect();fs.unlinkSync(lock)}
}
async function main(){
 const args=process.argv.slice(2)
 if(!args.length||args[0]==='--dry-run'){console.log(JSON.stringify({execute:false,plan:pilotPlan,planHash:digest(pilotPlan),prerequisites:['explicit paid approval','genuinely approved exact scope snapshots','dedicated loopback DB schema','explicit pilot API key','persistent private checkpoint directory'],aiCalls:0,databaseWrites:0,email:false},null,2));return}
 if(args[0]!=='--execute'||args.length!==5)throw Error('Usage: monitoring-pilot.mjs [--dry-run] | --execute STAGE APPROVAL.json SCOPE.json STATE_DIR')
 console.log(JSON.stringify(await executePilot({stage:args[1],approvalFile:args[2],scopeFile:args[3],stateDir:args[4],env:{...process.env}})))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error('Pilot refused or incomplete; inspect private checkpoint. No automatic retry.');process.exitCode=1})
