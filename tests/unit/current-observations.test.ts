import { createHash } from "node:crypto"
import { expect, it } from "vitest"
import { currentAnswerObservations } from "@/lib/analysis/current-observations"
import { responseMetadata } from "@/lib/ai-clients/response-metadata"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
const hash=(text:string)=>createHash("sha256").update(text).digest("hex")
function fixture(){
 const createdAt=new Date("2026-12-01T00:00:00Z"),platforms=["PERPLEXITY"],queries=["Где заказать услугу?","Что известно о Brand?"]
 const rows=queries.map((query,index)=>({id:`answer-${index}`,platform:platforms[0],query,response:"Brand",createdAt:createdAt as Date|undefined}))
 const records=rows.map(row=>({version:"answer-measurement-v1",answerId:row.id,jobId:"job",platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:createdAt.toISOString(),runKey:"audit",trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{...buildSourceEvidence(row.response,["https://brand.test"]),responseMetadata:responseMetadata({finishReason:"stop",model:"reported-model"})},journalPersisted:false}))
 return {rows,platforms,queries,records,snapshot:{answerProvenance:Object.fromEntries(records.map(record=>[record.answerId,record]))}}
}
const read=(f:ReturnType<typeof fixture>)=>currentAnswerObservations("job",f.rows,f.platforms,f.queries,f.snapshot)
it("produces bound discovery and recognition observations from journal-off answer provenance",()=>{
 const f=fixture(),observations=read(f)
 expect(observations).toHaveLength(2)
 expect(observations.map(o=>o.query)).toEqual(f.queries)
 expect(observations[0]).toMatchObject({platform:"PERPLEXITY",runKey:"audit",trial:0,status:"COMPLETED",sourceEvidence:{nativeSupported:true,responseMetadata:{resolvedModel:"reported-model"}}})
 expect(observations[0].sourceEvidence).toBe(f.records[0].sourceEvidence)
 expect(currentAnswerObservations("job",f.rows,f.platforms,f.queries,{})).toEqual([])
})
it("omits all stale identity, response, date, run, trial and request-contract bindings",()=>{
 const changes=[
  (f:ReturnType<typeof fixture>)=>{f.records[0].jobId="other"},
  (f:ReturnType<typeof fixture>)=>{f.records[0].answerId="other"},
  (f:ReturnType<typeof fixture>)=>{f.records[0].platform="CHATGPT"},
  (f:ReturnType<typeof fixture>)=>{f.records[0].query="other"},
  (f:ReturnType<typeof fixture>)=>{f.rows[0].response="edited"},
  (f:ReturnType<typeof fixture>)=>{f.rows[0].createdAt=undefined},
  (f:ReturnType<typeof fixture>)=>{f.records[0].observedAt="2026-12-02T00:00:00Z"},
  (f:ReturnType<typeof fixture>)=>{f.records[0].runKey="monitor:cycle"},
  (f:ReturnType<typeof fixture>)=>{f.records[0].trial=1},
  (f:ReturnType<typeof fixture>)=>{f.records[0].requestContract.panelHash=hash("other")},
  (f:ReturnType<typeof fixture>)=>{f.records[0].requestContract.surfaces=[{platform:"CHATGPT"}]},
 ]
 for(const change of changes){const f=fixture();change(f);expect(read(f).map(o=>o.query)).toEqual([f.queries[1]])}
})
it("keeps rejected source evidence for downstream quality classification",()=>{
 const f=fixture()
 f.records[0].sourceEvidence.responseMetadata.refusal=true
 expect(read(f)).toHaveLength(2)
 expect(read(f)[0].sourceEvidence).toMatchObject({responseMetadata:{refusal:true}})
})
it("does not collapse ambiguous pairs, duplicate IDs, duplicate panels or out-of-panel answers",()=>{
 const duplicateId=fixture();duplicateId.rows[1].id=duplicateId.rows[0].id
 expect(read(duplicateId)).toEqual([])
 const pair=fixture(),copy={...pair.rows[0],id:"duplicate-pair"}
 pair.rows.push(copy);pair.snapshot.answerProvenance[copy.id]={...pair.records[0],answerId:copy.id}
 expect(read(pair).map(o=>o.query)).toEqual([pair.queries[1]])
 const panel=fixture();panel.queries.push(panel.queries[0]);expect(read(panel)).toEqual([])
 const out=fixture();expect(currentAnswerObservations("job",out.rows,out.platforms,[out.queries[0]],out.snapshot)).toHaveLength(1)
})
it("enforces bounded panels and answers without reading runtime flags",()=>{
 const f=fixture()
 expect(currentAnswerObservations("job",Array.from({length:4001},()=>f.rows[0]),f.platforms,f.queries,f.snapshot)).toEqual([])
 expect(currentAnswerObservations("job",f.rows,Array.from({length:21},(_,i)=>`platform-${i}`),f.queries,f.snapshot)).toEqual([])
 expect(currentAnswerObservations("job",f.rows,f.platforms,Array.from({length:201},(_,i)=>`query-${i}`),f.snapshot)).toEqual([])
 expect(currentAnswerObservations("job",f.rows,[],f.queries,f.snapshot)).toEqual([])
 expect(currentAnswerObservations("job",f.rows,f.platforms,[],f.snapshot)).toEqual([])
})
