import { expect, it } from "vitest"
import { buildSourceEvidence } from "@/lib/analysis/source-evidence"
import { extractMentions } from "@/lib/analysis/extract-mentions"
it("does not promote a text URL when the provider returns zero citations",()=>{
  const text="Brand https://brand.example/page"
  const evidence=buildSourceEvidence(text,[])
  expect(evidence.nativeSupported).toBe(true)
  expect(evidence.links).toEqual([{url:"https://brand.example/page",origin:"text_url",claimVerified:false}])
  expect(extractMentions(text,"Brand","https://brand.example",[],[]).sources).toEqual([])
})
it("distinguishes unsupported citations from a supported empty list",()=>{
  expect(buildSourceEvidence("none").nativeSupported).toBe(false)
  expect(buildSourceEvidence("none",[]).nativeSupported).toBe(true)
})
it("preserves both origins without validating a claim, and excludes invalid native URLs",()=>{
  const e=buildSourceEvidence("https://brand.example/page",["https://brand.example/page","javascript:bad","bad"])
  expect(e.links.map(l=>l.origin)).toEqual(["provider_citation","text_url"])
  expect(e.links.every(l=>!l.claimVerified)).toBe(true)
})

it("marks a missing provider citation payload as unknown rather than an empty list",()=>{
 expect(buildSourceEvidence("text",undefined,true)).toMatchObject({nativeSupported:true,nativeStatus:"missing"})
})
