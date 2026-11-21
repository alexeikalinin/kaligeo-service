import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { Pool } from "pg"
import { prisma } from "@/lib/prisma"
import { obtainObservation, observationId } from "@/lib/analysis/measurement-journal"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
import { responseMetadata } from "@/lib/ai-clients/response-metadata"
import { executeQueriesOnPlatform } from "@/trigger/steps/execute-queries"
import { AI_CLIENTS } from "@/lib/ai-clients"
const pool=new Pool({connectionString:process.env.GEO_TEST_DATABASE_URL})
const answer={response:"Brand",evidence:{...buildSourceEvidence("Brand",[]),responseMetadata:responseMetadata({dialect:"openai",finishReason:"stop"})}}
const sql=(name:string)=>readFileSync(`docs/quality/${name}`,"utf8")
beforeAll(async()=>{
 const identity=await pool.query("SELECT current_database() AS db,current_user AS usr")
 expect(identity.rows[0]).toEqual({db:"kaligeo_geo_test",usr:"geo_test"})
 // Do not reset a preexisting schema, even on an allowlisted database name.
 const tables=await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")
 if(tables.rowCount)throw new Error("QA database must be empty; create a fresh disposable container")
 const full=readFileSync(process.env.GEO_TEST_SCHEMA_FILE!,"utf8")
 const legacy=full.split(";").filter(s=>!['"MeasurementObservation"','"MeasurementAttempt"','"ImplementationJournal"'].some(n=>s.includes(n))).join(";")
 await pool.query(legacy)
 await pool.query(sql("measurement-journal-v1.sql"))
 await pool.query(sql("implementation-journal-v1.sql"))
})
beforeEach(async()=>{
 await prisma.auditJob.deleteMany()
 await prisma.auditJob.create({data:{id:"pg-job",clientEmail:"qa@example.test",companyName:"Brand",websiteUrl:"https://brand.test",niche:"QA",selectedPlatforms:["CHATGPT"],aiBudgetUsd:5,source:"qa-acceptance"}})
})
afterAll(async()=>{vi.unstubAllGlobals();vi.restoreAllMocks();await prisma.$disconnect();await pool.end()})
it("reads raw evidence through a separate connection and replays without another provider call",async()=>{
 const work=vi.fn().mockResolvedValue(answer)
 const first=await obtainObservation("pg-job","CHATGPT","replay",work)
 const stored=await pool.query('SELECT status,response,"sourceEvidence","observedAt" FROM "MeasurementObservation"')
 expect(stored.rows[0].status).toBe("COMPLETED")
 const second=await obtainObservation("pg-job","CHATGPT","replay",work)
 expect(second.response).toBe(first.response);expect(second.observedAt).toEqual(first.observedAt)
 expect(work).toHaveBeenCalledTimes(1)
})
it("allows only one active provider callback under concurrent delivery",async()=>{
 let finish!:(value:typeof answer)=>void
 const work=vi.fn(()=>new Promise<typeof answer>(resolve=>{finish=resolve}))
 const attempts=Array.from({length:8},()=>obtainObservation("pg-job","CHATGPT","concurrent",work))
 const settled=Promise.allSettled(attempts)
 await vi.waitFor(()=>expect(work).toHaveBeenCalledTimes(1))
 finish(answer)
 const results=await settled
 expect(results.filter(r=>r.status==="fulfilled").length).toBeGreaterThanOrEqual(1)
 expect(work).toHaveBeenCalledTimes(1)
 expect(await prisma.measurementAttempt.count()).toBe(1)
 for(const r of results)if(r.status==="rejected")expect(String(r.reason)).toContain("in progress")
})
it("recovers an expired lease without allowing the old worker to overwrite the new result",async()=>{
 let finish!:(value:typeof answer)=>void
 const old=obtainObservation("pg-job","CHATGPT","expired",()=>new Promise<typeof answer>(resolve=>{finish=resolve}))
 const outcome=old.then(()=>"unexpected",()=>"lease-lost")
 await vi.waitFor(()=>expect(finish).toBeTypeOf("function"))
 await prisma.measurementObservation.update({where:{id:observationId("pg-job","CHATGPT","expired")},data:{leaseExpiresAt:new Date(0)}})
 await obtainObservation("pg-job","CHATGPT","expired",async()=>({...answer,response:"New result"}))
 finish(answer)
 expect(await outcome).toBe("lease-lost")
 const row=await prisma.measurementObservation.findUniqueOrThrow({where:{id:observationId("pg-job","CHATGPT","expired")},include:{attempts:true}})
 expect(row.response).toBe("New result");expect(row.status).toBe("COMPLETED")
 expect(row.attempts.map(a=>a.status).sort()).toEqual(["ABANDONED","COMPLETED"])
})
it("rolls back both success writes if attempt completion fails inside the transaction",async()=>{
 await pool.query(`CREATE FUNCTION qa_fail_attempt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status='COMPLETED' THEN RAISE EXCEPTION 'QA injected completion failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER qa_attempt_failure BEFORE UPDATE ON "MeasurementAttempt" FOR EACH ROW EXECUTE FUNCTION qa_fail_attempt();`)
 try{
  await expect(obtainObservation("pg-job","CHATGPT","rollback",async()=>answer)).rejects.toThrow()
  const row=await prisma.measurementObservation.findUniqueOrThrow({where:{id:observationId("pg-job","CHATGPT","rollback")},include:{attempts:true}})
  expect(row.status).toBe("FAILED");expect(row.response).toBeNull();expect(row.attempts[0].status).toBe("FAILED")
 }finally{await pool.query('DROP TRIGGER qa_attempt_failure ON "MeasurementAttempt"; DROP FUNCTION qa_fail_attempt();')}
})
it("does not repeat a provider request when QueryResult projection failed after raw persistence",async()=>{
 vi.stubGlobal("fetch",vi.fn().mockRejectedValue(new Error("External HTTP forbidden in PostgreSQL QA")))
 const provider=vi.spyOn(AI_CLIENTS.CHATGPT,"queryMeasured").mockResolvedValue({response:"Brand",metadata:answer.evidence.responseMetadata,citations:[]})
 const projection=vi.spyOn(prisma.queryResult,"upsert").mockRejectedValueOnce(new Error("QA projection failure"))
 const first=await executeQueriesOnPlatform("pg-job",["projection"],"CHATGPT","Brand","https://brand.test",[])
 expect(first.results).toHaveLength(0)
 const second=await executeQueriesOnPlatform("pg-job",["projection"],"CHATGPT","Brand","https://brand.test",[])
 expect(second.results).toHaveLength(1);expect(provider).toHaveBeenCalledTimes(1)
 expect(await prisma.queryResult.count()).toBe(1)
 projection.mockRestore();provider.mockRestore();vi.unstubAllGlobals()
})
it("separates trial and monitoring namespaces and cascades their deletion",async()=>{
 await obtainObservation("pg-job","CHATGPT","identity",async()=>answer,0)
 await obtainObservation("pg-job","CHATGPT","identity",async()=>answer,1)
 await obtainObservation("pg-job","CHATGPT","identity",async()=>answer,0,"monitor:cycle")
 expect(await prisma.measurementObservation.count()).toBe(3)
 await prisma.implementationJournal.create({data:{jobId:"pg-job",data:{version:"implementation-journal-v1",revision:1}}})
 await prisma.auditJob.delete({where:{id:"pg-job"}})
 expect(await prisma.measurementObservation.count()).toBe(0);expect(await prisma.measurementAttempt.count()).toBe(0);expect(await prisma.implementationJournal.count()).toBe(0)
})
it("upgrades the previous journal schema while preserving legacy observation identity and evidence",async()=>{
 // Use one dedicated client so search_path cannot escape into other pooled connections.
 const client=await pool.connect()
 try{
  await client.query('CREATE SCHEMA upgrade_case; SET search_path=upgrade_case; CREATE TABLE "AuditJob" (id TEXT PRIMARY KEY);')
  await client.query(sql("measurement-journal-v1.sql").replace('  "runKey" TEXT NOT NULL DEFAULT \'audit\',\n',''))
  await client.query('INSERT INTO "AuditJob" VALUES ($1)',["legacy"])
  const id=observationId("legacy","CHATGPT","q")
  await client.query('INSERT INTO "MeasurementObservation" (id,"jobId",platform,query,contract,status,response) VALUES ($1,$2,$3,$4,$5,$6,$7)',[id,"legacy","CHATGPT","q",JSON.stringify(createMeasurementPassport(["CHATGPT"],["q"])),"COMPLETED","Original evidence"])
  await client.query(sql("measurement-run-key-v1.sql"))
  const row=await client.query('SELECT id,"runKey",response FROM "MeasurementObservation"')
  expect(row.rows[0]).toEqual({id,runKey:"audit",response:"Original evidence"})
 }finally{await client.query('SET search_path=public');client.release();await pool.query('SET search_path=public; DROP SCHEMA upgrade_case CASCADE')}
})

