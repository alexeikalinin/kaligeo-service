import { beforeEach, expect, it, vi } from "vitest"
import { createHash } from "node:crypto"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import type { AnswerMeasurementRecord } from "@/lib/analysis/measure-response"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
const m=vi.hoisted(()=>({upsert:vi.fn(),sql:vi.fn(),transaction:vi.fn()}))
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:m.transaction}}))
import { persistMeasuredAnswer } from "@/lib/analysis/answer-provenance"
const createdAt=new Date("2026-11-26T00:00:00Z")
const row={id:"answer",jobId:"job",platform:"CHATGPT" as const,query:"q",response:"Brand",createdAt,brandMentioned:true,positionScore:1,sentiment:"neutral",competitors:[],sources:[]}
const record=():AnswerMeasurementRecord=>({version:"answer-measurement-v1",requestContract:createMeasurementPassport([row.platform],[row.query]),runKey:"audit",trial:0,journalPersisted:false,observationId:null,observedAt:createdAt.toISOString(),responseHash:createHash("sha256").update(row.response).digest("hex"),sourceEvidence:buildSourceEvidence(row.response)})
beforeEach(()=>{vi.clearAllMocks();m.upsert.mockResolvedValue(row);m.sql.mockResolvedValue(1);m.transaction.mockImplementation((work: (tx:unknown)=>unknown)=>work({queryResult:{upsert:m.upsert},$executeRaw:m.sql}))})
it("persists full provenance in the same transaction as the answer, without copying raw text into snapshot",async()=>{
 await persistMeasuredAnswer(row,record())
 expect(m.transaction).toHaveBeenCalledTimes(1)
 expect(m.upsert.mock.calls[0][0].update).toEqual({})
 const serialized=m.sql.mock.calls[0].find((item:unknown)=>typeof item==="string"&&item.includes('"answerId"'))
 expect(JSON.parse(serialized)).toMatchObject({answerId:"answer",jobId:"job",responseHash:record().responseHash,requestContract:{hash:record().requestContract.hash},journalPersisted:false})
 expect(JSON.parse(serialized)).not.toHaveProperty("response")
})
it("rejects wrong hashes, times, scopes and trials before writes",async()=>{
 for(const mutation of [{responseHash:"wrong"},{observedAt:null},{trial:1},{runKey:"monitor:x"},{requestContract:createMeasurementPassport(["GEMINI"],["q"])}])await expect(persistMeasuredAnswer(row,{...record(),...mutation} as AnswerMeasurementRecord)).rejects.toThrow()
 expect(m.transaction).not.toHaveBeenCalled()
})
it("does not attach fresh metadata to a different existing saved response",async()=>{
 m.upsert.mockResolvedValue({...row,response:"Old"})
 await expect(persistMeasuredAnswer(row,record())).rejects.toThrow("Existing answer differs")
 expect(m.sql).not.toHaveBeenCalled()
})
it("aborts transaction on existing provenance conflict",async()=>{
 m.sql.mockResolvedValue(0)
 await expect(persistMeasuredAnswer(row,record())).rejects.toThrow("provenance conflict")
})
