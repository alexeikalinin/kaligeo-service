import type { CitationObservation } from "./citation-metrics"
import { currentAnswerProvenance, type CurrentAnswerRow } from "./current-answer-evidence"

/** Current audit observations from bound saved answers, independent of journal flags.
 * Quality remains in sourceEvidence for downstream citation/model policies; an
 * ineligible response is retained, while ambiguous or stale bindings are absent.
 */
export function currentAnswerObservations(jobId:string,rows:CurrentAnswerRow[],platforms:string[],queries:string[],snapshot:unknown):CitationObservation[]{
 if(!jobId.trim()||rows.length>4000||platforms.length<1||platforms.length>20||queries.length<1||queries.length>200)return []
 if(platforms.some(p=>!p.trim())||queries.some(q=>!q.trim()||q.length>1000)||new Set(platforms).size!==platforms.length||new Set(queries).size!==queries.length)return []
 if(rows.some(row=>!row.id.trim())||new Set(rows.map(row=>row.id)).size!==rows.length)return []
 const allowedPlatforms=new Set(platforms),allowedQueries=new Set(queries)
 const pairs=new Map<string,CurrentAnswerRow|null>()
 for(const row of rows){
  if(!allowedPlatforms.has(row.platform)||!allowedQueries.has(row.query))continue
  const key=JSON.stringify([row.platform,row.query])
  pairs.set(key,pairs.has(key)?null:row)
 }
 const observations:CitationObservation[]=[]
 for(const platform of platforms)for(const query of queries){
  const row=pairs.get(JSON.stringify([platform,query]))
  if(!row)continue
  const provenance=currentAnswerProvenance(jobId,row,snapshot)
  if(!provenance)continue
  observations.push({platform,query,runKey:"audit",trial:0,status:"COMPLETED",sourceEvidence:provenance.sourceEvidence??null})
 }
 return observations
}
