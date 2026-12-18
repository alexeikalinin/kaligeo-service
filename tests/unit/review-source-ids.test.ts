import {it,expect,vi} from "vitest"
const generateText=vi.hoisted(()=>vi.fn())
vi.mock("ai",async original=>({...await original<typeof import("ai")>(),generateText}))
import {reviewQuestions} from "@/lib/agents/question-review-agent"
import type {BusinessMap} from "@/lib/questions/business-map"
const source={url:"https://shop.example/games",quote:"Игры для Nintendo Switch"}
const map:BusinessMap={entities:[{id:"s",name:"Shop",attributes:[],sources:[source],confidence:"supported",kind:"company"}],audiences:[{id:"a",name:"Покупатели",needs:["Игры"],entityIds:["s"],sources:[],confidence:"supported"}],relationships:[],scope:[{entityId:"s",audienceId:"a",metric:"seller",rationale:"Выбор магазина"}],geography:[],unknowns:[]}
const query="Где купить игры для Nintendo Switch?"
const card={query,entityId:"s",audienceId:"a",need:"Игры",intent:"покупка",rationale:"магазин",expectedAnswer:"sellers",mentionRule:{metric:"seller",names:["Shop"],explanation:"продавец"}}
it("binds question evidence to an unchanged approved quote",async()=>{
 generateText.mockResolvedValueOnce({output:{cards:[{...card,sourceIds:["S0","S0"]}]}}).mockResolvedValueOnce({output:{reviews:[{query,decision:"accept",reason:"ok",suggestedQuery:null}]}})
 expect((await reviewQuestions([query],map))[0].evidence).toEqual([source])
})
it("rejects unknown evidence before critic review",async()=>{
 generateText.mockResolvedValueOnce({output:{cards:[{...card,sourceIds:["S999"]}]}})
 await expect(reviewQuestions([query],map)).rejects.toThrow("Неизвестный источник")
})
it("retries only the incomplete batch and keeps the original order of all questions",async()=>{
 const questions=Array.from({length:11},(_,i)=>query+" "+i)
 const cards=(qs:string[])=>({output:{cards:qs.map(q=>({...card,query:q,sourceIds:["S0"]}))}})
 const reviews=(qs:string[])=>({output:{reviews:qs.map(q=>({query:q,decision:"accept",reason:"ok",suggestedQuery:null}))}})
 generateText.mockClear()
 generateText.mockResolvedValueOnce(cards(questions.slice(0,10))).mockResolvedValueOnce(reviews(questions.slice(0,10)))
 .mockResolvedValueOnce(cards(questions.slice(10))).mockResolvedValueOnce(reviews([]))
 .mockResolvedValueOnce(cards(questions.slice(10))).mockResolvedValueOnce(reviews(questions.slice(10)))
 expect((await reviewQuestions(questions,map)).map(c=>c.query)).toEqual(questions)
 expect(generateText).toHaveBeenCalledTimes(6)
})
