import { expect, it } from "vitest"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { geoReportJob } from "../fixtures/geo-report"
import { measuredSnapshot } from "../fixtures/measured-snapshot"
import { alertReplayHash, replayAlertPilot } from "@/lib/quality/alert-pilot-replay"

function fixture(){
 const waves=[100,0,0].map((score,index)=>{
  const base=geoReportJob()
  let answer=0
  return {id:`wave-${index}`,companyName:base.companyName,clientId:"synthetic-client",clientEmail:base.clientEmail,websiteUrl:base.websiteUrl,market:base.market,status:"COMPLETED" as const,completedAt:`2026-11-${20+index}T00:00:00Z`,selectedPlatforms:base.selectedPlatforms,generatedQueries:base.generatedQueries,analysisSnapshot:{...base.analysisSnapshot,...measuredSnapshot(base.selectedPlatforms,base.generatedQueries)},queryResults:base.queryResults.map(row=>({id:row.id,platform:row.platform,query:row.query,response:row.query.includes("Brand")||answer++<score/25?"Brand":"Other"}))}
 })
 const labels={source:"synthetic" as const,annotatorId:"synthetic-annotator",reviewerId:"synthetic-reviewer",ruleAuthorId:"synthetic-author",reviewRecordHash:"a".repeat(64),annotatedAt:"2026-11-24T00:00:00Z",items:[{waveId:"wave-2",event:"drop" as "drop"|"no-drop"|"unknown"}]}
 return {version:"alert-pilot-replay-input-v1" as const,source:"synthetic" as "synthetic"|"real-observations",purpose:"heldout" as const,protocolRegisteredAt:"2026-11-18T00:00:00Z",frozenAt:"2026-11-23T00:00:00Z",observationsHash:alertReplayHash(waves),labelsHash:alertReplayHash(labels) as string|null,waves,labels:labels as typeof labels|null}
}
function freeze(input:ReturnType<typeof fixture>){input.observationsHash=alertReplayHash(input.waves);input.labelsHash=input.labels?alertReplayHash(input.labels):null;return input}
it("replays the production confirmation rule on canonical frozen rows without admitting synthetic evidence",()=>{
 const input=fixture(),result=replayAlertPilot(input)
 expect(result.summary).toMatchObject({waves:3,alerts:1,noAlerts:0,unavailable:2,evaluatedLabeledCases:1})
 expect(result.decisions[2]).toMatchObject({decision:"alert",confirmation:{baselineId:"wave-0",firstId:"wave-1",confirmationId:"wave-2",deltaPoints:-100}})
 expect(result.quality).toMatchObject({truePositive:1,falsePositive:0,falseNegative:0,precision:1,recall:1})
 expect(result).toMatchObject({gatePassed:false,thresholdOptimized:false,source:"synthetic"})
 expect(replayAlertPilot(input)).toEqual(result)
})
it("counts FP/FN only on evaluable labels and keeps absent labels null rather than perfect quality",()=>{
 const fp=fixture();fp.labels!.items[0].event="no-drop"
 expect(replayAlertPilot(freeze(fp)).quality).toMatchObject({falsePositive:1,precision:0,recall:null})
 const fn=fixture();fn.waves[0].queryResults=fn.waves[0].queryResults.map(row=>({...row,response:"Other"}))
 expect(replayAlertPilot(freeze(fn)).quality).toMatchObject({falseNegative:1,precision:null,recall:0})
 const absent=fixture();absent.labels=null;absent.labelsHash=null
 const noLabels=replayAlertPilot(absent)
 expect(noLabels.summary.missingOrUnknownLabels).toBe(3)
 expect(Object.values(noLabels.quality).every(value=>value===null)).toBe(true)
 const unknown=fixture();unknown.labels!.items[0].event="unknown"
 expect(replayAlertPilot(freeze(unknown)).summary.evaluatedLabeledCases).toBe(0)
})
it("does not score partial panels, incompatible models, short spacing or copied confirmations as negative events",()=>{
 const partial=fixture();partial.waves[2].queryResults.shift()
 const p=replayAlertPilot(freeze(partial))
 expect(p.decisions[2]).toMatchObject({decision:"unavailable",reason:"incomplete-current"})
 expect(p.summary.labeledButUnavailable).toBe(1);expect(p.quality.falseNegative).toBeNull()
 const model=fixture();model.waves[2].analysisSnapshot.modelIdentity.platforms[0].models=["another-model"]
 expect(replayAlertPilot(freeze(model)).decisions[2]).toMatchObject({decision:"unavailable",earlierIncompatible:2})
 const short=fixture();short.waves[2].completedAt="2026-11-21T12:00:00Z"
 expect(replayAlertPilot(freeze(short)).decisions[2].reason).toBe("confirmation-under-24-hours")
 const copy=fixture();Object.assign(copy.waves[2].analysisSnapshot,{baselineSourceJobId:"wave-1"})
 expect(replayAlertPilot(freeze(copy)).decisions[2].reason).toBe("reused-or-cyclic-observation")
 const missingOrigin=fixture();Object.assign(missingOrigin.waves[2].analysisSnapshot,{baselineSourceJobId:"missing-intermediate"})
 expect(replayAlertPilot(freeze(missingOrigin)).decisions[2].reason).toBe("unresolved-or-cyclic-origin")
})
it("rejects tampering, duplicate identity, unknown labels and invalid chronology/source attestations",()=>{
 const changed=fixture();changed.waves[0].queryResults[0].response="tampered"
 expect(()=>replayAlertPilot(changed)).toThrow("hash mismatch")
 const duplicate=fixture();duplicate.waves[1].id=duplicate.waves[0].id
 expect(()=>replayAlertPilot(freeze(duplicate))).toThrow("Duplicate wave")
 const label=fixture();label.labels!.items[0].waveId="unknown"
 expect(()=>replayAlertPilot(freeze(label))).toThrow("unknown label")
 const chronology=fixture();chronology.protocolRegisteredAt=chronology.frozenAt
 expect(()=>replayAlertPilot(chronology)).toThrow("Protocol")
 const retrospective=fixture();retrospective.protocolRegisteredAt="2026-11-21T00:00:00Z"
 expect(()=>replayAlertPilot(retrospective)).toThrow("Heldout protocol")
 const falseReal=fixture();falseReal.source="real-observations"
 expect(()=>replayAlertPilot(falseReal)).toThrow("Label source")
 const rawScore={...fixture(),threshold:1}
 expect(()=>replayAlertPilot(rawScore)).toThrow()
})
it("runs the explicit local CLI and refuses overwriting an existing result",()=>{
 const dir=mkdtempSync(join(tmpdir(),"geo-alert-replay-")),input=join(dir,"input.json"),output=join(dir,"report.json")
 try{
  writeFileSync(input,JSON.stringify(fixture()))
  const args=["scripts/quality/alert-pilot-replay.mjs",input,output]
  const first=spawnSync(process.execPath,args,{encoding:"utf8",timeout:30000,env:{PATH:process.env.PATH}})
  expect(first.status,first.stderr).toBe(0)
  expect(JSON.parse(readFileSync(output,"utf8"))).toMatchObject({gatePassed:false,summary:{alerts:1}})
  expect(statSync(output).mode&0o777).toBe(0o600)
  const hash=spawnSync(process.execPath,["scripts/quality/alert-pilot-replay.mjs","hash",input],{encoding:"utf8",timeout:30000,env:{PATH:process.env.PATH}})
  expect(hash.status,hash.stderr).toBe(0);expect(hash.stdout.trim()).toBe(alertReplayHash(JSON.parse(readFileSync(input,"utf8"))))
  const prior=readFileSync(output,"utf8"),second=spawnSync(process.execPath,args,{encoding:"utf8",timeout:30000,env:{PATH:process.env.PATH}})
  expect(second.status).toBe(1);expect(readFileSync(output,"utf8")).toBe(prior)
 }finally{rmSync(dir,{recursive:true,force:true})}
 // Three bounded 30-second child processes also need an outer budget under
 // parallel suite CPU contention; assertions and per-process bounds stay intact.
},100000)
