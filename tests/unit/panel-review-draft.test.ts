import {readFileSync} from "node:fs"
import {expect,it} from "vitest"
import {createPanelReviewDraft,validatePanelReviewDraft,sealPanelReviewDraft,proposedMonitoringSelection} from "@/lib/quality/panel-review-draft"
const source=JSON.parse(readFileSync('docs/quality/pilots/public-three-businesses-approved-2026-11-28.json','utf8'))
const reseal=(draft:ReturnType<typeof createPanelReviewDraft>)=>{const {hash,...content}=draft;void hash;return sealPanelReviewDraft(content)}
it("creates a stable pending15-question proposal without mutating approvedv1 or authorizing reuse/calls",()=>{
 const before=JSON.stringify(source),draft=createPanelReviewDraft(source)
 expect(draft.hash).toBe(createPanelReviewDraft(source).hash)
 expect(JSON.stringify(source)).toBe(before)
 expect(draft).toMatchObject({status:"pending",humanReviewed:false,paidCallsAllowed:false,answerTransferAllowed:false})
 expect(draft.cases.reduce((n,item)=>n+item.questions.length,0)).toBe(15)
 const result=validatePanelReviewDraft(draft,source)
 expect(result).toMatchObject({valid:true,issues:[],humanReviewed:false,paidCallsAllowed:false,gatePassed:false})
 expect(result.coverage.every(row=>row.coveredGroups===5&&row.declaredGroups===5&&row.marketRepresentativenessVerified===false)).toBe(true)
})
it("removes the unsupportedbudget/self-pickup need and keeps seller separate from the productbrand",()=>{
 const draft=createPanelReviewDraft(source),retailer=draft.cases.find(item=>item.id==='21vek-smartphones')!
 expect(retailer.metric).toBe('seller')
 expect(retailer.questions.every(row=>row.expectedAnswer==='sellers'&&!/21vek/iu.test(row.query))).toBe(true)
 expect(retailer.questions[4].query).toContain('постоянной памятью 128 ГБ')
 expect(retailer.questions[4].query).not.toMatch(/недорог|бюджет|самовывоз/iu)
 expect(retailer.groups[4].evidence).toMatchObject({quote:'Постоянная память128 Гб',url:expect.stringContaining('iphone16')})
 expect(draft.cases.find(item=>item.id==='moysklad')!.questions.every(row=>row.query.includes('России'))).toBe(true)
})
it("rejects duplicatequestions and uncovereddeclared groups even after recomputing the draft hash",()=>{
 const duplicate=createPanelReviewDraft(source);duplicate.cases[0].questions[1].query=duplicate.cases[0].questions[0].query
 expect(validatePanelReviewDraft(reseal(duplicate),source).issues).toContain('mkd-master-minsk:duplicate-questions')
 const uncovered=createPanelReviewDraft(source);uncovered.cases[0].questions[1].groupId=uncovered.cases[0].groups[0].id
 const result=validatePanelReviewDraft(reseal(uncovered),source)
 expect(result.valid).toBe(false);expect(result.issues).toContain('mkd-master-minsk:uncovered-declared-groups')
 expect(result.coverage[0].missingGroupIds).toEqual(['mkd-master-minsk-need-2'])
})
it("rejects missingstructured geography, absenttextgeography and a foreigncountry in the scope",()=>{
 const missing=createPanelReviewDraft(source)
 const raw=JSON.parse(JSON.stringify(missing));delete raw.cases[0].questions[0].geography.country
 expect(validatePanelReviewDraft(raw,source).valid).toBe(false)
 const noText=createPanelReviewDraft(source);noText.cases[2].questions[1].query='Какие сервисы учёта рассмотреть для интернет-магазина?'
 expect(validatePanelReviewDraft(reseal(noText),source).issues).toContain('moysklad/moysklad-q2:missing-or-mismatched-geography')
 const foreign=createPanelReviewDraft(source);foreign.cases[0].groups[0].geography.country='RU'
 expect(validatePanelReviewDraft(reseal(foreign),source).issues).toContain('mkd-master-minsk/mkd-master-minsk-need-1:scope-geography-mismatch')
})
it("detects hash tampering, v1binding drift, targetbrandleakage and forgedhumanapproval",()=>{
 const tampered=createPanelReviewDraft(source);tampered.cases[0].questions[0].query+=' Изменение'
 expect(validatePanelReviewDraft(tampered,source).issues).toContain('draft-hash-mismatch')
 const drift=createPanelReviewDraft(source);drift.cases[0].questions[0].sourceQuestionHash='a'.repeat(64)
 expect(validatePanelReviewDraft(reseal(drift),source).issues).toContain('mkd-master-minsk/mkd-master-minsk-q1:v1-binding-mismatch')
 const named=createPanelReviewDraft(source);named.cases[1].questions[0].query+=' 21vek.by'
 expect(validatePanelReviewDraft(reseal(named),source).issues).toContain('21vek-smartphones/21vek-smartphones-q1:target-name-in-discovery-question')
 expect(validatePanelReviewDraft({...createPanelReviewDraft(source),humanReviewed:true},source).valid).toBe(false)
 expect(validatePanelReviewDraft({...createPanelReviewDraft(source),status:'approved'},source).valid).toBe(false)
})
it("proposes deterministicsame-panel strata and refuses a smaller limit that would omit needs",()=>{
 const item=createPanelReviewDraft(source).cases[0],proposed=proposedMonitoringSelection(item)
 expect(proposed).toMatchObject({status:'proposed',minimumQuestions:5,paidCallsAllowed:false,humanReviewed:false})
 expect(proposed.selectedQuestionIds).toHaveLength(5)
 expect(proposedMonitoringSelection({...item,groups:[...item.groups].reverse(),questions:[...item.questions].reverse()})).toEqual(proposed)
 expect(proposedMonitoringSelection(item,3)).toMatchObject({status:'insufficient_capacity',selectedQuestionIds:[],missingGroupIds:item.groups.map(g=>g.id)})
 expect(()=>proposedMonitoringSelection(item,0)).toThrow('Invalid draft monitoring limit')
})
