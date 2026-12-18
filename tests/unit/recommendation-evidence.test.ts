import { expect, it } from "vitest"
import seed from "../fixtures/quality/recommendation-seed.json"
import { classifyRecommendation, type RecommendationLabel } from "@/lib/analysis/recommendation-evidence"
import { evaluateRecommendations } from "@/lib/analysis/recommendation-evaluation"
import { calculateRecommendationMetrics,recommendationNotes } from "@/lib/analysis/recommendation-metrics"
import { extractMentions } from "@/lib/analysis/extract-mentions"
import type { QuestionCard } from "@/lib/questions/question-cards"
for(const row of seed.cases)it(row.id+": "+row.text,()=>{
 expect(classifyRecommendation(row.text,row.names)).toMatchObject({label:row.label,rank:row.rank})
})
it("does not certify an agent-authored seed as independent quality validation",()=>{
 const result=evaluateRecommendations(seed.cases as {id:string;text:string;names:string[];label:RecommendationLabel;rank:number|null}[],"synthetic_seed")
 expect(result.gatePassed).toBe(false)
 expect(result.errors).toEqual([])
})
it("requires an explicit recommendation intent and retains unknowns in the denominator",()=>{
 const card={query:"q",decision:"accept",mentionRule:{metric:"company",names:["Brand"]}} as QuestionCard
 const rows=[{id:"r",query:"q",platform:"CHATGPT",response:"Если подходит, рекомендуем Brand."}]
 expect(calculateRecommendationMetrics(rows,[card],["CHATGPT"]).panelQuestions).toBe(0)
 const result=calculateRecommendationMetrics(rows,[{...card,measurementIntent:"recommendation"}],["CHATGPT"])
 expect(result.platforms[0].unknown).toBe(1)
 expect(result.platforms[0].recommendationRate).toBeNull()
 expect(result.validation).toBe("experimental")
})
it("does not call a negated recommendation positive in legacy extraction",()=>{
 expect(extractMentions("Не рекомендуем Brand","Brand","https://brand.test",[]).sentiment).toBe("negative")
})
it("does not infer recommendation eligibility from text when the provider refused",()=>{
 const card={query:"q",decision:"accept",measurementIntent:"recommendation",mentionRule:{metric:"company",names:["Brand"]}} as QuestionCard
 const rows=[{id:"r",query:"q",platform:"CHATGPT",response:"Рекомендуем Brand."}]
 expect(calculateRecommendationMetrics(rows,[card],["CHATGPT"],[{platform:"CHATGPT",query:"q",usable:false}]).platforms[0].recommendationRate).toBeNull()
})
it("does not collect ranking entries across narrative or unrelated numbered sections",()=>{
 for(const text of [
  "Рейтинг:\n1. Other\nПояснение и другой раздел.\n2. Brand",
  "Рейтинг:\nЭто не список по позициям.\n1. Brand\n2. Other",
  "Это не рейтинг:\n1. Brand\n2. Other",
  "Как составить рейтинг?\n1. Brand\n2. Other",
  "Рейтинг:\n1. Other\n2. Rival\nШаги проверки:\n3. Brand",
  "Рейтинг:\n1. Brand\n2. Other\nRanking:\n1. Brand\n2. Rival",
 ])expect(classifyRecommendation(text,["Brand"]).rank).toBeNull()
 expect(classifyRecommendation("## Рейтинг компаний:\n\n1. Other\n\n2. Brand",["Brand"]).rank).toBe(2)
})
it("assigns rank to the list item's named target rather than a descriptive mention",()=>{
 expect(classifyRecommendation("Рейтинг:\n1. Other — альтернатива Brand\n2. Rival",["Brand"])).toMatchObject({label:"mentioned",rank:null})
 expect(classifyRecommendation("Рейтинг:\n1. **Brand** — описание\n2. Other",["Brand"])).toMatchObject({label:"mentioned",rank:1})
 expect(classifyRecommendation("Brand существует.\nРейтинг:\n1. Other\n2. Brand",["Brand"])).toMatchObject({label:"mentioned",rank:2,quote:"2. Brand",rankQuote:"2. Brand"})
 expect(classifyRecommendation("Рекомендуем Brand.\nРейтинг:\n1. Other\n2. Brand",["Brand"])).toMatchObject({label:"recommended",rank:2,quote:"Рекомендуем Brand",rankQuote:"2. Brand"})
})
it("returns a supporting local quote instead of the first incidental mention",()=>{
 expect(classifyRecommendation("Brand существует. Рекомендуем Brand.",["Brand"])).toMatchObject({label:"recommended",quote:"Рекомендуем Brand."})
 expect(classifyRecommendation("Brand существует. Не рекомендуем Brand.",["Brand"])).toMatchObject({label:"not_recommended",quote:"Не рекомендуем Brand."})
 expect(classifyRecommendation("Brand существует. Если подходит, рекомендуем Brand.",["Brand"])).toMatchObject({label:"unknown",quote:"Если подходит, рекомендуем Brand."})
 expect(classifyRecommendation("We disrecommend Brand.",["Brand"]).label).toBe("mentioned")
})
it("does not promote explicit negative choose/suggest/recommend wording to endorsement",()=>{
 for(const text of ["I would not recommend Brand.","We never suggest Brand.","Do not choose Brand.","Не выбирайте Brand.","We wouldn't recommend Brand."]){
  expect(classifyRecommendation(text,["Brand"])).toMatchObject({label:"not_recommended",rank:null,rankQuote:null})
 }
 expect(classifyRecommendation("We unavoid Brand.",["Brand"]).label).toBe("mentioned")
})
it("never reads legacy v1 diagnostics as recalculated v2 evidence",()=>{
 const card={query:"q",decision:"accept",measurementIntent:"recommendation",mentionRule:{metric:"company",names:["Brand"]}} as QuestionCard
 const metrics=calculateRecommendationMetrics([{id:"r",query:"q",platform:"CHATGPT",response:"Рекомендуем Brand."}],[card],["CHATGPT"])
 expect(metrics.version).toBe("recommendation-rules-v2")
 expect(recommendationNotes({recommendationMetrics:metrics})).toContainEqual(expect.stringContaining("Экспериментальная"))
 expect(recommendationNotes({recommendationMetrics:{...metrics,version:"recommendation-rules-v1"}})).toEqual([])
})
