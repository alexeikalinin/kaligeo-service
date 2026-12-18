import {expect,it} from "vitest"
import {prepareHumanReview,reviewDraftHtml} from "@/scripts/quality/prepare-human-review.mjs"
import {exportSemanticCorpus} from "@/lib/quality/semantic-evaluation"
const manifest={version:"geo-live-pilot-manifest-v1",cases:[{id:"business",questions:["Question"],platform:"SEARCH",names:["Target"],websiteUrl:"https://example.test"}]}
const record=()=>({filename:"business-q1-measured.json",bytes:JSON.stringify({caseId:"business",question:"Question",platform:"SEARCH",trial:0,measured:{response:"<script>alert(1)</script> Target"},secret:"NEVER_COPY_SECRET",eligible:true})})
it("creates a private unattested draft from measured answers without copying model predictions or unrelated metadata",()=>{
 const draft=prepareHumanReview(manifest,[record()])
 expect(draft).toMatchObject({shareAllowed:false,gatePassed:false,status:"private-draft-not-human-reviewed"})
 expect(draft.cases[0]).toMatchObject({privacyReviewed:false,humanAttestation:false,review:{decision:"pending"}})
 expect(draft.cases[0].responseHash).toMatch(/^[a-f0-9]{64}$/)
 expect(JSON.stringify(draft)).not.toContain("NEVER_COPY_SECRET")
 expect(JSON.stringify(draft)).not.toContain('"eligible"')
 expect(()=>exportSemanticCorpus(draft,"private-test-salt-32-characters-minimum")).toThrow()
 expect(()=>exportSemanticCorpus(draft.cases,"private-test-salt-32-characters-minimum")).toThrow()
 const html=reviewDraftHtml(draft)
 expect(html).toContain("&lt;script&gt;");expect(html).not.toContain("<script>")
})
it("rejects foreign/mismatched responses and duplicate inputs without inventing trusted provenance",()=>{
 expect(()=>prepareHumanReview(manifest,[record(),record()])).toThrow("Duplicate")
 for(const field of ["question","platform","trial","caseId"]){const row=record(),data=JSON.parse(row.bytes);data[field]="different";row.bytes=JSON.stringify(data);expect(()=>prepareHumanReview(manifest,[row])).toThrow("manifest")}
 const row=record();row.filename="../../raw.json";expect(()=>prepareHumanReview(manifest,[row])).toThrow("measured")
})
