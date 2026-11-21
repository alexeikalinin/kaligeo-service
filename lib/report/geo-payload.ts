import { panelCoverageSummary } from "../analysis/panel-coverage"
import type { BusinessMap } from "../questions/business-map"
import { createHash } from "node:crypto"
import { literalMention, measureEntities } from "../analysis/entity-visibility"
import { isBrandQuestion } from "../analysis/query-methodology"
import type { QuestionCard } from "../questions/question-cards"
import type { GeoMetric, GeoReportPayload } from "./geo-payload-types"
import { formatGeoMetric } from "./geo-payload-types"
import { PLATFORM_NAMES } from "./platform-labels"
export interface GeoReportInput {
  id?:string;companyName:string;websiteUrl?:string;niche?:string;market?:string;tier?:string;
  createdAt?:Date|string;completedAt?:Date|string|null;generatedQueries?:unknown;selectedPlatforms?:string[];
  competitors?:string[];analysisSnapshot:unknown;report?:unknown;factualReport?:{metrics:unknown;notes:string[]};
  queryResults?:{id:string;platform:string;query:string;response:string}[]
}
function stable(value: unknown): string {
  if(value instanceof Date)return JSON.stringify(value.toISOString())
  if(value===undefined)return "null"
  if(value===null||typeof value!=="object")return JSON.stringify(value)
  if(Array.isArray(value))return `[${value.map(stable).join(",")}]`
  return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${JSON.stringify(k)}:${stable(v)}`).join(",")}}`
}
/** Hash only saved report inputs; no current provider defaults and no render timestamp. */
export function reportFingerprint(job: GeoReportInput): string {
  const snapshot=job.analysisSnapshot&&typeof job.analysisSnapshot==="object"&&!Array.isArray(job.analysisSnapshot)?{...job.analysisSnapshot as Record<string,unknown>}:job.analysisSnapshot
  if(snapshot&&typeof snapshot==="object")for(const key of ["reportPayload","exportArtifacts","internalAiUsage","platformPreflight","questionPreparation"])delete (snapshot as Record<string,unknown>)[key]
  const answers=(job.queryResults??[]).map(r=>({id:r.id,platform:r.platform,query:r.query,response:r.response})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
  return createHash("sha256").update(stable({version:"geo-report-v1",id:job.id,companyName:job.companyName,websiteUrl:job.websiteUrl,niche:job.niche,market:job.market,tier:job.tier,createdAt:job.createdAt,completedAt:job.completedAt,queries:job.generatedQueries,platforms:[...(job.selectedPlatforms??[])].sort(),competitors:job.competitors,snapshot,report:job.report,answers,factualReport:job.factualReport??null})).digest("hex")
}
const metric=(numerator:number,denominator:number,state:GeoMetric["state"]):GeoMetric=>({numerator,denominator,value:state==="measured"&&denominator>0?Math.round(100*numerator/denominator):null,unit:"percent",state:denominator===0&&state!=="historical"?"not_measured":state})
export function buildGeoReportPayload(job:GeoReportInput):GeoReportPayload{
 const s=job.analysisSnapshot as {scoreVersion?:string;methodologyVersion?:string;entityMeasurementVersion?:string;questionCards?:QuestionCard[];measurementPassport?:{hash?:string};citationMetrics?:unknown;recommendationMetrics?:unknown;entitySoV?:unknown;modelIdentity?:unknown;factualAudit?:unknown;renderedContentAudit?:unknown;businessMap?:BusinessMap}|null
 const platforms=[...new Set(job.selectedPlatforms??[])].sort()
 const historical=s?.scoreVersion!=="entity-frequency-v1"||!s.entityMeasurementVersion||!Array.isArray(s.questionCards)||!Array.isArray(job.generatedQueries)||!platforms.length
 const cards=historical?[]:s!.questionCards!.filter(c=>c.decision==="accept"&&(job.generatedQueries as unknown[]).includes(c.query))
 const contractInvalid=!historical&&((job.generatedQueries as string[]).some(q=>cards.filter(c=>c.query===q).length!==1)||new Set(job.generatedQueries as string[]).size!==(job.generatedQueries as string[]).length||cards.some(c=>!c.mentionRule.names.length||c.mentionRule.names.some(n=>!n.trim())))
 const discovery=cards.filter(c=>c.mentionRule.metric!=="recognition"&&!isBrandQuestion(c.query))
 const recognition=cards.filter(c=>c.mentionRule.metric==="recognition"||isBrandQuestion(c.query))
 const warnings:string[]=[]
 function count(panel:QuestionCard[],selected:string[]){
  let answers=0,mentions=0;const answerIds:string[]=[]
  for(const platform of selected)for(const card of panel){
   const rows=(job.queryResults??[]).filter(r=>r.platform===platform&&r.query===card.query)
   if(rows.length>1){warnings.push(`Неоднозначные ответы: ${platform} / ${card.query}`);continue}
   if(rows.length!==1||!rows[0].response.trim())continue
   const row=rows[0];answers++;answerIds.push(row.id)
   if(card.mentionRule.names.some(n=>literalMention(row.response,n)>=0))mentions++
  }
  const expected=panel.length*selected.length,state=historical?"historical":contractInvalid?"partial":answers===expected?"measured":"partial"
  return {mention:metric(mentions,answers,state),coverage:metric(answers,expected,historical?"historical":contractInvalid?"partial":"measured"),answerIds}
 }
 const d=count(discovery,platforms),r=count(recognition,platforms)
 if(contractInvalid)warnings.push("Карточки не покрывают сохранённую панель однозначно: сводный показатель не измерен.")
 if(historical)warnings.push("Исторический отчёт: утверждённый контракт сущностей не сохранён. Старый score не объявляется актуальной GEO-метрикой.")
 if(!historical&&d.mention.state!=="measured")warnings.push("Discovery-панель неполна или пуста: сводная частота упоминаний не публикуется как ноль.")
 return {version:"geo-report-v1",fingerprint:reportFingerprint(job),methodology:s?.methodologyVersion??null,scoreVersion:s?.scoreVersion??null,state:historical?"historical":d.mention.state==="measured"?"measured":"partial",completedAt:job.completedAt?new Date(job.completedAt).toISOString():null,passportHash:s?.measurementPassport?.hash??null,
  discovery:d,recognition:r,platforms:platforms.map(platform=>{const a=count(discovery,[platform]),b=count(recognition,[platform]);return{platform,discovery:a.mention,coverage:a.coverage,recognition:b.mention}}),
  questionCoverage:panelCoverageSummary(job.analysisSnapshot,job.generatedQueries),
  evidence:{citation:s?.citationMetrics??null,recommendation:s?.recommendationMetrics??null,entitySoV:s?.entitySoV??null,modelIdentity:s?.modelIdentity??null,facts:job.factualReport?.metrics??null,renderedContent:s?.renderedContentAudit??null},entities:!historical&&s?.businessMap?measureEntities((job.queryResults??[]).filter(row=>d.answerIds.includes(row.id)),cards,s.businessMap):[],warnings:[...new Set(warnings)]}
}
export function geoPayloadNotes(p:GeoReportPayload):string[]{
 return [`Контракт отчёта: ${p.version}; fingerprint ${p.fingerprint}; методика ${p.methodology??"не сохранена"}.`,
  `Discovery: упоминания ${formatGeoMetric(p.discovery.mention)}; покрытие ${formatGeoMetric(p.discovery.coverage)}. Recognition отдельно: ${formatGeoMetric(p.recognition.mention)}.`,
  ...p.platforms.map(s=>`${PLATFORM_NAMES[s.platform]??s.platform}: discovery ${formatGeoMetric(s.discovery)}; coverage ${formatGeoMetric(s.coverage)}; recognition ${formatGeoMetric(s.recognition)}.`),...p.warnings]
}
/** Compatibility projection only for existing display components. No weighted score is recomputed. */
export function canonicalReportMetrics(job:GeoReportInput){
 const payload=buildGeoReportPayload(job)
 const projection=payload.state!=="measured"?null:{overallScore:payload.discovery.mention.value!,visibilityScores:Object.fromEntries(payload.platforms.map(p=>[p.platform,{platform:p.platform,score:p.discovery.value!,rawScore:p.discovery.value!,mentionRate:p.discovery.value!,citationRate:p.discovery.value!,mentionCount:p.discovery.numerator,totalQueries:p.discovery.denominator,positiveCount:0}]))}
 return {payload,projection,notes:geoPayloadNotes(payload),coverage:payload.platforms.map(p=>({platform:p.platform,answered:p.coverage.numerator,expected:p.coverage.denominator}))}
}
