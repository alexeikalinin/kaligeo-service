import {expect,it} from 'vitest'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {isolatedPilotTarget,pilotPlan,pilotApproval,reservePilotCallback,waveReady,pilotResponseCost} from '@/scripts/quality/monitoring-pilot.mjs'
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const now=new Date('2026-12-14T12:00:00Z'),scopeHash='a'.repeat(64)
const approval=()=>({version:'monitoring-pilot-approval-v1',pilotId:pilotPlan.pilotId,planHash:digest(pilotPlan),scopeHash,maxPaidCallbacks:60,maxReserveUsd:3,allowPaid:true,approvedBy:'Actual reviewer',approvalText:'Explicit external approval record required; synthetic test only',approvedAt:'2026-12-14T11:00:00Z',expiresAt:'2026-12-17T00:00:00Z'})
it('refuses production, role/database ambiguity and missing paid approval before execution',()=>{
 expect(isolatedPilotTarget('postgresql://geo_monitor_pilot:test@127.0.0.1:51000/kaligeo_monitor_pilot')).toContain('127.0.0.1')
 for(const raw of [undefined,'postgresql://x:test@127.0.0.1:51000/kaligeo_monitor_pilot','postgresql://geo_monitor_pilot:test@db.example.com:51000/kaligeo_monitor_pilot','postgresql://geo_monitor_pilot:test@127.0.0.1:51000/postgres','postgresql://geo_monitor_pilot:test@127.0.0.1:51000/kaligeo_monitor_pilot?host=prod'])expect(()=>isolatedPilotTarget(raw)).toThrow()
 expect(pilotApproval(approval(),scopeHash,now)).toMatchObject({allowPaid:true})
 for(const changed of [{allowPaid:false},{maxPaidCallbacks:61},{maxReserveUsd:4},{scopeHash:'b'.repeat(64)},{planHash:'b'.repeat(64)},{approvedAt:'2026-12-15T00:00:00Z'},{expiresAt:'2026-12-14T00:00:00Z'}])expect(()=>pilotApproval({...approval(),...changed},scopeHash,now)).toThrow()
})
it('counts failed and uncertain calls permanently and never retries a reserved identity',()=>{
 const ledger={attempts:[] as {identity:string;status:string}[]}
 reservePilotCallback(ledger,'first',now)
 ledger.attempts[0].status='failed-or-unknown'
 expect(()=>reservePilotCallback(ledger,'first',now)).toThrow('Already attempted')
 for(let n=1;n<60;n++)reservePilotCallback(ledger,'cell-'+n,now)
 expect(ledger.attempts).toHaveLength(60)
 expect(()=>reservePilotCallback(ledger,'sixty-first',now)).toThrow('exhausted')
})
it('requires real ordered 24h wave separation and reuses a completed stage',()=>{
 expect(waveReady('baseline',{completedStages:{}},now)).toBe('ready')
 expect(()=>waveReady('short',{completedStages:{}},now)).toThrow('Prior stage')
 expect(()=>waveReady('followup',{completedStages:{baseline:'2026-12-14T11:59:59Z'}},now)).toThrow('24 elapsed')
 expect(waveReady('followup',{completedStages:{baseline:'2026-12-13T12:00:00Z'}},now)).toBe('ready')
 expect(()=>waveReady('confirmation',{completedStages:{baseline:'2026-12-10T00:00:00Z'}},now)).toThrow('Prior stage')
 expect(waveReady('confirmation',{completedStages:{followup:'2026-12-13T12:00:00Z'}},now)).toBe('ready')
 expect(waveReady('baseline',{completedStages:{baseline:now.toISOString()}},now)).toBe('already-complete')
})
it('default CLI is an offline dry-run with no approval, env, DB or provider dependencies',()=>{
 const run=spawnSync(process.execPath,['scripts/quality/monitoring-pilot.mjs'],{encoding:'utf8',timeout:10000,env:{PATH:process.env.PATH}})
 expect(run.status,run.stderr).toBe(0)
 expect(JSON.parse(run.stdout)).toMatchObject({execute:false,plan:{maxPaidCallbacks:60,totalReserveUsd:3},aiCalls:0,databaseWrites:0,email:false})
},15000)

it('rejects unknown, invalid or expanded provider token usage instead of releasing the price guard',()=>{
 expect(pilotResponseCost({inputTokens:835,outputTokens:1000})).toEqual({withinEnvelope:true,conservativeCostUsd:0.024175})
 for(const metadata of [undefined,{inputTokens:null,outputTokens:10},{inputTokens:-1,outputTokens:10},{inputTokens:1.5,outputTokens:10},{inputTokens:10,outputTokens:Infinity}])expect(pilotResponseCost(metadata)).toEqual({withinEnvelope:false,conservativeCostUsd:null})
 expect(pilotResponseCost({inputTokens:836,outputTokens:1000}).withinEnvelope).toBe(false)
 expect(pilotResponseCost({inputTokens:835,outputTokens:1001}).withinEnvelope).toBe(false)
})
