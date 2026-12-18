import { createHash } from "node:crypto"
import { isIP } from "node:net"
import { isPublicAddress } from "./public-page-fetch"
import type { TechnicalFinding, TechnicalPageAudit } from "./technical-page-audit"

export interface AddressedGeoRecommendation {
  id:string
  url:string
  requestedUrl:string
  observedAt:string
  findingId:string
  severity:"high"|"medium"|"low"
  evidence:string
  action:string
  verification:{check:string;expected:string}
  expectedGeoMetric:"discovery-mention-rate"|"native-owned-citation-rate"
  effect:"hypothesis"
  limitation:string
}
export interface AddressedGeoRecommendations {
  version:"addressed-geo-recommendations-v1"
  state:"observed"|"not_measured"|"stale"|"partial"
  checkedAt:string|null
  scope:{websiteUrl:string|null;selected:number;discovered:number;omitted:number}
  recommendations:AddressedGeoRecommendation[]
  omittedRecommendations:number
  unknownFindings:number
  notes:string[]
}
interface Input {websiteUrl?:string;analysisSnapshot:unknown;createdAt?:Date|string}
interface Rule {action:string;check:string;expected:string;metric:AddressedGeoRecommendation["expectedGeoMetric"];limitation:string}
const VERSION="addressed-geo-recommendations-v1" as const
const MAX_RECOMMENDATIONS=24
const COMMON_LIMITATION="Влияние правки на GEO — гипотеза. Проверить сопоставимой панелью после изменения; рост, срок эффекта, реальный обход и цитирование не установлены."
const RULES:Record<string,Rule>={
  http:{action:"Если URL предназначен для публичного доступа, установить причину сохранённого HTTP-статуса и проверить целевой ответ и цепочку переходов. Не снимать ограничения доступа автоматически.",check:"http",expected:"Повторный ограниченный HTTP-запрос даёт ожидаемый публичный ответ; цепочка переходов проверена.",metric:"discovery-mention-rate",limitation:"Ответ из сети KaliGEO не доказывает доступ из сети AI-провайдера."},
  "index-directives":{action:"Сопоставить найденный noindex с назначением этой страницы. Если она должна индексироваться, согласовать и исправить конкретную директиву в HTML или X-Robots-Tag.",check:"index-directives",expected:"Повторная проверка этого URL не обнаруживает непреднамеренный noindex в Googlebot scope.",metric:"native-owned-citation-rate",limitation:"Проверен Googlebot scope; отсутствие noindex не доказывает индексирование или изменение поведения других систем."},
  canonical:{action:"Проверить сохранённые canonical на этом URL. Устранить конфликт нескольких тегов или невалидный href, согласовав единственную целевую страницу. Внешний canonical сам по себе не является ошибкой.",check:"canonical",expected:"Повторный HTML содержит не более одного согласованного canonical с валидным HTTP(S) href; его целевой URL проверен отдельно.",metric:"native-owned-citation-rate",limitation:"Выбор canonical поисковой системой и правильность стратегии каноникализации этой проверкой не установлены."},
  "json-ld":{action:"Исправить синтаксис конкретных JSON-LD блоков на этом URL, затем отдельно сопоставить разметку с видимыми фактами страницы.",check:"json-ld",expected:"Повторная JSON-проверка тех же блоков: invalid JSON = 0. Отдельно проверено соответствие фактам страницы.",metric:"native-owned-citation-rate",limitation:"Это ошибка JSON-синтаксиса, а не доказательство полной ошибки Schema.org или причины отсутствия бренда."},
}
for(const agent of ["Googlebot","OAI-SearchBot","PerplexityBot"]){
  RULES[`robots-${agent}`]={action:`Сопоставить запрет robots.txt для ${agent} и этого пути с назначением страницы. Если обход должен быть разрешён, согласовать изменение соответствующей директивы, сохранив нужные ограничения.`,check:`robots-${agent}`,expected:`Повторный разбор robots.txt разрешает нужный путь для ${agent}, если это утверждённая политика владельца.`,metric:"native-owned-citation-rate",limitation:"Robots-директива не доказывает фактическое посещение, индексирование или цитирование; правила обучения моделей здесь не проверялись."}
}
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==="object"&&!Array.isArray(value)}
function safeUrl(value:unknown):URL|null{
  if(typeof value!=="string")return null
  try{
    const url=new URL(value),host=url.hostname.replace(/^\[|\]$/g,"").toLowerCase()
    if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.port&&!["80","443"].includes(url.port))return null
    if(host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal")||isIP(host)&&!isPublicAddress(host))return null
    url.hash=""
    return url
  }catch{return null}
}
function timestamp(value:unknown):value is string{return typeof value==="string"&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value}
const integer=(value:unknown):value is number=>Number.isInteger(value)&&typeof value==="number"&&value>=0
function failure(state:AddressedGeoRecommendations["state"],reason:string,websiteUrl:string|null=null):AddressedGeoRecommendations{
  return {version:VERSION,state,checkedAt:null,scope:{websiteUrl,selected:0,discovered:0,omitted:0},recommendations:[],omittedRecommendations:0,unknownFindings:0,notes:[`Адресные GEO-рекомендации: N/A — ${reason}`]}
}
function validFinding(value:unknown):value is TechnicalFinding{
  return record(value)&&typeof value.id==="string"&&["pass","fail","unknown","info"].includes(String(value.status))&&["high","medium","low"].includes(String(value.severity))&&typeof value.evidence==="string"&&value.evidence.length<=16_000&&typeof value.action==="string"
}
/** Pure read-time interpretation of saved, bounded HTTP evidence. Never fetches URLs or modifies a job. */
export function buildAddressedGeoRecommendations(input:Input):AddressedGeoRecommendations{
  const website=safeUrl(input.websiteUrl)
  if(!website)return failure("not_measured","текущий URL сайта отсутствует или не подходит для сопоставления.")
  const raw=record(input.analysisSnapshot)?input.analysisSnapshot.technicalAudit:undefined
  if(!record(raw)||raw.version!=="technical-site-v1")return failure("not_measured","сохранённый технический аудит отсутствует или его версия не поддерживается.",website.href)
  if(!timestamp(raw.checkedAt)||!integer(raw.selected)||raw.selected<1||raw.selected>20||!integer(raw.discovered)||raw.discovered<raw.selected||!integer(raw.omitted)||raw.omitted!==raw.discovered-raw.selected||!Array.isArray(raw.pages)||raw.pages.length!==raw.selected){
    return failure("partial","время, выбранные страницы или счётчики сохранённого технического аудита неполны.",website.href)
  }
  if(input.createdAt!==undefined){
    const createdAt=new Date(input.createdAt).getTime()
    if(!Number.isFinite(createdAt)||Date.parse(raw.checkedAt)<createdAt)return failure("stale","проверка предшествует текущему аудиту либо дата текущего аудита не подтверждена.",website.href)
  }
  const first=record(raw.pages[0])?safeUrl(raw.pages[0].url):null
  // v1 has no explicit input URL/hash. A matching saved seed is required; redirects alone cannot establish it.
  if(first?.href!==website.href)return failure("stale","сохранённый исходный URL не совпадает с текущим сайтом. Для старой redirect-записи без исходного URL нужен новый замер.",website.href)
  const pages:TechnicalPageAudit[]=[]
  const seen=new Set<string>()
  for(const value of raw.pages){
    if(!record(value)||!timestamp(value.checkedAt)||value.checkedAt!==raw.checkedAt||!Array.isArray(value.findings)||value.findings.length>30||!value.findings.every(validFinding)||new Set(value.findings.map(f=>f.id)).size!==value.findings.length){
      return failure("partial","часть сохранённых страниц не имеет однозначных времени или findings.",website.href)
    }
    const requested=safeUrl(value.url),final=safeUrl(value.finalUrl)
    if(!requested||!final||requested.origin!==website.origin||final.origin!==website.origin)return failure("stale","requested/final URL страницы выходит за текущий origin либо его происхождение не подтверждено.",website.href)
    if(seen.has(requested.href))return failure("partial","в выбранной панели технических страниц есть дублирующийся URL.",website.href)
    seen.add(requested.href)
    if(!integer(value.httpStatus)||value.httpStatus<100||value.httpStatus>599)return failure("partial","для части выбранных страниц HTTP-ответ не получен; сетевой сбой не становится доказанным дефектом.",website.href)
    const http=value.findings.find(f=>f.id==="http")
    if(!http||http.status!==(value.httpStatus>=200&&value.httpStatus<300?"pass":"fail")||!http.evidence.startsWith(`HTTP ${value.httpStatus};`))return failure("partial","HTTP-статус и сохранённое evidence не согласованы.",website.href)
    pages.push(value as unknown as TechnicalPageAudit)
  }
  const recommendations:AddressedGeoRecommendation[]=[]
  let unknownFindings=0
  for(const page of pages)for(const finding of page.findings){
    const rule=Object.prototype.hasOwnProperty.call(RULES,finding.id)?RULES[finding.id]:undefined
    if(rule&&finding.status==="unknown")unknownFindings++
    if(!rule||finding.status!=="fail"||!finding.evidence.trim())continue
    // Non-success responses prove only their HTTP observation, never HTML/robots findings.
    if(finding.id!=="http"&&(page.httpStatus!<200||page.httpStatus!>=300))continue
    const id=createHash("sha256").update(JSON.stringify([VERSION,website.href,page.url,page.finalUrl,page.checkedAt,finding.id,finding.evidence])).digest("hex")
    recommendations.push({id,url:safeUrl(page.finalUrl)!.href,requestedUrl:safeUrl(page.url)!.href,observedAt:page.checkedAt,findingId:finding.id,severity:finding.severity,evidence:finding.evidence,
      action:rule.action,verification:{check:rule.check,expected:rule.expected},expectedGeoMetric:rule.metric,effect:"hypothesis",limitation:`${rule.limitation} ${COMMON_LIMITATION}`})
  }
  const selected=recommendations.slice(0,MAX_RECOMMENDATIONS),omittedRecommendations=recommendations.length-selected.length
  const scope={websiteUrl:website.href,selected:raw.selected,discovered:raw.discovered,omitted:raw.omitted}
  const notes=[`Адресные GEO-рекомендации: сохранённая техническая проверка ${raw.checkedAt}; выбрано ${scope.selected}/${scope.discovered} URL, вне обхода ${scope.omitted}. Наличие этих рекомендаций не означает полный аудит сайта.`,
    ...(selected.length?selected.map(item=>`${item.url} (${item.observedAt}), проверка ${item.findingId}. Доказательство: ${item.evidence} Действие: ${item.action} Проверка выполнения: ${item.verification.expected} GEO-повтор: ${item.expectedGeoMetric==="discovery-mention-rate"?"доля discovery-упоминаний":"native owned citation rate (при поддержке и полном контракте citations; иначе N/A)"}. ${item.limitation}`):["Адресных действий по подтверждённым fail-findings в выбранных страницах нет; отсутствие рекомендаций не доказывает техническую полноту или готовность к цитированию."]),
    ...(unknownFindings?[`Неизвестных поддерживаемых проверок: ${unknownFindings}; они не превращаются в рекомендации.`]:[]),
    ...(omittedRecommendations?[`В сводку вошли первые ${MAX_RECOMMENDATIONS} рекомендаций; ещё ${omittedRecommendations} остаются в сохранённых технических findings.`]:[]),
    "Рекомендации основаны на сохранённом снимке, не на повторном HTTP-запросе при открытии отчёта. Доступ реальных ботов, причинный эффект, соответствие schema фактам и смысловая поддержка цитат отдельно не подтверждены."]
  return {version:VERSION,state:"observed",checkedAt:raw.checkedAt,scope,recommendations:selected,omittedRecommendations,unknownFindings,notes}
}
