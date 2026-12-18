import { mapHash, validateBusinessMap } from "../questions/business-map"
import { assertFactualEvidenceBindings, assertAnswerUnchanged, factAppliesAt, readFactualAudit, type FactAnswer, type FactualAudit } from "../facts/journal"
const percentage=(n:number,d:number)=>d?100*n/d:null
/** Metrics describe explicitly registered claims only, never all factual statements in an answer. */
export function factualMetrics(a:FactualAudit){
 const approved=a.facts.filter(f=>a.factApprovals.some(r=>r.factId===f.id&&r.factVersion===f.version))
 const factCount=new Set(approved.map(f=>f.id)).size
 const claims=a.claims.filter(c=>approved.some(f=>f.id===c.factId&&f.version===c.factVersion&&factAppliesAt(a,f,c.answer.recordedAt)))
 const last=claims.map(c=>({c,review:a.reviews.filter(r=>r.claimId===c.id).at(-1)}))
 const correct=last.filter(r=>r.review?.verdict==="correct").length,contradicted=last.filter(r=>r.review?.verdict==="contradicted").length,unresolved=last.filter(r=>r.review?.verdict==="unresolved").length
 const reviewed=correct+contradicted+unresolved,resolved=correct+contradicted
 const resolvedFacts=new Set(last.filter(r=>r.review&&r.review.verdict!=="unresolved").map(r=>r.c.factId)).size
 const canonical=(url:string)=>{const u=new URL(url);u.hash="";return u.href}
 const expectedSourcePairs=claims.reduce((count,c)=>count+new Set(c.answer.links.map(l=>canonical(l.url))).size,0)
 const support=claims.flatMap(c=>{const pairs=[...new Set(a.sourceReviews.filter(r=>r.claimId===c.id).map(r=>canonical(r.linkUrl)))];return pairs.map(url=>a.sourceReviews.filter(r=>r.claimId===c.id&&canonical(r.linkUrl)===url).at(-1)!)})
 const supported=support.filter(r=>r.verdict==="supported").length,sourceContradicted=support.filter(r=>r.verdict==="contradicted").length
 return {version:"factual-metrics-v1" as const,approvedFacts:factCount,approvedFactVersions:approved.length,staleClaims:a.claims.length-claims.length,registeredClaims:claims.length,correct,contradicted,unresolved,pending:claims.length-reviewed,reviewCoverage:percentage(reviewed,claims.length),resolutionRate:percentage(resolved,claims.length),factualAccuracy:percentage(correct,resolved),resolvedFactCoverage:percentage(resolvedFacts,factCount),resolvedFacts,
 sourceSupport:{expectedLinkedPairs:expectedSourcePairs,reviewCoverage:percentage(support.length,expectedSourcePairs),reviewedPairs:support.length,nativeReviewedPairs:support.filter(r=>r.linkOrigin==="provider_citation").length,textUrlReviewedPairs:support.filter(r=>r.linkOrigin==="text_url").length,supported,contradicted:sourceContradicted,unresolved:support.length-supported-sourceContradicted,supportRate:percentage(supported,supported+sourceContradicted)},
 limitation:"Ручная оценка только зарегистрированных утверждений относительно утверждённых версий фактов, применимых на дату сохранения ответа. Это не автоматическая проверка всех фактов ответа, не независимый heldout и не доказательство причин AI-видимости."}
}
export function factualReadState(snapshot:unknown,answers?:readonly FactAnswer[]):{status:"absent"|"invalid-contract"|"stale-scope"|"unverified-answers"|"stale-answers"|"verified";audit:FactualAudit|null}{
 if(!(snapshot as {factualAudit?:unknown}|null)?.factualAudit)return{status:"absent",audit:null}
 let audit:FactualAudit
 try{audit=readFactualAudit(snapshot)}catch{return{status:"invalid-contract",audit:null}}
 try{assertFactualEvidenceBindings(audit)}catch{return{status:"invalid-contract",audit}}
 try{
  const s=snapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string}}
  const hash=mapHash(validateBusinessMap(s.businessMap))
  if(s.businessMapReview?.state!=="approved"||s.businessMapReview.hash!==hash||audit.businessMapHash!==hash)return{status:"stale-scope",audit}
 }catch{return{status:"stale-scope",audit}}
 if(audit.claims.length&&!answers)return{status:"unverified-answers",audit}
 for(const c of audit.claims){
  const matching=(answers??[]).filter(a=>a.kind===c.answer.kind&&a.id===c.answer.id)
  if(matching.length!==1)return{status:"stale-answers",audit}
  try{assertAnswerUnchanged(c,matching[0])}catch{return{status:"stale-answers",audit}}
 }
 return{status:"verified",audit}
}
/** Public projection only; raw captured documents, reviewer names/rationales and events never escape. */
export function factualMetricsForSnapshot(snapshot:unknown,answers?:readonly FactAnswer[]):ReturnType<typeof factualMetrics>|null{
 const result=factualReadState(snapshot,answers)
 return result.status==="verified"&&result.audit?factualMetrics(result.audit):null
}
export function factsNotes(snapshot:unknown,answers?:readonly FactAnswer[]):string[]{
 const result=factualReadState(snapshot,answers)
 if(result.status==="absent")return[]
 if(result.status!=="verified"||!result.audit){
  const reason=result.status==="stale-scope"?"бизнес-карта изменена или её одобрение неактуально":result.status==="unverified-answers"?"актуальные исходные ответы не переданы для проверки provenance":result.status==="stale-answers"?"сохранённые ответы удалены, изменены или не совпадают с reviewed evidence":"сохранённый контракт не прошёл проверку"
  return[`Фактический аудит: N/A — ${reason}. Ручная история сохранена; прежняя accuracy не используется как текущая.`]
 }
 const metrics=factualMetrics(result.audit)
 const rate=(n:number|null)=>n===null?"N/A":`${Math.round(n)}%`
 return [`Факты: ${metrics.approvedFacts} утверждённых фактов (${metrics.approvedFactVersions} версий); устаревших привязок ${metrics.staleClaims}; зарегистрировано ${metrics.registeredClaims} утверждений, верных ${metrics.correct}, противоречащих ${metrics.contradicted}, unresolved ${metrics.unresolved}, ожидают review ${metrics.pending}. Условная factual accuracy ${rate(metrics.factualAccuracy)} (${metrics.correct}/${metrics.correct+metrics.contradicted}); покрытие ручным review ${rate(metrics.reviewCoverage)}; покрытие реестра разрешёнными оценками ${rate(metrics.resolvedFactCoverage)} (${metrics.resolvedFacts}/${metrics.approvedFacts}).`,
 `Поддержка источником: вручную рассмотрено ${metrics.sourceSupport.reviewedPairs}/${metrics.sourceSupport.expectedLinkedPairs} наблюдаемых пар claim–URL (native ${metrics.sourceSupport.nativeReviewedPairs}, text URL ${metrics.sourceSupport.textUrlReviewedPairs}); supported ${metrics.sourceSupport.supported}, contradicted ${metrics.sourceSupport.contradicted}, unresolved ${metrics.sourceSupport.unresolved}. Условная доля поддержки ${rate(metrics.sourceSupport.supportRate)}. Native citation и text URL сами по себе не подтверждают смысловую поддержку.`,metrics.limitation]
}
