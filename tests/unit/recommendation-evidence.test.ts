import { expect, it } from "vitest"
import seed from "../fixtures/quality/recommendation-seed.json"
import { classifyRecommendation, type RecommendationLabel } from "@/lib/analysis/recommendation-evidence"
import { evaluateRecommendations } from "@/lib/analysis/recommendation-evaluation"
import { calculateRecommendationMetrics } from "@/lib/analysis/recommendation-metrics"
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
