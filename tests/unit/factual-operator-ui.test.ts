import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import { exactClaimSpan, factualOperationFromForm, factualEditorRequest, FactualAuditPanel } from "@/components/admin/FactualAuditPanel"
const answers=[{id:"answer",platform:"CHATGPT",query:"q",response:"😀 Fact. Fact."}]
const form=(data:Record<string,string>)=>{const f=new FormData();for(const [key,value] of Object.entries(data))f.set(key,value);return f}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
it("registers an exact selected occurrence with UTF-16 offsets and rejects invented quotes",()=>{
 const f=form({operation:"register-claim",answer:JSON.stringify(["query-result","answer"]),fact:JSON.stringify(["f",1]),quote:"Fact.",occurrence:"2"})
 const operation=factualOperationFromForm(f,3,answers)
 expect(operation).toMatchObject({revision:3,answerId:"answer",answerKind:"query-result",start:9,end:14})
 expect(exactClaimSpan(answers[0].response,"Fact.",2)).toEqual({start:9,end:14})
 f.set("quote","invented")
 expect(()=>factualOperationFromForm(f,3,answers)).toThrow("не найдено")
})
it("requires manual approval and explicit attestation rather than implicitly approving a saved draft",()=>{
 const f=form({operation:"approve-fact",fact:JSON.stringify(["f",1]),reviewerName:"Reviewer",rationale:"A checked source confirms this"})
 expect(()=>factualOperationFromForm(f,5,answers)).toThrow("ручное подтверждение")
 f.set("humanAttestation","on")
 expect(factualOperationFromForm(f,5,answers)).toMatchObject({operation:"approve-fact",revision:5,humanAttestation:true,factVersion:1})
 const draft=form({operation:"draft-fact",factId:"f",entityId:"company",predicate:"founded",value:"2020",sourceId:"s",sourceQuote:"Founded 2020",validFrom:"2026-11-26T00:00:00"})
 expect(()=>factualOperationFromForm(draft,0,answers)).toThrow("часовым поясом")
 draft.set("validFrom","2026-11-26T00:00:00+03:00")
 expect(factualOperationFromForm(draft,0,answers)).toMatchObject({operation:"draft-fact",validFrom:"2026-11-25T21:00:00.000Z"})
})
it("uses same-origin no-store requests and exposes conflicts without automatic replay",async()=>{
 const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({error:"Revision changed"}),{status:409,headers:{"Content-Type":"application/json"}}))
 vi.stubGlobal("fetch",fetch)
 await expect(factualEditorRequest("job/one",{operation:"capture-source",revision:4,url:"https://example.test"})).rejects.toThrow("Конфликт версии")
 expect(fetch).toHaveBeenCalledTimes(1)
 expect(fetch.mock.calls[0][0]).toBe("/api/report/job%2Fone/facts")
 expect(fetch.mock.calls[0][1]).toMatchObject({credentials:"same-origin",cache:"no-store",method:"POST"})
})
it("renders an initially blocked editor, and rejects malformed/disabled read responses",async()=>{
 vi.stubGlobal("React",React)
 const html=renderToStaticMarkup(React.createElement(FactualAuditPanel,{jobId:"j",entities:[{id:"company",name:"Brand"}],answers}))
 expect(html).toContain("Ручная проверка фактов")
 expect(html).toContain("fieldset disabled")
 const fetch=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({error:"disabled"}),{status:503})).mockResolvedValueOnce(new Response(JSON.stringify({audit:{revision:-1},readStatus:"verified",notes:[]})))
 vi.stubGlobal("fetch",fetch)
 await expect(factualEditorRequest("j")).rejects.toThrow("функция выключена")
 await expect(factualEditorRequest("j")).rejects.toThrow("контракт")
})
