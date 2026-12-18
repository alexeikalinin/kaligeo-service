import {expect,it} from "vitest"
import {completedMonitoringMeasurement,finishMonitoringCadence,monitoringCadenceClaim} from "@/lib/analysis/monitoring-cadence"
const now=new Date("2026-11-28T08:00:00Z"),attempt="11111111-1111-4111-8111-111111111111"
const baseline={recurringFrequency:"weekly",completedAt:new Date("2026-11-01T08:00:00Z"),analysisSnapshot:{}}
it("uses completedAt for legacy jobs without treating a follow-up email as a monitoring attempt",()=>{
 expect(monitoringCadenceClaim({...baseline,followUpSentAt:now} as typeof baseline,now,attempt)?.next.state).toBe("running")
 expect(monitoringCadenceClaim({...baseline,completedAt:new Date("2026-11-27T08:00:00Z")},now,attempt)).toBeNull()
 expect(monitoringCadenceClaim({...baseline,recurringFrequency:"unexpected"},now,attempt)).toBeNull()
})
it.each(["partial","failed"] as const)("retains cadence cooldown without fabricating successful measurement for %s",outcome=>{
 const claim=monitoringCadenceClaim(baseline,now,attempt)!
 const saved=finishMonitoringCadence(claim.next,outcome,now)
 expect(saved.lastSuccessfulAt).toBeNull();expect(saved.state).toBe(outcome)
 expect(monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:saved}},new Date("2026-11-29T08:00:00Z"),attempt)).toBeNull()
 expect(monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:saved}},new Date("2026-12-05T08:00:00Z"),attempt)).not.toBeNull()
})
it("keeps crashed running attempts distinct from success and does not retry them daily",()=>{
 const running=monitoringCadenceClaim(baseline,now,attempt)!.next
 expect(running).toMatchObject({state:"running",finishedAt:null,lastSuccessfulAt:null})
 expect(monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:running}},new Date("2026-11-29T08:00:00Z"),attempt)).toBeNull()
 expect(monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:{...running,version:"invalid"}}},now,attempt)).toBeNull()
})
it("records success only for a complete measured panel and preserves prior success through a later failure",()=>{
 expect(completedMonitoringMeasurement({coverage:1,alertLevel:"ok",panelBaselineRate:0,panelCurrentRate:1})).toBe(true)
 for(const patch of [{coverage:0.5},{panelCurrentRate:null},{panelCurrentRate:NaN},{alertLevel:"insufficient_data"}])expect(completedMonitoringMeasurement({coverage:1,alertLevel:"ok",panelBaselineRate:0,panelCurrentRate:1,...patch})).toBe(false)
 const first=finishMonitoringCadence(monitoringCadenceClaim(baseline,now,attempt)!.next,"completed",now)
 const next=monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:first}},new Date("2026-12-05T08:00:00Z"),attempt)!
 expect(finishMonitoringCadence(next.next,"failed",new Date("2026-12-05T08:00:00Z")).lastSuccessfulAt).toBe(now.toISOString())
})
it("respects frequency changes without reusing the previous interval",()=>{
 const first=finishMonitoringCadence(monitoringCadenceClaim(baseline,now,attempt)!.next,"partial",now)
 const later=new Date("2026-12-05T08:00:00Z")
 expect(monitoringCadenceClaim({...baseline,recurringFrequency:"monthly",analysisSnapshot:{monitoringCadence:first}},later,attempt)).toBeNull()
 const monthly=monitoringCadenceClaim({...baseline,completedAt:new Date("2026-10-01T08:00:00Z"),recurringFrequency:"monthly"},now,attempt)!.next
 expect(monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:monthly}},later,attempt)?.next.frequency).toBe("weekly")
 const {frequency:discarded,...legacy}=monthly
 void discarded
 expect(monitoringCadenceClaim({...baseline,analysisSnapshot:{monitoringCadence:legacy}},later,attempt)).toBeNull()
})

it('runs one monthly short check inside the paid period instead of waiting until after expiry',()=>{
 const paidAt=new Date('2026-11-01T00:00:00Z'),subscriptionActiveUntil=new Date('2026-12-01T00:00:00Z')
 const paid={recurringFrequency:'monthly',completedAt:new Date('2026-11-03T00:00:00Z'),paidAt,subscriptionActiveUntil,analysisSnapshot:{}}
 expect(monitoringCadenceClaim(paid,new Date('2026-11-15T23:59:59Z'),attempt)).toBeNull()
 const claim=monitoringCadenceClaim(paid,new Date('2026-11-16T00:00:00Z'),attempt)!
 expect(claim.next).toMatchObject({policy:'paid-period-midpoint-v1',periodStart:paidAt.toISOString(),periodEnd:subscriptionActiveUntil.toISOString(),nextAttemptAt:subscriptionActiveUntil.toISOString()})
 for(const state of ['running','completed','partial','failed'] as const){
  const saved=state==='running'?claim.next:finishMonitoringCadence(claim.next,state,new Date('2026-11-16T00:00:01Z'))
  expect(monitoringCadenceClaim({...paid,analysisSnapshot:{monitoringCadence:saved}},new Date('2026-11-29T00:00:00Z'),attempt)).toBeNull()
 }
 expect(monitoringCadenceClaim(paid,subscriptionActiveUntil,attempt)).toBeNull()
})
it('waits for a late baseline and preserves a legacy attempt cooldown without buying a second check',()=>{
 const paid={recurringFrequency:'monthly',completedAt:new Date('2026-11-25T00:00:00Z'),paidAt:new Date('2026-11-01T00:00:00Z'),subscriptionActiveUntil:new Date('2026-12-01T00:00:00Z'),analysisSnapshot:{}}
 expect(monitoringCadenceClaim(paid,new Date('2026-11-24T00:00:00Z'),attempt)).toBeNull()
 expect(monitoringCadenceClaim(paid,new Date('2026-11-25T00:00:00Z'),attempt)).not.toBeNull()
 const legacy=monitoringCadenceClaim(baseline,now,attempt)!.next
 expect(monitoringCadenceClaim({...paid,analysisSnapshot:{monitoringCadence:legacy}},new Date('2026-11-29T00:00:00Z'),attempt)).toBeNull()
})