it("permits only one optimistic journal update at the same revision",async()=>{
 await prisma.implementationJournal.create({data:{jobId:"pg-job",data:{revision:1,tasks:[],events:[]}}})
 const changes=await Promise.all(["writer-a","writer-b"].map(writer=>pool.query('UPDATE "ImplementationJournal" SET data=$1::jsonb WHERE "jobId"=$2 AND (data->>\'revision\')::integer=1',[JSON.stringify({revision:2,writer}),"pg-job"])))
 expect(changes.map(r=>r.rowCount).sort()).toEqual([0,1])
 const persisted=await prisma.implementationJournal.findUniqueOrThrow({where:{jobId:"pg-job"}})
 expect((persisted.data as {revision:number}).revision).toBe(2)
})
it("enforces trial and status constraints instead of accepting malformed observations",async()=>{
 await expect(pool.query('INSERT INTO "MeasurementObservation" (id,"jobId",platform,query,contract,trial) VALUES ($1,$2,$3,$4,$5,-1)',["bad-trial","pg-job","CHATGPT","q","{}"]).then(()=>true)).rejects.toThrow()
 expect(await prisma.measurementObservation.count()).toBe(0)
})

it("persists the isolated search contract, replays without another paid fetch and merges concurrent trial summaries",async()=>{
 const {runSearchPilot}=await import("@/lib/analysis/search-pilot")
 const {mapHash}=await import("@/lib/questions/business-map")
 const {questionHash}=await import("@/lib/questions/review")
 const map={entities:[{id:"shop",name:"Brand",kind:"company",attributes:[],sources:[],confidence:"supported"}],relationships:[],audiences:[{id:"buyer",name:"Buyers",needs:["delivery"],entityIds:["shop"],sources:[],confidence:"supported"}],geography:[],scope:[{entityId:"shop",audienceId:"buyer",metric:"seller",rationale:"shop"}],unknowns:[]}
 const card={query:"Где заказать букет?",entityId:"shop",audienceId:"buyer",need:"delivery",intent:"choice",rationale:"supplier",expectedAnswer:"sellers",mentionRule:{metric:"seller",names:["Brand"],explanation:"seller named"},evidence:[],decision:"accept",critique:"ok"}
 const snapshot={coreSentinel:"preserve",businessMap:map,businessMapReview:{state:"approved",hash:mapHash(map as never)},questionCards:[card],questionReview:{state:"approved",hash:questionHash([card.query]),notes:""},measurementPassport:createMeasurementPassport(["CHATGPT"],[card.query])}
 await prisma.auditJob.update({where:{id:"pg-job"},data:{status:"COMPLETED",generatedQueries:[card.query],analysisSnapshot:JSON.parse(JSON.stringify(snapshot))}})
 const payload={id:"response",status:"completed",model:"fixture-search",output:[{id:"search",type:"web_search_call",status:"completed",action:{type:"search",queries:["shops"],sources:[{type:"url",url:"https://consulted.test"}]}},{id:"message",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"Brand",annotations:[{type:"url_citation",url:"https://brand.test/a",start_index:0,end_index:5,title:"Brand"}]}]}],usage:{input_tokens:10,output_tokens:10}}
 const fetch=vi.fn(async()=>new Response(JSON.stringify(payload)))
 vi.stubEnv("OPENAI_API_KEY","qa-not-a-real-key");vi.stubEnv("SEARCH_PILOT_ENABLED","true");vi.stubEnv("MEASUREMENT_JOURNAL_ENABLED","true");vi.stubGlobal("fetch",fetch)
 try{
  const first=await runSearchPilot("pg-job","OPENAI_SEARCH_BY_RU")
  const replay=await runSearchPilot("pg-job","OPENAI_SEARCH_BY_RU")
  expect(first.summary.mentionRate).toBe(100);expect(first.summary.citationMetrics.platforms[0].ownedCitationRate).toBe(100)
  expect(first.plan.hash).toBe(replay.plan.hash);expect(fetch).toHaveBeenCalledTimes(1)
  await Promise.all([runSearchPilot("pg-job","OPENAI_SEARCH_BY_RU",1),runSearchPilot("pg-job","OPENAI_SEARCH_BY_RU",2)])
  expect(fetch).toHaveBeenCalledTimes(3)
  const stored=await pool.query('SELECT "analysisSnapshot","selectedPlatforms"::text[] AS "selectedPlatforms" FROM "AuditJob" WHERE id=$1',["pg-job"])
  const s=stored.rows[0].analysisSnapshot
  expect(s.coreSentinel).toBe("preserve")
  for(const trial of [0,1,2])expect(s.searchPilot_OPENAI_SEARCH_BY_RU[`summary_${trial}`].mentionRate).toBe(100)
  expect(stored.rows[0].selectedPlatforms).toEqual(["CHATGPT"])
  expect(await prisma.queryResult.count()).toBe(0)
  expect(await prisma.measurementObservation.count()).toBe(3)
  expect(await prisma.measurementAttempt.count()).toBe(3)
  // A modified plan cannot overwrite a frozen pilot or trigger another paid request.
  await pool.query(`UPDATE "AuditJob" SET "analysisSnapshot"=jsonb_set("analysisSnapshot",'{searchPilot_OPENAI_SEARCH_BY_RU,plan,hash}','"changed"'::jsonb) WHERE id=$1`,["pg-job"])
  await expect(runSearchPilot("pg-job","OPENAI_SEARCH_BY_RU")).rejects.toThrow("contract changed")
  expect(fetch).toHaveBeenCalledTimes(3)
 }finally{vi.unstubAllGlobals();vi.unstubAllEnvs()}
})

