import {expect,it} from "vitest"
import {localReportFixture} from "@/scripts/quality/local-report-fixture.mjs"
import {localReportTarget,localHttpHost,localFetchHost,localNetworkGuard} from "@/scripts/quality/local-report-acceptance.mjs"
import {reportDelivery} from "@/lib/report/report-delivery"
import {runInNewContext} from "node:vm"

it("resolves Node HTTP overloads and keeps fetch strict rather than admitting unknown hosts",()=>{
 expect(localHttpHost({path:"/internal"})).toBe("localhost")
 expect(localHttpHost({hostname:"",port:1234,path:"/internal"})).toBe("localhost")
 expect(localHttpHost("http://localhost/internal",{hostname:"external.example"})).toBe("external.example")
 expect(localHttpHost({host:"external.example",hostname:"127.0.0.1"})).toBe("127.0.0.1")
 expect(localHttpHost({host:"external.example:80"})).toBe("external.example:80")
 expect(localFetchHost(new Request("http://127.0.0.1/internal"))).toBe("127.0.0.1")
 expect(localFetchHost("data:text/plain,synthetic")).toBe("non-network:data:")
 for(const value of [undefined,"/relative","file:///etc/passwd"]){
  expect(()=>localHttpHost(value)).toThrow()
  expect(()=>localFetchHost(value)).toThrow()
 }
})
it("executes its installed guard with default localhost and blocks URL option overrides without a network call",()=>{
 let called=0
 const blocked:string[]=[]
 const http={request:()=>{called++},get:()=>{called++}}
 const modules:Record<string,unknown>={"node:fs":{appendFileSync:(_:string,line:string)=>blocked.push(line)},"node:http":http,"node:https":{...http},"node:module":{syncBuiltinESMExports:()=>{}}}
 const context={require:(id:string)=>modules[id],URL,process:{env:{GEO_LOCAL_REPORT_BLOCK_LOG:"unused"}},fetch:()=>{called++}}
 runInNewContext('globalThis.global=globalThis;'+localNetworkGuard(),context)
 const guarded=http.request as (...args:unknown[])=>void
 guarded({path:"/internal",hostname:""})
 expect(called).toBe(1)
 expect(()=>guarded("http://localhost",{hostname:"external.example"})).toThrow("External HTTP disabled")
 expect(called).toBe(1)
 expect(blocked).toEqual(['{"host":"external.example","kind":"node:http.request"}\n'])
 expect(()=>(context.fetch as (...args:unknown[])=>unknown)("/relative")).toThrow()
 expect(blocked[1]).toContain('invalid-or-unsupported-target')
})

it("refuses implicit, non-loopback, credential-mismatched or non-dedicated databases before any writes",()=>{
 const allowed="postgresql://geo_test:local_test_only@127.0.0.1:15440/kaligeo_geo_test"
 expect(localReportTarget(allowed)).toBe(allowed)
 for(const raw of [undefined,"postgresql://geo_test:local_test_only@prod.test:5432/kaligeo_geo_test",allowed.replace("geo_test:","owner:"),allowed.replace("/kaligeo_geo_test","/production"),allowed+"?sslmode=require",allowed+"#other"])
  expect(()=>localReportTarget(raw)).toThrow()
})
it("labels its report oracle synthetic and derives 2/4 rather than the stored legacy 99",()=>{
 const fixture=localReportFixture()
 expect(fixture.name).toContain("QA-SYNTHETIC")
 expect(fixture.snapshot.qualityEvidenceSource).toBe("synthetic-regression-not-live")
 expect(fixture.snapshot.measurementPassport.surfaces.every((surface:{provider:string})=>surface.provider==="QA-SYNTHETIC")).toBe(true)
 const view=reportDelivery({id:fixture.id,status:"COMPLETED",companyName:fixture.name,websiteUrl:"https://qa-synthetic.example.test",niche:"QA synthetic delivery",market:"ru",tier:"STANDARD",createdAt:fixture.at,completedAt:fixture.at,competitors:[],selectedPlatforms:fixture.platforms,generatedQueries:fixture.queries,analysisSnapshot:fixture.snapshot,queryResults:fixture.rows,report:{overallScore:99,visibilityScores:{},competitorMatrix:[],weakPoints:[],actionPlan:{"30d":[],"60d":[],"90d":[]}}})
 expect(view.payload.state).toBe("measured")
 expect(view.payload.discovery.mention).toMatchObject({numerator:2,denominator:4,value:50})
 expect(view.projection?.overallScore).toBe(50)
 const missing=reportDelivery({companyName:fixture.name,selectedPlatforms:fixture.platforms,generatedQueries:fixture.queries,analysisSnapshot:fixture.snapshot,queryResults:fixture.rows.slice(1)})
 expect(missing.payload.state).toBe("partial")
 expect(missing.payload.discovery.mention.value).toBeNull()
})

it("uses explicit aspect opt-in with current QA approvals/provenance and ignores forged stored scores",async()=>{
 const {localAspectReportFixture}=await import("@/scripts/quality/local-report-fixture.mjs")
 const {localReportAspectMode,assertLocalAspectProjection}=await import("@/scripts/quality/local-report-acceptance.mjs")
 const {mapHash}=await import("@/lib/questions/business-map")
 const {questionHash}=await import("@/lib/questions/review")
 const {publicAspectMetrics}=await import("@/lib/analysis/aspect-publication")
 const fixture=localAspectReportFixture()
 expect(localReportAspectMode(undefined)).toBe(false)
 expect(localReportAspectMode("enabled")).toBe(true)
 expect(()=>localReportAspectMode("true")).toThrow()
 expect(fixture.snapshot.businessMapReview.hash).toBe(mapHash(fixture.snapshot.businessMap))
 expect(fixture.snapshot.questionReview.hash).toBe(questionHash(fixture.queries))
 const job={id:fixture.id,status:"COMPLETED",analysisSnapshot:fixture.snapshot,generatedQueries:fixture.queries,selectedPlatforms:fixture.platforms,queryResults:fixture.rows,competitors:[]}
 const data={geoPayload:{evidence:{aspectSentiment:publicAspectMetrics(job)}}}
 expect(()=>assertLocalAspectProjection(data,fixture,{enabled:true})).not.toThrow()
 expect(()=>assertLocalAspectProjection(data,fixture,{enabled:false})).toThrow("default-off")
 const forged=structuredClone(data)
 Object.assign(forged.geoPayload.evidence.aspectSentiment,{entries:[{quote:fixture.privateAspectMarker}]})
 expect(()=>assertLocalAspectProjection(forged,fixture,{enabled:true})).toThrow("Forged private aspect marker")
 const leaked=structuredClone(data)
 Object.assign(leaked.geoPayload.evidence.aspectSentiment,{entries:[]})
 expect(()=>assertLocalAspectProjection(leaked,fixture,{enabled:true})).toThrow("Private aspect")
 job.queryResults[0].response+=" QA-SYNTHETIC provenance drift"
 const drift={geoPayload:{evidence:{aspectSentiment:publicAspectMetrics(job)}}}
 expect(()=>assertLocalAspectProjection(drift,fixture,{enabled:true,drift:true})).not.toThrow()
 expect(()=>assertLocalAspectProjection(drift,fixture,{enabled:true})).toThrow()
 expect(drift.geoPayload.evidence.aspectSentiment.answerSetHash).not.toBe(data.geoPayload.evidence.aspectSentiment.answerSetHash)
 expect(fixture.snapshot.qualityEvidenceSource).toBe("synthetic-regression-not-live")
})
