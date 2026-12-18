import type { SourceEvidence } from "./source-evidence"
export interface CitationObservation { runKey?:string; platform: string; query: string; trial: number; status: string; sourceEvidence: unknown }
export interface CitationMetrics {
  version: "citation-metrics-v1"
  platforms: {platform:string;resolvedModels:string[];planned:number;eligible:number;unsupported:number;unknown:number;excluded:number;ownedAnswers:number;ownedCitationRate:number|null;ownedDomainPairs:number;allDomainPairs:number;citationShare:number|null;coverage:number|null}[]
}
function host(url: string): string | null {
  try { const u=new URL(url);return ["http:","https:"].includes(u.protocol)?u.hostname.toLowerCase().replace(/^www\./,""):null } catch { return null }
}
export function calculateCitationMetrics(panel: {platform:string;query:string}[], observations: CitationObservation[], websiteUrl: string, scope: {runKey?:string;trial?:number} = {}): CitationMetrics {
  const own=host(websiteUrl)
  const unique=[...new Map(panel.map(p=>[JSON.stringify([p.platform,p.query]),p])).values()]
  return {version:"citation-metrics-v1",platforms:[...new Set(unique.map(p=>p.platform))].sort().map(platform=>{
    const rows=unique.filter(p=>p.platform===platform)
    const resolvedModels=new Set<string>()
    let eligible=0,unsupported=0,unknown=0,excluded=0,ownedAnswers=0,ownedDomainPairs=0,allDomainPairs=0
    for(const p of rows){
      const matching=observations.filter(o=>o.platform===platform&&o.query===p.query&&o.trial===(scope.trial??0)&&(o.runKey??"audit")===(scope.runKey??"audit")&&o.status==="COMPLETED")
      if(matching.length!==1){unknown++;continue}
      const e=matching[0].sourceEvidence as SourceEvidence|null
      if(e?.version!=="source-evidence-v1"||!Array.isArray(e.links)||typeof e.nativeSupported!=="boolean"){unknown++;continue}
      if(e.links.some(link=>!link||typeof link.url!=="string"||!["provider_citation","text_url"].includes(link.origin)||!host(link.url))){unknown++;continue}
      if(typeof e.responseMetadata?.resolvedModel==="string"&&e.responseMetadata.resolvedModel.trim())resolvedModels.add(e.responseMetadata.resolvedModel.trim())
      if(e.nativeStatus==="missing"){unknown++;continue}
      if(!e.nativeSupported){unsupported++;continue}
      const metadata=e.responseMetadata
      if(metadata?.truncated===true||metadata?.refusal===true||metadata?.filterReason||["truncated","refusal","filtered","tool_call"].includes(metadata?.completionStatus??"")){excluded++;continue}
      // v1 journals without finish metadata cannot establish a complete response.
      if(metadata?.completionStatus!=="normal"||metadata.truncated!==false||!own){unknown++;continue}
      eligible++
      const domains=new Set(e.links.filter(l=>l.origin==="provider_citation").map(l=>host(l.url)).filter((h):h is string=>h!==null))
      const owned=[...domains].filter(h=>h===own||h.endsWith(`.${own}`)).length
      allDomainPairs+=domains.size;ownedDomainPairs+=owned;if(owned)ownedAnswers++
    }
    // Publish rates only on fully observed source-capable panels. Missing answers
    // must not silently improve a conditional rate by disappearing from its denominator.
    const complete=unknown===0&&excluded===0&&unsupported===0&&eligible===rows.length
    return {platform,resolvedModels:[...resolvedModels].sort(),planned:rows.length,eligible,unsupported,unknown,excluded,ownedAnswers,ownedDomainPairs,allDomainPairs,
      ownedCitationRate:complete?Math.round(100*ownedAnswers/eligible):null,
      citationShare:complete&&allDomainPairs?Math.round(100*ownedDomainPairs/allDomainPairs):null,
      coverage:rows.length?eligible/rows.length:null}
  })}
}
export function citationMetricNotes(snapshot: unknown): string[] {
  const metric=(snapshot as {citationMetrics?:CitationMetrics}|null)?.citationMetrics
  if(metric?.version!=="citation-metrics-v1"||!Array.isArray(metric.platforms)) return ["Цитирование собственного сайта: N/A — нет полного набора наблюдений с подтверждённым происхождением citations."]
  return metric.platforms.map(p=>`${p.platform} (модель из ответа: ${p.resolvedModels?.join(", ")||"не подтверждена"}): цитирование собственного сайта ${p.ownedCitationRate===null?"N/A":`${p.ownedCitationRate}% (${p.ownedAnswers}/${p.eligible} ответов)`}; доля цитирований ${p.citationShare===null?"N/A":`${p.citationShare}% (${p.ownedDomainPairs}/${p.allDomainPairs} пар ответ–домен)`}. Пригодно ${p.eligible}/${p.planned}; неподдерживаемые ${p.unsupported}, неизвестные ${p.unknown}, обрезанные ${p.excluded}.`)
}
