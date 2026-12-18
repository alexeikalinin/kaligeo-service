#!/usr/bin/env node
// Offline privacy-review intake only. This never creates independent semantic labels.
import {createHash} from 'node:crypto'
import {readFileSync,statSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'

const digest=value=>createHash('sha256').update(value).digest('hex')
const sha=z.string().regex(/^[a-f0-9]{64}$/)
const caseId=z.string().regex(/^[a-z0-9-]+-q[1-9][0-9]*$/)
const shortText=z.string().trim().min(1).max(2000)
const draftCase=z.object({caseId,sourceFile:z.string().regex(/^[a-z0-9-]+-q[1-9][0-9]*-measured\.json$/),sourceFileHash:sha,responseHash:sha,domain:z.string().max(2000),question:z.string().trim().min(1).max(2000),names:z.array(z.string().trim().min(1).max(300)).min(1).max(30),text:z.string().min(1).max(100000),privacyReviewed:z.literal(false),humanAttestation:z.literal(false),review:z.object({reviewerId:z.literal(''),notes:z.literal(''),decision:z.literal('pending')}).strict()}).strict()
const draftSchema=z.object({version:z.literal('semantic-human-review-draft-v1'),status:z.literal('private-draft-not-human-reviewed'),shareAllowed:z.literal(false),gatePassed:z.literal(false),limitations:z.array(z.string()).max(20),cases:z.array(draftCase).min(1).max(100)}).strict()
const decisionsSchema=z.object({version:z.literal('semantic-privacy-decisions-v1'),packetHash:sha,reviewerId:z.string().regex(/^[A-Za-z0-9_-]{2,80}$/),reviewedAt:z.string().datetime({offset:true}),humanAttestation:z.literal(true),decisions:z.array(z.object({caseId,responseHash:sha,sourceFileHash:sha,decision:z.enum(['approve','exclude']),rationale:shortText}).strict()).min(1).max(100)}).strict()

/** Hash the complete parsed draft in its saved JSON property order, not file whitespace. */
export function reviewPacketHash(packet){return digest(JSON.stringify(packet))}
export function privacyDecisionTemplate(rawPacket){
 const packet=draftSchema.parse(rawPacket)
 return {version:'semantic-privacy-decisions-v1',packetHash:reviewPacketHash(rawPacket),reviewerId:'',reviewedAt:'',humanAttestation:false,decisions:packet.cases.map(item=>({caseId:item.caseId,responseHash:item.responseHash,sourceFileHash:item.sourceFileHash,decision:'pending',rationale:''}))}
}
export function importReviewDecisions(rawPacket,rawDecisions,now=new Date()){
 const packet=draftSchema.parse(rawPacket),decisions=decisionsSchema.parse(rawDecisions)
 if(!Number.isFinite(now.getTime())||new Date(decisions.reviewedAt).getTime()>now.getTime())throw Error('Future or invalid review time')
 if(decisions.packetHash!==reviewPacketHash(rawPacket))throw Error('Stale privacy review packet')
 if(new Set(packet.cases.map(item=>item.caseId)).size!==packet.cases.length||new Set(decisions.decisions.map(item=>item.caseId)).size!==decisions.decisions.length)throw Error('Duplicate case or decision')
 if(decisions.decisions.length!==packet.cases.length)throw Error('Every case needs an explicit privacy decision')
 const lookup=new Map(decisions.decisions.map(item=>[item.caseId,item]))
 const accepted=[],excluded=[]
 for(const item of packet.cases){
  const url=new URL(item.domain)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash||url.search)throw Error('Unsafe source URL')
  if(item.sourceFile!==`${item.caseId}-measured.json`||item.responseHash!==digest(item.text))throw Error('Draft identity or text changed')
  const decision=lookup.get(item.caseId)
  if(!decision||decision.responseHash!==item.responseHash||decision.sourceFileHash!==item.sourceFileHash)throw Error('Foreign or stale case decision')
  if(decision.decision==='exclude'){excluded.push(item.caseId);continue}
  // These probes do not have AuditJob IDs. Group all questions from one business
  // as a single local collection unit; never invent independent jobs per answer.
  accepted.push({jobId:`local-live-probe:${item.caseId.replace(/-q[1-9][0-9]*$/,'')}`,domain:item.domain,question:item.question,response:item.text,names:item.names,privacyReviewed:true})
 }
 if(!accepted.length)throw Error('No approved cases; no export input can be created')
 return {input:accepted,audit:{version:'semantic-privacy-intake-v1',packetHash:decisions.packetHash,decisionsHash:digest(JSON.stringify(rawDecisions)),reviewerId:decisions.reviewerId,reviewedAt:decisions.reviewedAt,accepted:accepted.length,excluded,independentLabelsCreated:false,gatePassed:false,limitations:['Explicit human privacy attestation is recorded, not independently authenticated','Reviewed input remains private; use the existing redacting corpus exporter before sharing','Privacy review does not admit metrics or establish an independent heldout']}}
}
function readBounded(path){if(statSync(path).size>16000000)throw Error('Review file exceeds limit');return JSON.parse(readFileSync(path,'utf8'))}
export function runReviewDecisions(packetPath,decisionsPath,outputDirectory){
 const result=importReviewDecisions(readBounded(packetPath),readBounded(decisionsPath))
 mkdirSync(outputDirectory,{mode:0o700})
 for(const [name,value] of [['reviewed-input.json',result.input],['privacy-intake.json',result.audit]])writeFileSync(join(outputDirectory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
 return {saved:true,accepted:result.audit.accepted,excluded:result.audit.excluded.length,independentLabelsCreated:false,gatePassed:false}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const args=process.argv.slice(2);if(args[0]==='template'&&args.length===3){const template=privacyDecisionTemplate(readBounded(args[1]));writeFileSync(args[2],JSON.stringify(template,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({saved:true,cases:template.decisions.length,humanAttestation:false,gatePassed:false}))}else{const [packet,decisions,output,...extra]=args;if(!packet||!decisions||!output||extra.length)throw Error('Usage: review-decisions.mjs draft.json human-decisions.json NEW-private-directory | template draft.json NEW-decisions.json');console.log(JSON.stringify(runReviewDecisions(packet,decisions,output)))}}catch{console.error('Privacy decision intake rejected. No implicit approval, labels or source fallback.');process.exitCode=1}
}