it("preserves fact-review provenance with real CAS and invalidates metrics when the current answer changes",async()=>{
 const {registeredClaim,factMap,factAnswer,reviewInput}=await import("@/tests/fixtures/factual-audit")
 const {mapHash}=await import("@/lib/questions/business-map")
 const {applyFactualAudit,factualReportContext}=await import("@/lib/facts/service")
 const audit=registeredClaim()
 const snapshot={sibling:"preserve",businessMap:factMap,businessMapReview:{state:"approved",hash:mapHash(factMap)},factualAudit:audit}
 const job=await prisma.auditJob.update({where:{id:"pg-job"},data:{status:"COMPLETED",analysisSnapshot:JSON.parse(JSON.stringify(snapshot))}})
 await prisma.queryResult.create({data:{id:factAnswer.id,jobId:"pg-job",platform:"CHATGPT",query:factAnswer.query,response:factAnswer.response,createdAt:factAnswer.recordedAt,competitors:[],sources:["https://brand.test/about"]}})
 const input={operation:"review-claim" as const,revision:audit.revision,claimId:audit.claims[0].id,verdict:"correct" as const,...reviewInput}
 const results=await Promise.allSettled([applyFactualAudit(job,input,"first-reviewer"),applyFactualAudit(job,input,"second-reviewer")])
 expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1)
 expect(results.filter(r=>r.status==="rejected")).toHaveLength(1)
 const saved=await prisma.auditJob.findUniqueOrThrow({where:{id:"pg-job"}})
 expect((saved.analysisSnapshot as {sibling:string}).sibling).toBe("preserve")
 const context=await factualReportContext("pg-job",saved.analysisSnapshot)
 expect(context.metrics?.factualAccuracy).toBe(100)
 expect(JSON.stringify(context.metrics)).not.toContain("reviewer")
 await prisma.queryResult.update({where:{id:factAnswer.id},data:{response:"Адрес: Гродно."}})
 const stale=await factualReportContext("pg-job",saved.analysisSnapshot)
 expect(stale.metrics).toBeNull();expect(stale.notes.join(" ")).toContain("N/A")
 const unchanged=await prisma.auditJob.findUniqueOrThrow({where:{id:"pg-job"}})
 expect(unchanged.analysisSnapshot).toEqual(saved.analysisSnapshot)
})

