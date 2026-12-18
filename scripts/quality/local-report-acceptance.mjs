#!/usr/bin/env node
import {createServer} from 'node:net'
import {spawn,spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,symlinkSync,existsSync,chmodSync,openSync,closeSync,rmSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {Pool} from 'pg'
import {localReportFixture,localAspectReportFixture,seedLocalReport} from './local-report-fixture.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
export function localReportTarget(raw){
 if(!raw)throw Error('Explicit GEO_TEST_DATABASE_URL required; no production fallback')
 const u=new URL(raw)
 if(u.protocol!=='postgresql:'||u.hostname!=='127.0.0.1'||u.username!=='geo_test'||u.password!=='local_test_only'||u.pathname!=='/kaligeo_geo_test'||!u.port||u.search||u.hash)throw Error('Only dedicated loopback QA PostgreSQL is allowed')
 return raw
}
const check=(condition,message)=>{if(!condition)throw Error(message)}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const require=createRequire(import.meta.url)

// Match Node's request overloads: URL fields are merged with the second options
// object, hostname wins over host, and options without either use localhost.
export function localHttpHost(input,options){
 let resolved
 if(typeof input==='string'||input instanceof URL){
  const url=new URL(input)
  if(!['http:','https:'].includes(url.protocol))throw Error('Unsupported HTTP protocol')
  resolved={hostname:url.hostname,...(options&&typeof options==='object'?options:{})}
 }else if(input&&typeof input==='object')resolved=input
 else throw Error('Unsupported HTTP request arguments')
 const host=resolved.hostname||resolved.host||'localhost'
 if(typeof host!=='string')throw Error('Invalid HTTP host')
 return host.toLowerCase()
}
export function localFetchHost(input){
 const url=new URL(input?.url??input)
 if(url.protocol==='data:')return 'non-network:data:'
 if(!['http:','https:'].includes(url.protocol))throw Error('Unsupported fetch protocol')
 return url.hostname.toLowerCase()
}
export function localNetworkGuard(){
 return `const fs=require('node:fs');const localHttpHost=${localHttpHost.toString()};const localFetchHost=${localFetchHost.toString()};function record(file,entry){fs.appendFileSync(file,JSON.stringify(entry)+'\\n',{mode:0o600});}function verify(resolve,kind){let host;try{host=resolve()}catch(error){record(process.env.GEO_LOCAL_REPORT_BLOCK_LOG,{kind,reason:'invalid-or-unsupported-target',stack:new Error().stack});throw error;}if(host==='non-network:data:'){record(process.env.GEO_LOCAL_REPORT_NON_NETWORK_LOG,{kind,protocol:'data:',stack:new Error().stack});return;}if(['127.0.0.1','localhost','[::1]','::1'].includes(host))return;record(process.env.GEO_LOCAL_REPORT_BLOCK_LOG,{host,kind});throw Error('External HTTP disabled for local report QA');}for(const name of ['node:http','node:https']){const mod=require(name);for(const method of ['request','get']){const original=mod[method];mod[method]=function(...args){verify(()=>localHttpHost(args[0],args[1]),name+'.'+method);return original.apply(this,args)}}}require('node:module').syncBuiltinESMExports();const originalFetch=global.fetch;global.fetch=function(...args){verify(()=>localFetchHost(args[0]),'fetch');return originalFetch.apply(this,args)};`
}

export function localReportAspectMode(value){
 if(value===undefined||value==='')return false
 if(value!=='enabled')throw Error('GEO_LOCAL_REPORT_ASPECT_MODE must be enabled or unset')
 return true
}

/** Assert the real public API projection without allowing private extraction evidence. */
export function assertLocalAspectProjection(data,fixture,{enabled,drift=false}){
 if(fixture.privateAspectMarker)check(!JSON.stringify(data).includes(fixture.privateAspectMarker),'Forged private aspect marker leaked into report API')
 const aspect=data?.geoPayload?.evidence?.aspectSentiment
 if(!enabled){check(aspect===null||aspect===undefined,'Aspect publication enabled in default-off runtime');return}
 check(aspect?.version==='aspect-publication-v1'&&aspect.state===(drift?'partial':'pending'),'Aspect publication not recomputed from current eligible answers')
 check(typeof aspect.scopeHash==='string'&&typeof aspect.answerSetHash==='string'&&aspect.groups?.length===fixture.platforms.length,'Aspect scope/group identity missing')
 const encoded=JSON.stringify(aspect)
 check(!encoded.includes(fixture.privateAspectMarker)&&!Object.values(aspect.groups).some(group=>group.aspects?.some(metric=>Object.values(metric).includes(999))),'Forged saved aspect evidence/counters leaked')
 for(const field of ['entries','diagnostic','quote','response','sourceEvidence','query','names'])check(!new RegExp(`"${field}"\\s*:`).test(encoded),'Private aspect extraction fields leaked')
 for(const group of aspect.groups){
  check(fixture.platforms.includes(group.platform)&&group.entityId==='company'&&group.audienceId==='buyers'&&group.metric==='company','Unexpected aspect group scope')
  check(group.aspects?.length===4,'Aspect dimensions missing')
  for(const metric of group.aspects){
   check(metric.positiveAnswerShare?.value===null&&metric.positiveAnswerShare.state==='not_admitted'&&metric.admission?.status==='pending'&&metric.admission.artifactHash===null&&metric.admission.protocolHash===null,'Unreviewed aspect published as admitted numeric metric')
   check(metric.plannedAnswers===2,'Aspect planned denominator mismatch')
  }
  const delivery=group.aspects.find(metric=>metric.aspect==='delivery'),unavailable=drift&&group.platform==='CHATGPT'?1:0
  check(delivery?.unavailableAnswers===unavailable&&delivery.eligibleAnswers===2-unavailable&&delivery.conflictingAnswers===1-unavailable&&delivery.positiveAnswers===0&&delivery.negativeAnswers===0&&delivery.targetAbsentAnswers===1&&delivery.numerator===0&&delivery.denominator===1-unavailable,'Aspect answer counters were not freshly recomputed')
 }
}

export async function runLocalReportAcceptance(env=process.env){
 const raw=localReportTarget(env.GEO_TEST_DATABASE_URL),aspectEnabled=localReportAspectMode(env.GEO_LOCAL_REPORT_ASPECT_MODE)
 check(existsSync(join(root,'.next/BUILD_ID')),'Build the current app before this check')
 const buildId=readFileSync(join(root,'.next/BUILD_ID'),'utf8').trim()
 check(buildId.length>0,'Current build has no identity')
 const dir=mkdtempSync(join(tmpdir(),'kaligeo-report-runtime-'))
 const parent=join(root,'.geo-pilot-local');mkdirSync(parent,{recursive:true,mode:0o700})
 const out=mkdtempSync(join(parent,'local-report-acceptance-'));chmodSync(out,0o700)
 const save=(name,value)=>writeFileSync(join(out,name),typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
 const pool=new Pool({connectionString:raw,application_name:'kaligeo-local-report-qa',connectionTimeoutMillis:30000,statement_timeout:60000})
 let server,browser,exitPromise,browserBlockedRequests=0
 const checks=[]
 try{
  const identity=await pool.query('SELECT current_database() AS db,current_user AS usr')
  check(identity.rows[0]?.db==='kaligeo_geo_test'&&identity.rows[0]?.usr==='geo_test','Unexpected QA database identity')
  const objects=await pool.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' UNION ALL SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public'")
  check(objects.rowCount===0,'QA database must be empty; create a fresh disposable container')
  const generated=spawnSync(process.execPath,[join(root,'node_modules/prisma/build/index.js'),'migrate','diff','--from-empty','--to-schema','prisma/schema.prisma','--script','--config','scripts/quality/prisma-qa.config.ts'],{cwd:root,env:{PATH:env.PATH,GEO_TEST_DATABASE_URL:raw,DATABASE_URL:raw,DIRECT_URL:raw,CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1'},encoding:'utf8',timeout:60000})
  check(generated.status===0&&generated.stdout.includes('CREATE TABLE "AuditJob"'),'QA schema generation failed')
  const legacy=generated.stdout.split(';').filter(part=>!['"MeasurementObservation"','"MeasurementAttempt"','"ImplementationJournal"'].some(name=>part.includes(name))).join(';')
  await pool.query(legacy)
  for(const file of ['measurement-journal-v1.sql','implementation-journal-v1.sql'])await pool.query(readFileSync(join(root,'docs/quality',file),'utf8'))
  const fixture=aspectEnabled?localAspectReportFixture():localReportFixture();save('fixture.json',{...fixture,source:'qa-acceptance',synthetic:true});await seedLocalReport(pool,fixture)
  // No .env file exists in this isolated cwd. Only runtime build/public/dependencies are linked.
  for(const name of ['.next','node_modules','public'])symlinkSync(join(root,name),join(dir,name),'dir')
  writeFileSync(join(dir,'package.json'),JSON.stringify({name:'kaligeo-local-report-qa',private:true}))
  const port=await new Promise((resolve,reject)=>{const probe=createServer();probe.once('error',reject);probe.listen(0,'127.0.0.1',()=>{const address=probe.address();probe.close(error=>error?reject(error):resolve(address.port))})})
  const base=`http://127.0.0.1:${port}`,blocked=join(out,'blocked-hosts.jsonl'),guard=join(dir,'network-guard.cjs')
  writeFileSync(guard,localNetworkGuard(),{mode:0o600})
  const nonNetworkLog=join(out,'non-network-fetches.jsonl')
  const childEnv={PATH:env.PATH,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',VERCEL_ENV:'preview',NODE_OPTIONS:`--require ${guard}`,GEO_LOCAL_REPORT_BLOCK_LOG:blocked,GEO_LOCAL_REPORT_NON_NETWORK_LOG:nonNetworkLog}
  for(const line of readFileSync(join(root,'config/staging-runtime.env.example'),'utf8').split(/\r?\n/)){const match=/^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line);if(match)childEnv[match[1]]=match[2]}
  Object.assign(childEnv,{DATABASE_URL:raw,DIRECT_URL:raw,MEASUREMENT_JOURNAL_ENABLED:'true',ASPECT_SENTIMENT_ENABLED:String(aspectEnabled),UPSTASH_REDIS_REST_URL:'',UPSTASH_REDIS_REST_TOKEN:''})
  const log=openSync(join(out,'server.log'),'wx',0o600)
  server=spawn(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'start',dir,'--hostname','127.0.0.1','--port',String(port)],{cwd:dir,env:childEnv,stdio:['ignore',log,log]});closeSync(log)
  exitPromise=new Promise(resolve=>server.once('exit',resolve));server.once('error',()=>{})
  const dataPath=`/api/report/data/${fixture.id}?token=${fixture.token}`,reportPath=`/report/${fixture.id}?token=${fixture.token}`
  const fetchLocal=(url,options={})=>fetch(base+url,{redirect:'manual',signal:AbortSignal.timeout(60000),...options})
  let ready=false
  for(let i=0;i<60;i++){
   check(server.exitCode===null,'Local Next server exited before readiness')
   try{const response=await fetchLocal(dataPath,{signal:AbortSignal.timeout(1000)});if(response.status===200&&(await response.json()).companyName===fixture.name){ready=true;break}}catch{}
   await sleep(500)
  }
  check(ready,'Local Next/QA database readiness timeout')
  const response=await fetchLocal(dataPath),data=await response.json(),fingerprint=response.headers.get('x-geo-report-fingerprint')
  check(data.ready===true&&data.reportState==='measured'&&data.report.overallScore===50&&data.geoPayload.discovery.mention.numerator===2&&data.geoPayload.discovery.mention.denominator===4,'Canonical QA oracle mismatch')
  check(fingerprint===data.geoPayload.fingerprint&&/^[a-f0-9]{64}$/.test(fingerprint??''),'Data fingerprint missing')
  checks.push('real-data-route-and-canonical-2-of-4')
  assertLocalAspectProjection(data,fixture,{enabled:aspectEnabled})
  checks.push(aspectEnabled?'actual-aspect-publication-pending-with-no-private-evidence':'actual-aspect-default-off')
  if(aspectEnabled){
   const changedRow=fixture.rows[0]
   await pool.query('UPDATE "QueryResult" SET response=$2 WHERE id=$1',[changedRow.id,changedRow.response+' QA-SYNTHETIC provenance drift'])
   const driftResponse=await fetchLocal(dataPath),driftData=await driftResponse.json()
   check(driftResponse.status===200&&driftData.report.overallScore===50,'Aspect drift changed the literal-mention report')
   assertLocalAspectProjection(driftData,fixture,{enabled:true,drift:true})
   check(driftResponse.headers.get('x-geo-report-fingerprint')!==fingerprint&&driftData.geoPayload.evidence.aspectSentiment.answerSetHash!==data.geoPayload.evidence.aspectSentiment.answerSetHash,'Current aspect drift retained stale fingerprint/answer set')
   await pool.query('UPDATE "QueryResult" SET response=$2 WHERE id=$1',[changedRow.id,changedRow.response])
   const restoredResponse=await fetchLocal(dataPath),restored=await restoredResponse.json()
   assertLocalAspectProjection(restored,fixture,{enabled:true})
   check(restoredResponse.headers.get('x-geo-report-fingerprint')===fingerprint,'Restored aspect report has unstable fingerprint')
   checks.push('actual-aspect-answer-provenance-drift-and-restoration')
  }
  const web=await fetchLocal(reportPath),webHtml=await web.text()
  check(web.status===200&&webHtml.includes(fixture.name)&&webHtml.includes(fingerprint),'Current web report missing QA identity/fingerprint')
  checks.push('real-next-report-page')
  const wrong=await fetchLocal(`/api/report/data/${fixture.id}?token=wrong`);check(wrong.status===401,'Wrong token admitted');checks.push('wrong-token-rejected')
  const exported={}
  for(const format of ['html','pdf','pptx']){
   const result=await fetchLocal(`/api/report/${fixture.id}/download-${format}?token=${fixture.token}`),body=Buffer.from(await result.arrayBuffer())
   check(result.status===200&&result.headers.get('x-geo-report-fingerprint')===fingerprint&&result.headers.get('cache-control')?.includes('no-store'),`Export contract mismatch: ${format}`)
   const mime={html:'text/html',pdf:'application/pdf',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}[format]
   check(result.headers.get('content-type')?.startsWith(mime)&&result.headers.get('content-disposition')?.startsWith('attachment;'),`Export MIME/attachment mismatch: ${format}`)
   if(format==='html')check(body.toString('utf8').includes(fingerprint)&&body.toString('utf8').includes(fixture.name)&&(!aspectEnabled||!body.toString('utf8').includes(fixture.privateAspectMarker)),'HTML content mismatch/private aspect marker leaked')
   if(format==='pdf')check(body.subarray(0,5).toString()==='%PDF-'&&body.length>1000,'Actual PDF rendering failed')
   if(format==='pptx')check(body.readUInt32LE(0)===0x04034b50,'Actual PPTX rendering failed')
   save(`current.${format}`,body);exported[format]={bytes:body.length,fingerprint};checks.push(`actual-${format}-export`)
  }
  // Inspect the actual PPTX XML, rather than assuming matching headers imply matching contents.
  const JSZip=require(require.resolve('jszip',{paths:[dirname(require.resolve('pptxgenjs'))]}))
  const zip=await JSZip.loadAsync(readFileSync(join(out,'current.pptx')))
  const xml=(await Promise.all(Object.keys(zip.files).filter(name=>/^ppt\/slides\/slide\d+\.xml$/.test(name)).map(name=>zip.file(name).async('string')))).join('\n')
  check(xml.includes(fingerprint)&&xml.includes(fixture.name)&&/<a:t>50<\/a:t>/.test(xml),'PPTX content mismatch')
  if(aspectEnabled)check(!xml.includes(fixture.privateAspectMarker),'Forged private aspect marker leaked into PPTX')
  checks.push('actual-pptx-fingerprint-qa-identity-and-canonical-score')
  let pdfTextInspection='not-run-pdftotext-unavailable'
  const extracted=spawnSync('pdftotext',['-layout',join(out,'current.pdf'),'-'],{encoding:'utf8',timeout:15000})
  if(extracted.status===0){check(extracted.stdout.includes(fingerprint)&&extracted.stdout.includes(fixture.name),'PDF text content mismatch');pdfTextInspection='passed';checks.push('actual-pdf-text-fingerprint-and-qa-identity')}
  for(const path of ['/pricing','/report/demo']){
   // Node fetch may normalize Host to the URL authority; exercise the actual BY
   // HTTP Host explicitly while still connecting only to this loopback server.
   const request=spawnSync('curl',['--silent','--show-error','--max-time','20','--header','Host: app.kaligeo.by','--write-out','\n%{http_code}',base+path],{encoding:'utf8',timeout:25000,maxBuffer:4_000_000})
   const boundary=request.stdout.lastIndexOf('\n'),html=request.stdout.slice(0,boundary),status=request.stdout.slice(boundary+1).trim()
   save(path==='/pricing'?'by-pricing.html':'by-basic-demo.html',html)
   check(request.status===0&&status==='200'&&html.includes('149 BYN')&&!html.includes('175 BYN'),`BASIC BY offer mismatch at ${path} (HTTP ${status})`)
  }
  checks.push('real-next-basic-pricing-and-demo-canonical-by-price')
  if(env.GEO_BROWSER_TEST_RUNTIME){
   const {chromium}=require(env.GEO_BROWSER_TEST_RUNTIME);browser=await chromium.launch({headless:true,chromiumSandbox:true})
   const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:900}})
   await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith('data:')||new URL(url).origin===base)return route.continue();browserBlockedRequests++;return route.abort()})
   await context.routeWebSocket('**/*',socket=>socket.close())
   const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message))
   await page.goto(base+'/report/demo');await page.getByRole('link',{name:'Посмотреть все 45 ответов',exact:true}).waitFor()
   // ScoreRing animates from zero for 800ms. Inspect the settled value rather
   // than mistaking a first-frame screenshot for an inconsistent headline.
   await page.locator('svg[width="136"] text').filter({hasText:/^33$/}).waitFor({timeout:5000})
   await page.getByText('15 / 45 запросов',{exact:true}).waitFor({timeout:5000})
   check((await page.locator('body').innerText()).includes('15 из 45 ответов (33%)'),'BASIC demo headline disagrees with its answer summary')
   checks.push('actual-browser-basic-settled-score-33-and-15-of-45')
   await page.screenshot({path:join(out,'browser-basic-demo.png')})
   check(errors.length===0,'BASIC demo browser render/hydration error');checks.push('actual-browser-basic-demo-full-45-answer-journal')
   await page.goto(base+reportPath);await page.getByText('50% (2/4)',{exact:false}).first().waitFor();await page.screenshot({path:join(out,'browser-current.png')})
   check(errors.length===0,'Current browser report page error');checks.push('actual-browser-current-report')
   await pool.query('DELETE FROM "QueryResult" WHERE id=$1',[fixture.rows[0].id])
   await page.reload();await page.getByText('Панель неполна.',{exact:false}).first().waitFor();await page.screenshot({path:join(out,'browser-partial.png')})
   check(errors.length===0,'Partial browser report page error');checks.push('actual-browser-partial-report')
  }else await pool.query('DELETE FROM "QueryResult" WHERE id=$1',[fixture.rows[0].id])
  const partial=await fetchLocal(dataPath),partialData=await partial.json(),partialFingerprint=partial.headers.get('x-geo-report-fingerprint')
  check(partial.status===409&&partialData.geoPayload?.state==='partial'&&partialData.geoPayload.discovery.mention.value===null&&partialFingerprint!==fingerprint,'Missing answer became a score or retained stale fingerprint')
  assertLocalAspectProjection(partialData,fixture,{enabled:aspectEnabled,drift:aspectEnabled})
  checks.push('database-missing-answer-invalidates-current-score')
  const partialPage=await fetchLocal(reportPath),partialHtml=await partialPage.text()
  check(partialPage.status===200&&partialHtml.includes('Панель неполна.')&&partialHtml.includes('N/A'),'Partial web state missing')
  checks.push('real-next-partial-page')
  for(const format of ['html','pdf','pptx']){const result=await fetchLocal(`/api/report/${fixture.id}/download-${format}?token=${fixture.token}`);check(result.status===409&&result.headers.get('x-geo-report-fingerprint')===partialFingerprint,`Incomplete ${format} exported`);checks.push(`partial-${format}-blocked`)}
  // An intentional BASIC provider failure has no completed Report row, yet its
  // authenticated partial result must remain inspectable without publishing a score.
  const diagnostics=[{platform:'CHATGPT',failures:[{reason:'payment',error:'QA safe billing diagnostic'}]}]
  await pool.query(`UPDATE "AuditJob" SET tier='BASIC',status='FAILED',"completedAt"=NULL,"executionDiagnostics"=$2::jsonb,"analysisSnapshot"=jsonb_set("analysisSnapshot",'{partialAudit}','{"version":"basic-partial-audit-v1"}'::jsonb) WHERE id=$1`,[fixture.id,JSON.stringify(diagnostics)])
  await pool.query('DELETE FROM "Report" WHERE "jobId"=$1',[fixture.id])
  const failed=await fetchLocal(dataPath),failedData=await failed.json()
  check(failed.status===200&&failedData.ready===false&&failedData.reportState==='partial'&&failedData.geoPayload?.discovery.mention.value===null&&failedData.availableAnswers?.length===fixture.rows.length-1,'BASIC provider failure lost saved answers or published a score')
  check(failedData.platformAvailability?.some(platform=>platform.platform==='CHATGPT'&&platform.reason==='payment'),'BASIC safe provider reason missing')
  checks.push('failed-basic-without-report-retains-authenticated-partial-data')
  const failedPage=await fetchLocal(reportPath),failedHtml=await failedPage.text()
  check(failedPage.status===200&&failedHtml.includes('Частичный аудит')&&failedHtml.includes('N/A'),'BASIC provider failure rendered as generic crash')
  checks.push('failed-basic-without-report-renders-partial-page')
  const unauthorized=await fetchLocal(`/api/report/data/${fixture.id}?token=wrong`)
  check(unauthorized.status===401,'BASIC partial answer access bypassed token')
  for(const format of ['html','pdf','pptx']){const result=await fetchLocal(`/api/report/${fixture.id}/download-${format}?token=${fixture.token}`);check(result.status===404,`Failed BASIC ${format} export was not explicitly blocked`)}
  checks.push('failed-basic-token-guard-and-full-exports-blocked')
  const blockedAttempts=existsSync(blocked)?readFileSync(blocked,'utf8').trim().split('\n').filter(Boolean).length:0
  check(blockedAttempts===0,'Unexpected external HTTP attempt; inspect local blocked-hosts evidence')
  check(readFileSync(join(root,'.next/BUILD_ID'),'utf8').trim()===buildId,'Build changed during acceptance; results are not attributable')
  const summary={version:'local-report-acceptance-v1',checkedAt:new Date().toISOString(),buildId,nodeVersion:process.version,fixtureSource:'qa-acceptance-synthetic-not-live',aspectMode:aspectEnabled?'enabled':'default-off',checks,exported,pdfTextInspection,browser:env.GEO_BROWSER_TEST_RUNTIME?'passed':'not-run',blockedServerHttpAttempts:blockedAttempts,browserBlockedExternalRequests:browserBlockedRequests,gateComplete:false,limitations:['Local Next/QA PostgreSQL report-delivery acceptance, not a provider audit or external staging','PDF/PPTX raster visual review and controlled rollout remain separate'],evidence:out}
  summary.nonNetworkDataFetches=existsSync(nonNetworkLog)?readFileSync(nonNetworkLog,'utf8').trim().split('\n').filter(Boolean).length:0
  save('summary.json',summary);return summary
 }catch(error){save('failure.json',{message:error instanceof Error?error.message:'Unknown local acceptance failure',completedChecks:checks,evidence:out});if(error instanceof Error)error.localEvidence=out;throw error}finally{
  if(browser)await browser.close().catch(()=>{})
  if(server&&server.exitCode===null){server.kill('SIGTERM');await Promise.race([exitPromise,sleep(5000)]);if(server.exitCode===null){server.kill('SIGKILL');await Promise.race([exitPromise,sleep(5000)])}}
  await pool.end();rmSync(dir,{recursive:true,force:true})
 }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv.includes('--execute')){console.log('Usage: GEO_TEST_DATABASE_URL=<dedicated empty loopback QA DB> [GEO_LOCAL_REPORT_ASPECT_MODE=enabled] node scripts/quality/local-report-acceptance.mjs --execute');if(!process.argv.includes('--help'))process.exitCode=1}
 else try{const result=await runLocalReportAcceptance();console.log(JSON.stringify({passed:result.checks.length,browser:result.browser,pdfTextInspection:result.pdfTextInspection,evidence:result.evidence,gateComplete:false}))}catch(error){console.error('Local report acceptance failed. No automatic retry or production fallback.');console.log(JSON.stringify({passed:false,evidence:error?.localEvidence??null}));process.exitCode=1}
}
