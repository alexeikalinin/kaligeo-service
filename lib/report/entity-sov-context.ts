import {createHash} from "node:crypto"
import {z} from "zod"
import {createEntityComparisonPanel,calculateEntitySoV} from "../analysis/entity-share-of-voice"
import {readMeasurementPassport} from "../analysis/measurement-passport"
import type {GeoReportInput} from "./geo-payload"
import {recommendationReadContext} from "./recommendation-context"

export const CURRENT_ENTITY_SOV_POLICY="current-fixed-entity-sov-v1" as const
const text=z.string().min(1).max(1000),identity=z.string().min(1).max(150),name=z.string().min(1).max(300),digest=z.string().regex(/^[a-f0-9]{64}$/)
const panelSchema=z.object({version:z.literal("entity-comparison-panel-v1"),hash:digest,passportHash:digest,platforms:z.array(identity).min(1).max(20),groups:z.array(z.object({entityId:identity,audienceId:identity,queries:z.array(text).min(1).max(200),excludedQueries:z.array(text).max(200),members:z.array(z.object({id:identity,name,names:z.array(name).min(1).max(100),target:z.boolean()}).strict()).min(2).max(11)}).strict()).min(1).max(30)}).strict()
const canonical=(value:unknown):string=>value===null||typeof value!=="object"?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(",")}]`:`{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>`${JSON.stringify(key)}:${canonical(v)}`).join(",")}}`

/** Saved counts never authorize publication. Rebuild the frozen named set, then
 * count only current unambiguous eligible answers; legacy/missing quality is N/A.
 * The caller separately retains prospective/retrospective selection disclosure.
 */
export function currentEntitySoV(job:GeoReportInput):ReturnType<typeof calculateEntitySoV>|null{
 try{
  const context=recommendationReadContext(job),passport=readMeasurementPassport(job.analysisSnapshot)
  if(!context||!passport||!digest.safeParse(passport.hash).success||!Array.isArray(job.generatedQueries))return null
  if(passport.panelHash!==createHash("sha256").update(JSON.stringify(job.generatedQueries)).digest("hex"))return null
  const surfaces=z.array(z.object({platform:identity}).passthrough()).min(1).max(20).parse(passport.surfaces)
  const platformNames=surfaces.map(surface=>surface.platform)
  if(new Set(platformNames).size!==platformNames.length||canonical([...platformNames].sort())!==canonical([...context.platforms].sort()))return null
  const raw=(job.analysisSnapshot as {entityComparisonPanel?:unknown}|null)?.entityComparisonPanel
  const saved=panelSchema.parse(raw)
  const reconstructed=createEntityComparisonPanel(context.cards,context.platforms,passport.hash,saved.groups.map(group=>({entityId:group.entityId,audienceId:group.audienceId,competitors:group.members.filter(member=>!member.target).map(member=>({id:member.id,name:member.name,aliases:member.names.filter(alias=>alias!==member.name)}))})))
  // Match every saved field, not just its hash. JSONB object-key order is irrelevant;
  // ordered participant names/questions retain the exact creator-defined contract.
  if(saved.hash!==reconstructed.hash||canonical(saved)!==canonical(reconstructed))return null
  const quality=new Set(context.quality.filter(item=>item.usable).map(item=>JSON.stringify([item.platform,item.query])))
  const rows=context.rows.filter(row=>quality.has(JSON.stringify([row.platform,row.query])))
  return calculateEntitySoV(reconstructed,rows)
 }catch{return null}
}
