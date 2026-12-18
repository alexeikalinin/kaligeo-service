#!/usr/bin/env node
// Explicit, create-only QA import. Never invokes AI, queues, payment or email.
import fs from 'node:fs'
import {createRequire} from 'node:module'
import {createHash,randomBytes} from 'node:crypto'
import {fileURLToPath,pathToFileURL} from 'node:url'
import path from 'node:path'
import dotenv from 'dotenv'
import pg from 'pg'
const root=fileURLToPath(new URL('../../',import.meta.url)),require=createRequire(import.meta.url),ts=require('typescript')
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8').replace(/import\.meta\.url/g,JSON.stringify(pathToFileURL(f).href)),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f)
const {canonicalReportMetrics}=require(path.join(root,'lib/report/geo-payload.ts'))
const dir=path.join(root,'.geo-pilot-local/basic-complete-2026-12-09'),read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))
const source='geo-basic-acceptance-2026-12-09',cases=['gamepark-minsk','viodent-minsk','clickmedia-minsk']
const imports=cases.map((name,i)=>{
 const job=read(name+'-report-input.json'),presentation=read(name+'-presentation.json'),metrics=canonicalReportMetrics(job)
 if(job.id!==`live-basic-selected-${name}-2026-12-09`||job.tier!=='BASIC'||job.status!=='COMPLETED'||job.queryResults.length!==45||!metrics.projection||presentation.eligibleAnswerCount!==45||metrics.projection.overallScore!==[33,4,0][i])throw Error('Source acceptance mismatch: '+name)
 const hash=createHash('sha256').update(JSON.stringify(job)).digest('hex')
 return {name,job,presentation,projection:metrics.projection,hash}
})
const execute=process.argv.includes('--execute')
if(process.argv.slice(2).some(a=>a!=='--execute'))throw Error('Usage: import-basic-admin.mjs [--execute]')
console.log(JSON.stringify({mode:execute?'execute':'offline-dry-run',source,jobs:imports.map(x=>({id:x.job.id,answers:45,score:x.projection.overallScore,sourceHash:x.hash})),aiCalls:0,email:false,payment:false}))
if(!execute)process.exit(0)
const env={};for(const f of ['.env','.env.local','.env.keys.local'])if(fs.existsSync(f))Object.assign(env,dotenv.parse(fs.readFileSync(f)))
const connectionString=process.env.GEO_ADMIN_IMPORT_DATABASE_URL||env.DATABASE_URL
if(!connectionString||connectionString.includes('[SENSITIVE]'))throw Error('Usable DB credential unavailable')
const pool=new pg.Pool({connectionString,connectionTimeoutMillis:15000,statement_timeout:20000,application_name:'geo-create-only-basic-qa-import'})
const client=await pool.connect(),receipt=[]
try{
 await client.query('BEGIN')
 await client.query("SET LOCAL lock_timeout='5s'")
 for(const x of imports){
  const j=x.job,existing=await client.query('SELECT source,"adminNotes" FROM "AuditJob" WHERE id=$1 FOR UPDATE',[j.id])
  const marker=`sourceHash=${x.hash}`
  if(existing.rowCount){
   if(existing.rows[0].source!==source||!existing.rows[0].adminNotes?.includes(marker))throw Error('Existing job conflict: '+j.id)
   const counts=await client.query('SELECT (SELECT count(*)::int FROM "QueryResult" WHERE "jobId"=$1) answers,(SELECT count(*)::int FROM "Report" WHERE "jobId"=$1) reports',[j.id])
   if(counts.rows[0].answers!==45||counts.rows[0].reports!==1)throw Error('Existing import incomplete')
   receipt.push({id:j.id,action:'already-present'});continue
  }
  await client.query(`INSERT INTO "AuditJob" (id,status,tier,"clientEmail","websiteUrl","companyName",niche,competitors,"reportToken","selectedPlatforms","createdAt","updatedAt","completedAt",market,source,"emailOptOut","adminNotes","analysisSnapshot","generatedQueries") VALUES ($1,'COMPLETED','BASIC',$2,$3,$4,$5,$6,$7,$8::"Platform"[],$9,NOW(),$10,$11,$12,true,$13,$14::jsonb,$15::jsonb)`,[j.id,`geo-qa+${x.name}@kaligeo.invalid`,j.websiteUrl,j.companyName,j.niche,j.competitors,randomBytes(32).toString('hex'),j.selectedPlatforms,j.createdAt,j.completedAt,j.market,source,`QA: реальный BASIC, замеры 8–9 декабря 2026; импорт без worker/оплаты/рассылки. GEO update: 31/40 — 78%. ${marker}`,JSON.stringify(j.analysisSnapshot),JSON.stringify(j.generatedQueries)])
  for(const r of j.queryResults)await client.query(`INSERT INTO "QueryResult" (id,"jobId",platform,query,response,"brandMentioned",competitors,sources,sentiment,"positionScore","createdAt") VALUES ($1,$2,$3::"Platform",$4,$5,$6,$7,$8,$9,$10,$11)`,[r.id,j.id,r.platform,r.query,r.response,r.brandMentioned,r.competitors,r.sources,r.sentiment,r.positionScore,r.createdAt])
  const p=x.projection,matrix=x.presentation.alternatives.map(a=>({name:a.name,platforms:a.platforms,mentionCount:a.mentions}))
  await client.query(`INSERT INTO "Report" (id,"jobId","visibilityScores","competitorMatrix","weakPoints","actionPlan","overallScore") VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb,$7)`,['report-'+j.id,j.id,JSON.stringify(p.visibilityScores),JSON.stringify(matrix),JSON.stringify(p.weakPoints),JSON.stringify(p.actionPlan),p.overallScore])
  receipt.push({id:j.id,action:'created',answers:45,score:p.overallScore,sourceHash:x.hash})
 }
 await client.query('COMMIT')
 const out=path.join(root,'.geo-pilot-local/admin-basic-import-2026-12-14');fs.mkdirSync(out,{recursive:true,mode:0o700})
 fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify({at:new Date().toISOString(),source,receipt},null,2),{mode:0o600})
 console.log(JSON.stringify({committed:true,receipt}))
}catch(e){await client.query('ROLLBACK');throw e}finally{client.release();await pool.end()}
