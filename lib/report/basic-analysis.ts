import {answerExcerpt} from "./answer-excerpt"
import {literalMention} from "../analysis/entity-visibility"
export interface BasicAnswer {id:string;platform:string;query:string;response:string;brandMentioned:boolean;competitors?:string[]}
export interface BasicAction {url:string;observedAt:string;findingId:string;expectedGeoMetric:string;effect:"hypothesis";title:string;observation:string;task:string;check:string;query:string}
export interface BasicAnalysis {
 conclusion?:string;sources?:Record<string,string>;examples?:{query:string;response:string;platform:string}[];
 version:string;companyName:string;questionCount:number;answerCount:number;mentions:number;rate:number;summary:string;
 platforms:{platform:string;answers:number;mentions:number;rate:number;takeaway:string}[];
 questions:{query:string;answers:number;mentions:number;platforms:string[]}[];
 competitors:{name:string;mentions:number;rate:number;platforms:string[];quote:string;query:string}[];
 evidence:{id:string;platform:string;query:string;quote:string}[];
 findings:{title:string;detail:string}[];actions:BasicAction[];limitations:string[];
}
export {PLATFORM_NAMES} from "./platform-labels"
import {PLATFORM_NAMES} from "./platform-labels"
export function buildBasicAnalysis(companyName:string,rows:BasicAnswer[],competitorNames:string[]=[],aliases:string[]=[],answerNames:Record<string,string[]>={}):BasicAnalysis {
 const answers=[...new Map(rows.map(r=>[`${r.platform}\0${r.query}`,r])).values()].filter(r=>r.response.trim())
 const names=[companyName,...aliases].filter(n=>n.trim())
 const namesFor=(r:BasicAnswer)=>answerNames[r.id]??names
 const hits=answers.filter(r=>r.brandMentioned&&namesFor(r).some(n=>literalMention(r.response,n)>=0))
 const rate=(n:number,total:number)=>total?Math.round(100*n/total):0
 const platforms=[...new Set(answers.map(r=>r.platform))].map(platform=>{const count=answers.filter(r=>r.platform===platform).length,mentions=hits.filter(r=>r.platform===platform).length;return{platform,answers:count,mentions,rate:rate(mentions,count),takeaway:`${PLATFORM_NAMES[platform]??platform} называет ${companyName} в ${mentions} из ${count} ответов; в ${count-mentions} ответах бренд не назван.`}}).sort((a,b)=>b.rate-a.rate)
 const questions=[...new Set(answers.map(r=>r.query))].map(query=>({query,answers:answers.filter(r=>r.query===query).length,mentions:hits.filter(r=>r.query===query).length,platforms:hits.filter(r=>r.query===query).map(r=>r.platform)}))
 const evidence=hits.map(r=>{const at=Math.min(...namesFor(r).map(n=>literalMention(r.response,n)).filter(i=>i>=0));return{id:r.id,platform:r.platform,query:r.query,quote:r.response.slice(Math.max(0,at-90),at+280)}})
 const competitors=[...new Set(competitorNames)].filter(n=>!names.some(own=>own.toLowerCase()===n.toLowerCase())).map(name=>{const matched=answers.filter(r=>literalMention(r.response,name)>=0);const sample=matched[0];return{name,mentions:matched.length,rate:rate(matched.length,answers.length),platforms:[...new Set(matched.map(r=>r.platform))],quote:sample?answerExcerpt(sample.response,name):"",query:sample?.query??""}}).filter(c=>c.mentions>0).sort((a,b)=>b.mentions-a.mentions).slice(0,3)
 const zero=questions.filter(q=>q.mentions===0),best=platforms[0],worst=platforms.at(-1),strong=questions.filter(q=>q.mentions>0).sort((a,b)=>b.mentions-a.mentions)
 const gap=best&&worst?best.rate-worst.rate:0
 const findings=[{title:"Что означает результат",detail:`${companyName} назван в ${hits.length} из ${answers.length} ответов (${rate(hits.length,answers.length)}%). В остальных ${answers.length-hits.length} ответах бренд не назван. Это наблюдение в этой выборке, не доля реальных клиентов и не прогноз продаж.`},
 {title:"Различия между платформами",detail:best&&worst?`${PLATFORM_NAMES[best.platform]??best.platform}: ${best.mentions}/${best.answers} (${best.rate}%). ${PLATFORM_NAMES[worst.platform]??worst.platform}: ${worst.mentions}/${worst.answers} (${worst.rate}%). Разница ${gap} п.п. Результат одной модели нельзя переносить на остальные.`:"Недостаточно платформ для сравнения."},
 {title:"Потребности без упоминаний",detail:zero.length?`${zero.length} из ${questions.length} вопросов не привели к упоминанию ни в одной проверенной модели. Пример: «${zero[0].query}». Это приоритет для проверки содержания и представления предложения; причина отсутствия пока не установлена.`:"По каждому вопросу есть хотя бы одно упоминание. Это не означает стабильного присутствия во всех моделях."},
 {title:"Где присутствие уже есть",detail:strong.length?`По ${strong.length} из ${questions.length} вопросов есть хотя бы одно упоминание. Наиболее устойчивый в этой выборке: «${strong[0].query}» — ${strong[0].mentions}/${strong[0].answers} моделей. Сохраните этот сценарий при последующих замерах.`:"В сохранённых ответах подтверждённых упоминаний нет."},
 {title:"Альтернативы в ответах",detail:competitors.length?competitors.map(c=>`${c.name}: ${c.mentions}/${answers.length} ответов (${c.rate}%)`).join("; ")+`. Названия проверены в исходных ответах. Это не рейтинг компаний рынка, а частота их появления в этой выборке.`:"Подтверждённых альтернатив в сохранённых ответах недостаточно для сравнения."}]
 const actions:BasicAction[]=[]
 return{version:"basic-evidence-v1",companyName,questionCount:questions.length,answerCount:answers.length,mentions:hits.length,rate:rate(hits.length,answers.length),summary:`${companyName} упоминается в ${hits.length} из ${answers.length} ответов (${rate(hits.length,answers.length)}%). Вопросов без подсказки бренда — ${questions.length}. Режимов API — ${platforms.length}. Вопросов без единого упоминания — ${zero.length}.`,platforms,questions,competitors,evidence,findings,actions,limitations:["Вопросы подготовлены для выбранной аудитории; это не статистика реального спроса и не исследование всех формулировок.","Один ответ каждой модели на вопрос — разовый снимок. Ответы могут меняться при повторе; веб-интерфейсы моделей могут отвечать иначе, чем API.","Упоминание не равно рекомендации, цитированию сайта или фактической достоверности ответа. Высказывания моделей о товарах и условиях нужно проверять.","Причины отсутствия бренда не устанавливаются только по ответам моделей. Технические проверки сайта и рекомендации обозначены как задачи проверки.","BASIC: разовый замер, полный журнал ответов, сравнение платформ и до трёх альтернатив, адресные действия при наличии сохранённого доказательства. Без мониторинга и плана внедрения 30/60/90."]}
}
