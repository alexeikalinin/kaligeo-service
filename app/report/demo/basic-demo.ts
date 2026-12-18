import {TIER_CONFIG} from "@/lib/gates"
import {buildBasicAnalysis} from "@/lib/report/basic-analysis"

const questions=[
 "Какие бухгалтерские компании в Москве рассмотреть для ИП на УСН?",
 "Где в Москве заказать ведение бухгалтерии небольшого ООО?",
 "Какие компании в Москве предлагают бухгалтерское обслуживание интернет-магазина?",
 "Где в Москве найти бухгалтера для компании в сфере услуг?",
 "Какие бухгалтерские компании в Москве работают с небольшими производствами?",
 "Где в Москве заказать подготовку бухгалтерской отчётности ООО?",
 "Какие компании в Москве помогают ИП со сдачей налоговой отчётности?",
 "Где в Москве заказать расчёт зарплаты сотрудников?",
 "Какие компании в Москве предлагают кадровый учёт для малого бизнеса?",
 "Где в Москве заказать восстановление бухгалтерского учёта?",
 "Какие бухгалтерские компании в Москве помогают начать учёт новой компании?",
 "Где в Москве найти подрядчика для ведения первичных документов?",
 "Какие компании в Москве предлагают бухгалтерское сопровождение оптовой торговли?",
 "Где в Москве заказать проверку бухгалтерского учёта перед сменой подрядчика?",
 "Какие компании в Москве предлагают бухгалтерию для розничного магазина?",
]
/** An explicitly synthetic, complete BASIC delivery example; never evidence of provider quality. */
export function buildBasicDemo(){
 const config=TIER_CONFIG.BASIC,companyName="Ваша компания",alternatives=["Конкурент 1","Конкурент 2","Конкурент 3"]
 if(questions.length!==config.queryCount)throw Error("BASIC demo question count differs from tariff")
 const queryResults=config.platforms.flatMap((platform,p)=>questions.map((query,q)=>{
  const brandMentioned=(q+p)%3===0
  const alternative=alternatives[(q+p)%alternatives.length]
  return{id:`demo-basic-${platform}-${q+1}`,platform,query,response:`Учебный ответ — не запрос к API. В этом условном примере можно рассмотреть ${brandMentioned?`${companyName} и `:""}${alternative}. Состав и числа вымышлены для демонстрации отчёта.`,brandMentioned,sentiment:"unknown"}
 }))
 const analysis=buildBasicAnalysis(companyName,queryResults,alternatives)
 analysis.limitations.unshift("Все вопросы, ответы, альтернативы и числа этого демо синтетические. Они не показывают реальную видимость или качество бизнеса.")
 const report={overallScore:analysis.rate,visibilityScores:Object.fromEntries(analysis.platforms.map(platform=>[platform.platform,{platform:platform.platform,score:platform.rate,citationRate:null,totalQueries:platform.answers,mentionCount:platform.mentions,positiveCount:null}])),competitorMatrix:analysis.competitors.map(competitor=>({name:competitor.name,platforms:competitor.platforms,mentionCount:competitor.mentions})),weakPoints:[],actionPlan:{"30d":[],"60d":[],"90d":[]},hallucinationAudit:[]}
 const job={id:"demo",companyName,websiteUrl:"https://example.ru",niche:"Бухгалтерские услуги для малого бизнеса",tier:"BASIC",pdfUrl:null,completedAt:new Date("2026-05-01"),queryResults}
 return{job,report,analysis}
}
export type BasicDemo=ReturnType<typeof buildBasicDemo>
