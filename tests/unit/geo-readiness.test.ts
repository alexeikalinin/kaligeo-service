import {expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
import {checkRoadmapReadiness} from '@/scripts/quality/check-geo-readiness.mjs'
const roadmap=readFileSync('docs/quality/measurement-and-audit-roadmap-2026-11-19.md','utf8')
const state=JSON.parse(readFileSync('docs/quality/release-state.json','utf8'))
it('derives the release label from exactly forty checklist decisions',()=>{
 const result=checkRoadmapReadiness(roadmap,state)
 expect(result.total).toBe(40);expect(result.remaining+result.completed).toBe(40)
 expect(result.label).toBe(state.label);expect(result.acceptanceIndependentlyVerified).toBe(false)
})
it('rejects inflated state, altered denominator, inconsistent headings and missing groups',()=>{
 const synthetic=Array.from({length:8},(_,i)=>`### G${i+1}. Example — 0/5\n\n${Array(5).fill('- ☐ Criterion').join('\n')}\n\n`).join('')+'**Текущий статус: 0/40**'
 const baseline={completedCriteria:0,totalCriteria:40,displayPercent:0,label:'GEO update: 0/40 — 0%'}
 for(const field of [{completedCriteria:40},{displayPercent:100},{totalCriteria:41},{label:'GEO update: 40/40 — 100%'}])expect(()=>checkRoadmapReadiness(synthetic,{...baseline,...field})).toThrow('Release state')
 expect(()=>checkRoadmapReadiness(synthetic.replace('Example — 0/5','Example — 1/5'),baseline)).toThrow('mismatch')
 expect(()=>checkRoadmapReadiness(synthetic.replace('- ☐ Criterion','- ✅ Criterion'),baseline)).toThrow('mismatch')
 expect(()=>checkRoadmapReadiness(synthetic.replace('### G8.','### G9.'),baseline)).toThrow('eight')
})
