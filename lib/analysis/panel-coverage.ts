import { coveragePlanHash, coverageScope, readPanelCoverage, validateCoverageGroups, type CoverageGroup } from "../coverage/journal"
export interface PanelCoverageGroup extends CoverageGroup {entityName:string;audienceName:string;questionCount:number;status:"covered"|"gap";questions:{query:string;quote:string;reviewedAt:string}[]}
export interface PanelCoverageSummaryData {
 version:"panel-coverage-summary-v1";state:"unconfigured"|"stale"|"invalid"|"gaps"|"covered"|"unknown";revision:number;planHash:string|null;
 expectedGroups:number;coveredGroups:number;groupCoverage:number|null;assignedQuestions:number;unassignedQuestions:string[];groups:PanelCoverageGroup[];
 dimensions:{dimension:"scope"|"need"|"intent"|"geography";expected:string[];covered:string[];missing:string[];state:"covered"|"gaps"|"unknown"}[];limitations:string[];reason:string|null
}
const limitations=["Покрытие относится к явно утверждённым требованиям панели, а не к доле рынка или полноте всех пользовательских формулировок.","Семантическое соответствие потребности, intent и географии утверждается оператором по точной цитате вопроса; это не независимая оценка качества разметки.","География вопроса не подтверждает фактическую геолокацию AI-поиска. Recognition не закрывает discovery-пробелы."]
function empty(state:PanelCoverageSummaryData["state"],reason:string,revision=0):PanelCoverageSummaryData{return{version:"panel-coverage-summary-v1",state,revision,planHash:null,expectedGroups:0,coveredGroups:0,groupCoverage:null,assignedQuestions:0,unassignedQuestions:[],groups:[],dimensions:[],limitations,reason}}
export function panelCoverageSummary(snapshot:unknown,generatedQueries?:unknown):PanelCoverageSummaryData{
 let audit:ReturnType<typeof readPanelCoverage>
 try{audit=readPanelCoverage(snapshot)}catch{return empty("invalid","Сохранённый контракт покрытия не прошёл проверку")}
 // Without an approved plan there is no prior contract that could be stale.
 if(!audit.plans.length)return empty("unconfigured","Ожидаемые группы покрытия ещё не утверждены оператором",audit.revision)
 let scope:ReturnType<typeof coverageScope>
 try{scope=coverageScope(snapshot,generatedQueries)}catch{return empty("stale","Бизнес-карта, вопросы или их утверждение изменились; покрытие N/A",audit.revision)}
 if(audit.businessMapHash!==scope.businessMapHash||audit.cardsHash!==scope.cardsHash)return empty("stale","Сохранённое покрытие относится к другой карте или версии карточек",audit.revision)
 const plan=audit.plans.at(-1)!
 if(coveragePlanHash(scope,plan.groups)!==plan.hash)return empty("invalid","Hash утверждённых требований не соответствует сохранённому плану",audit.revision)
 try{validateCoverageGroups(plan.groups,scope.map)}catch{return empty("invalid","Ожидаемые группы не соответствуют текущей утверждённой карте",audit.revision)}
 const active=audit.assignments.filter(a=>a.planHash===plan.hash&&!audit.revocations.some(r=>r.assignmentId===a.id))
 if(new Set(active.map(a=>a.query)).size!==active.length)return empty("invalid","Один вопрос неоднозначно назначен нескольким группам",audit.revision)
 if(active.some(a=>{const g=plan.groups.find(g=>g.id===a.groupId),c=scope.cards.find(c=>c.query===a.query);return!g||!c||c.decision!=="accept"||c.mentionRule.metric!==g.metric||c.entityId!==g.entityId||c.audienceId!==g.audienceId||!c.query.includes(a.quote)||!!c.measurementIntent&&c.measurementIntent!==g.intent}))return empty("invalid","Сохранённая привязка вопроса не соответствует утверждённой группе",audit.revision)
 const groups:PanelCoverageGroup[]=plan.groups.map(g=>{
  const assigned=active.filter(a=>a.groupId===g.id).filter(a=>scope.cards.some(c=>c.query===a.query&&c.decision==="accept"&&c.mentionRule.metric===g.metric&&c.entityId===g.entityId&&c.audienceId===g.audienceId&&c.query.includes(a.quote)&&(!c.measurementIntent||c.measurementIntent===g.intent)))
  return{...g,entityName:scope.map.entities.find(e=>e.id===g.entityId)!.name,audienceName:scope.map.audiences.find(a=>a.id===g.audienceId)!.name,questionCount:assigned.length,status:assigned.length>=g.minQuestions?"covered":"gap",questions:assigned.map(a=>({query:a.query,quote:a.quote,reviewedAt:a.at}))}
 })
 // A dimension is covered only if every approved requirement using that value has enough questions.
 const dimension=(key:"scope"|"need"|"intent"|"geography",values:(g:CoverageGroup)=>string|null)=>{
  const expected=[...new Set(groups.map(values).filter((v):v is string=>v!==null))]
  const covered=expected.filter(v=>groups.filter(g=>values(g)===v).every(g=>g.status==="covered"))
  const missing=expected.filter(v=>!covered.includes(v))
  return{dimension:key,expected,covered,missing,state:!expected.length?"unknown" as const:missing.length?"gaps" as const:"covered" as const}
 }
 const dimensions=[dimension("scope",g=>`${g.entityId}/${g.audienceId}/${g.metric}`),dimension("need",g=>`${g.audienceId}: ${g.need}`),dimension("intent",g=>g.intent),dimension("geography",g=>g.geographyName)]
 const unknownGeography=!scope.map.geography.length||scope.map.geography.some(g=>g.confidence!=="supported")||groups.some(g=>g.geographyName===null)
 if(unknownGeography)dimensions[3].state="unknown"
 const coveredGroups=groups.filter(g=>g.status==="covered").length
 const discovery=scope.cards.filter(c=>c.decision==="accept"&&c.mentionRule.metric!=="recognition")
 const unassignedQuestions=discovery.filter(c=>!active.some(a=>a.query===c.query)).map(c=>c.query)
 return{version:"panel-coverage-summary-v1",state:coveredGroups<groups.length?"gaps":unknownGeography?"unknown":"covered",revision:audit.revision,planHash:plan.hash,expectedGroups:groups.length,coveredGroups,groupCoverage:groups.length?100*coveredGroups/groups.length:null,assignedQuestions:active.length,unassignedQuestions,groups,dimensions,limitations:[...limitations,...(unknownGeography?["Географические требования заданы не полностью или содержат неподтверждённые области; общее покрытие географии unknown."]:[])],reason:null}
}
export function panelCoverageNotes(snapshot:unknown,generatedQueries?:unknown):string[]{
 const summary=panelCoverageSummary(snapshot,generatedQueries)
 if(["unconfigured","stale","invalid"].includes(summary.state))return[`Покрытие панели: N/A — ${summary.reason}.`]
 const missing=summary.groups.filter(g=>g.status==="gap")
 return[`Покрытие утверждённых требований панели: ${summary.coveredGroups}/${summary.expectedGroups} групп; ${summary.groupCoverage===null?"N/A":`${Math.round(summary.groupCoverage)}%`}. География ${summary.dimensions.find(d=>d.dimension==="geography")?.state??"unknown"}.`,...missing.map(g=>`Пробел: ${g.entityName} / ${g.audienceName} / ${g.need} / ${g.intent} / ${g.geographyName??"география не определена"}: ${g.questionCount}/${g.minQuestions} вопросов.`),...summary.limitations]
}