it("uses real coverage revision CAS and invalidates the view when current question scope changes",async()=>{
 const {coverageJob,coverageGroups,coverageCards,coverageReview}=await import("@/tests/fixtures/panel-coverage")
 const {applyPanelCoverage}=await import("@/lib/coverage/service")
 const {panelCoverageSummary}=await import("@/lib/analysis/panel-coverage")
 const source=coverageJob()
 const job=await prisma.auditJob.update({where:{id:"pg-job"},data:{generatedQueries:source.generatedQueries,analysisSnapshot:JSON.parse(JSON.stringify(source.analysisSnapshot))}})
 const plan=await applyPanelCoverage(job,{operation:"set-plan",revision:0,groups:coverageGroups,...coverageReview},"operator")
 expect(plan.summary.state).toBe("gaps")
 const withPlan=await prisma.auditJob.findUniqueOrThrow({where:{id:"pg-job"}})
 const input={operation:"assign-question" as const,revision:1,groupId:"delivery",query:coverageCards[0].query,quote:coverageCards[0].query,...coverageReview}
 const results=await Promise.allSettled([applyPanelCoverage(withPlan,input,"first"),applyPanelCoverage(withPlan,input,"second")])
 expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1)
 const saved=await prisma.auditJob.findUniqueOrThrow({where:{id:"pg-job"}})
 const summary=panelCoverageSummary(saved.analysisSnapshot,saved.generatedQueries)
 expect(summary.coveredGroups).toBe(1);expect(summary.groups.find(g=>g.id==="price")?.status).toBe("gap")
 expect((saved.analysisSnapshot as {sibling:string}).sibling).toBe("preserve")
 expect(panelCoverageSummary(saved.analysisSnapshot,null).state).toBe("stale")
 await prisma.auditJob.update({where:{id:"pg-job"},data:{generatedQueries:["Changed current question"]}})
 await expect(applyPanelCoverage(saved,{...input,revision:2,groupId:"price",query:coverageCards[1].query,quote:coverageCards[1].query},"old-snapshot")).rejects.toThrow()
 const current=await prisma.auditJob.findUniqueOrThrow({where:{id:"pg-job"}})
 expect(panelCoverageSummary(current.analysisSnapshot,current.generatedQueries).state).toBe("stale")
})
