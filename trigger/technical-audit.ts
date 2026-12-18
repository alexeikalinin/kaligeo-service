import { auditRenderedContent, auditRenderedSelection, type RenderedSelectionEntry, type RenderedSelectionPlan } from "../lib/analysis/rendered-content-audit"
import { task } from "@trigger.dev/sdk/v3"
import { prisma } from "../lib/prisma"
import { auditTechnicalSite } from "../lib/analysis/technical-site-audit"
/** Read-only site requests; no AI calls, publishing or customer notifications. */
export const technicalAuditTask=task({
 id:"technical-site-audit",
 maxDuration:600,
 run:async(payload:{jobId:string;maxPages?:number})=>{
  const job=await prisma.auditJob.findUniqueOrThrow({where:{id:payload.jobId},select:{websiteUrl:true}})
  const audit=await auditTechnicalSite(job.websiteUrl,payload.maxPages)
  await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=COALESCE("analysisSnapshot",'{}'::jsonb)||${JSON.stringify({technicalAudit:audit})}::jsonb WHERE id=${payload.jobId}`
  return audit
 },
})


/** Separate operator opt-in; paths/runtime are deployment environment only. */
export const renderedContentAuditTask=task({
 id:"rendered-content-audit",
 maxDuration:600,
 retry:{maxAttempts:1},
 run:async(payload:{jobId:string;urls:string[];selection?:{profile:RenderedSelectionPlan["profile"];entries:RenderedSelectionEntry[]}})=>{
  if(process.env.RENDERED_CONTENT_AUDIT_ENABLED!=="true")throw new Error("Rendered audit requires explicit operator flag")
  const job=await prisma.auditJob.findUniqueOrThrow({where:{id:payload.jobId},select:{websiteUrl:true}})
  if(payload.selection&&JSON.stringify(payload.urls)!==JSON.stringify(payload.selection.entries.map(entry=>entry.url)))throw Error("Selection URLs differ from requested URLs")
  const audit=payload.selection?await auditRenderedSelection(job.websiteUrl,payload.selection.profile,payload.selection.entries):await auditRenderedContent(job.websiteUrl,payload.urls)
  const saved=await prisma.$executeRaw`UPDATE "AuditJob" SET "analysisSnapshot"=COALESCE("analysisSnapshot",'{}'::jsonb)||${JSON.stringify({renderedContentAudit:audit})}::jsonb WHERE id=${payload.jobId} AND "websiteUrl"=${job.websiteUrl}`
  if(saved!==1)throw new Error("Audited website changed while rendering")
  return audit
 },
})
