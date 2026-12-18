import { afterEach,expect,it,vi } from "vitest"
import { gapEditorRequest,gapOperationFromForm } from "@/components/admin/CompetitiveGapPanel"
import { competitiveGapFixture } from "@/tests/fixtures/competitive-gaps"
import { readCompetitiveGapOperator,gapOperationSchema } from "@/lib/competitive-gaps/service"
import { createCompetitiveGapScope,evaluateCompetitiveGap } from "@/lib/analysis/competitive-gap-evidence"

afterEach(()=>vi.unstubAllGlobals())
function fixture(){
 const {job}=competitiveGapFixture(),view=readCompetitiveGapOperator(job),form=new FormData()
 const values={target:view.targets[0].id,competitor:view.competitors[0].id,own:view.captures[0].id,rival:view.captures[1].id,topic:"ERP",quote:view.captures[1].text,occurrence:"1",rationale:"Лично проверена смысловая поддержка темы ERP.",coverageRationale:"Лично прочитан весь выбранный снимок клиента.",result:"not-observed-in-selected-captures",humanAttestation:"on",participantAttestation:"on"}
 for(const [key,value] of Object.entries(values))form.set(key,value)
 return{view,form}
}
it("constructs exact saved-source evidence accepted by the server contract without client identity/time",()=>{
 const {view,form}=fixture(),operation=gapOperationSchema.parse(gapOperationFromForm(form,view)),scope=createCompetitiveGapScope(operation.scope)
 const result=evaluateCompetitiveGap(scope,view.captures,{...operation.review,scopeHash:scope.hash,reviewedAt:"2026-11-27T12:00:00.000Z",reviewerId:"operator"})
 expect(result.state).toBe("human-reviewed-limited-gap")
 expect(result.action?.effect).toBe("hypothesis")
 expect(operation.review).not.toHaveProperty("reviewerId")
 expect(operation.review).not.toHaveProperty("reviewedAt")
})
it("requires explicit attestations and rejects invented quotes or selected source IDs",()=>{
 const {view,form}=fixture()
 form.delete("humanAttestation");expect(()=>gapOperationFromForm(form,view)).toThrow("подтверждения")
 form.set("humanAttestation","on");form.set("quote","invented quote");expect(()=>gapOperationFromForm(form,view)).toThrow("Цитата")
 form.set("rival","not-saved");expect(()=>gapOperationFromForm(form,view)).toThrow("источники")
})
it("preserves exact occurrence offsets for repeated Unicode quotes",()=>{
 const {view,form}=fixture();view.captures[1].text="🙂 ERP и ERP";form.set("quote","ERP");form.set("occurrence","2")
 expect(gapOperationFromForm(form,view).review.competitorSupport[0]).toMatchObject({start:9,end:12})
})
it("does not retry a conflicted mutation and uses private uncached operator requests",async()=>{
 const fetch=vi.fn().mockResolvedValue(new Response(JSON.stringify({error:"changed"}),{status:409}));vi.stubGlobal("fetch",fetch)
 const {view,form}=fixture()
 await expect(gapEditorRequest("job/id",gapOperationFromForm(form,view))).rejects.toThrow("Конфликт")
 expect(fetch).toHaveBeenCalledTimes(1)
 expect(fetch.mock.calls[0][0]).toContain("job%2Fid")
 expect(fetch.mock.calls[0][1]).toMatchObject({method:"POST",credentials:"same-origin",cache:"no-store"})
})
it("rejects a malformed successful response before enabling editing",async()=>{
 vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({audit:{revision:0}}))))
 await expect(gapEditorRequest("job")).rejects.toThrow("контракт")
})
