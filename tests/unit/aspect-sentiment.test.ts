import {expect,it} from "vitest"
import {extractAspectSentiment} from "@/lib/analysis/aspect-sentiment"
it("binds explicit aspect evaluations to the named target with exact UTF-16 spans",()=>{
 const text="😀 текст. У Brand доставка быстрая. Brand: поддержка — медленная."
 const result=extractAspectSentiment(text,["Brand"],["Rival"])
 expect(result.evidence.map(item=>item.polarity)).toEqual(["positive","negative"])
 expect(result.evidence.map(item=>item.aspect)).toEqual(["delivery","support"])
 for(const item of result.evidence)for(const span of [item.span,item.targetSpan,item.aspectSpan,item.evaluationSpan])if(span)expect(text.slice(span.start,span.end)).toBe(span.quote)
 expect(result.publicMetric).toBeNull()
 expect(result.aspects.every(item=>item.value===null)).toBe(true)
})
it("does not transfer a neighbour's polarity or infer comparative/quoted/negated sentiment",()=>{
 for(const text of ['Rival: доставка быстрая. Brand предлагает услуги.','Brand и Rival: доставка быстрая.','Brand: доставка не быстрая.','Brand: доставка быстрая, но поддержка плохая.','«Brand: доставка быстрая».','Если Brand: доставка быстрая.']){
  const result=extractAspectSentiment(text,["Brand"],["Rival"])
  expect(result.evidence.every(item=>item.polarity==="unknown")).toBe(true)
 }
 expect(extractAspectSentiment('Rival: доставка медленная.',["Brand"],["Rival"]).targetAbsent).toBe(true)
})
it("keeps conflicting statements and unsupported syntax unavailable instead of averaging them",()=>{
 const result=extractAspectSentiment('Brand: доставка быстрая. Brand: доставка медленная.',["Brand"])
 expect(result.aspects.find(item=>item.aspect==="delivery")).toMatchObject({state:"conflicting",positive:1,negative:1,value:null})
 expect(extractAspectSentiment('Brand: доставка быстрая и дешёвая.',["Brand"]).unknown).toBe(1)
 expect(extractAspectSentiment('Brandish: доставка быстрая.',["Brand"]).targetAbsent).toBe(true)
 expect(()=>extractAspectSentiment('Brand',[])).toThrow()
})

it("does not call a punctuated approved target absent when sentence segmentation cannot bind it",()=>{
 const result=extractAspectSentiment("Acme.io: delivery fast.",["Acme.io"])
 expect(result.targetAbsent).toBe(false)
 expect(result.evidence[0]).toMatchObject({polarity:"unknown",reason:"unsupported-target-segmentation"})
})
