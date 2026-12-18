import {createHash} from "node:crypto"
import {buildBasicAnalysis,type BasicAction,type BasicAnswer} from "./basic-analysis"
import {buildGeoReportPayload,geoPayloadNotes,type GeoReportInput} from "./geo-payload"
import {currentAnswerEligibility} from "../analysis/current-answer-evidence"
import {literalMention} from "../analysis/entity-visibility"
import type {ResponseMetadata} from "../ai-clients/types"
import type {QuestionCard} from "../questions/question-cards"
import {PLATFORM_NAMES} from "./platform-labels"

export interface BasicClientRawCell {
 key:string;platform:string;query:string;state:string;observedAt?:string;responseHash?:string;
 requestedConfig?:{model?:string|null};measured?:{response:string;metadata:ResponseMetadata};
 failure?:{reason?:string;message?:string}
}
export interface BasicClientObservation {answerId:string;responseHash:string;quote:string;observation:string}
/** Preliminary is a separate presentation, never a completed BASIC export authorization. */
export interface BasicClientPresentation {
 version:"basic-client-presentation-v1";companyName:string;website:string;observedFrom:string|null;observedAt:string|null;
 completionState:"preliminary"|"complete";rate:number|null;mentions:number;summary:string;
 questionCount:number;platformCount:number;expectedAnswerCount:number;rawAnswerCount:number;eligibleAnswerCount:number;
 findings:{title:string;detail:string}[];
 platforms:{platform:string;expected:number;received:number;eligible:number;mentions:number;rate:number|null;requestedModel:string|null;reportedModels:string[];modelMismatch:boolean;diagnostics:string[]}[];
 questions:{query:string;need:string;expected:number;received:number;eligible:number;mentions:number;rate:number|null;mentionedPlatforms:string[]}[];
 evidence:{id:string;platform:string;query:string;quote:string;warnings:string[]}[];
 alternatives:{name:string;mentions:number;denominator:number;platforms:string[];quote:string;query:string;answerId:string}[];
 actions:BasicAction[];actionsUnavailableReason:string|null;
 journal:{id:string;platform:string;query:string;response:string|null;observedAt:string|null;eligible:boolean;completionStatus:string;requestedModel:string|null;reportedModel:string|null;diagnostic:string|null}[];
 limitations:string[];fingerprint:string;
}

type Job=GeoReportInput&{id:string;tier:string;queryResults:(BasicAnswer&{createdAt?:Date|string})[]}
export function basicClientPresentationForJob(job:Job,rawCells:BasicClientRawCell[],options:{alternativeNames?:string[];observations?:BasicClientObservation[]}={}):BasicClientPresentation {
 if(!["BASIC","MONITOR_START"].includes(job.tier)||!Array.isArray(job.generatedQueries))throw Error("Current BASIC panel required")
 if((options.alternativeNames??[]).length>50||(options.alternativeNames??[]).some(name=>!name.trim()||name.length>200))throw Error("Invalid grounded alternative names")
 const queries=job.generatedQueries as string[],platforms=[...new Set(job.selectedPlatforms??[])];
 const cards=(job.analysisSnapshot as {questionCards?:QuestionCard[]}|null)?.questionCards??[]
 if(!queries.length||queries.length>200||new Set(queries).size!==queries.length||!platforms.length||platforms.length>20)throw Error("Invalid BASIC scope")
 const scoped=rawCells.filter(cell=>platforms.includes(cell.platform)&&queries.includes(cell.query))
 if(scoped.length!==rawCells.length||scoped.length>4000||new Set(scoped.map(c=>c.key)).size!==scoped.length||new Set(scoped.map(c=>JSON.stringify([c.platform,c.query]))).size!==scoped.length)throw Error("Ambiguous raw cells")
 for(const cell of scoped)if(cell.measured&&(cell.responseHash!==createHash("sha256").update(cell.measured.response).digest("hex")||!cell.observedAt||!Number.isFinite(Date.parse(cell.observedAt))))throw Error("Raw answer integrity mismatch")
 const rows=job.queryResults.filter(row=>currentAnswerEligibility(job.id,row,job.analysisSnapshot).usable)
 if(rows.some(row=>!scoped.some(cell=>cell.key===row.id&&cell.platform===row.platform&&cell.query===row.query&&cell.measured?.response===row.response)))throw Error("Projection lacks the same raw answer")
 const payload=buildGeoReportPayload({...job,queryResults:rows})
 if(payload.state==="historical")throw Error("Historical data cannot become current BASIC")
 const discoveryRows=rows.filter(row=>payload.discovery.answerIds.includes(row.id))
 const answerNames=Object.fromEntries(cards.filter(c=>c.decision==="accept").flatMap(card=>discoveryRows.filter(r=>r.query===card.query).map(row=>[row.id,card.mentionRule.names])))
 const analysis=buildBasicAnalysis(job.companyName,discoveryRows.map(row=>({...row,brandMentioned:(answerNames[row.id]??[job.companyName]).some((name:string)=>literalMention(row.response,name)>=0)})),options.alternativeNames??[],[],answerNames)
 const observations=(options.observations??[]).filter(o=>scoped.some(c=>c.key===o.answerId&&c.responseHash===o.responseHash&&c.measured?.response.includes(o.quote)))
 const warningsFor=(id:string)=>observations.filter(o=>o.answerId===id).map(o=>o.observation)
 const eligibleIds=new Set(discoveryRows.map(r=>r.id))
 const namesFor=(row:{id:string})=>answerNames[row.id]??[job.companyName]
 const mentions=<T extends {id:string;response:string}>(selected:T[])=>selected.filter(r=>namesFor(r).some((n:string)=>literalMention(r.response,n)>=0))
 const journal=platforms.flatMap(platform=>queries.map(query=>{
  const cell=scoped.find(c=>c.platform===platform&&c.query===query)
  const id=cell?.key??`missing:${platform}:${createHash("sha256").update(query).digest("hex")}`
  const eligible=eligibleIds.has(id),status=cell?.measured?.metadata?.completionStatus??"unknown"
  return{id,platform,query,response:cell?.measured?.response??null,observedAt:cell?.observedAt??null,eligible,completionStatus:status,requestedModel:cell?.requestedConfig?.model??null,reportedModel:cell?.measured?.metadata?.resolvedModel??null,diagnostic:eligible?null:cell?.failure?.message??(cell?.measured?`Ответ получен, но не пригоден для измерения: ${status}.`:`Ответ не получен; ${cell?.state??"missing"}.`)}
 }))
 const platformSections=platforms.map(platform=>{
  const entries=journal.filter(c=>c.platform===platform),eligible=discoveryRows.filter(r=>r.platform===platform),p=payload.platforms.find(p=>p.platform===platform)!
  const requestedModel=entries.find(c=>c.requestedModel)?.requestedModel??null,reportedModels=[...new Set(entries.map(c=>c.reportedModel).filter((m):m is string=>!!m))]
  const dateVersions=reportedModels.filter(model=>/^\d{2}\.\d{2}\.\d{4}$/.test(model))
  const identityNotes=dateVersions.length?[`Провайдер сообщил версию ${dateVersions.join(", ")}; запрошено ${requestedModel??"не установлено"}. Алиас и версия — разные обозначения; принадлежность версии семейству по одной строке не установлена.`]:[]
  return{platform,expected:queries.length,received:entries.filter(c=>c.response!==null).length,eligible:eligible.length,mentions:mentions(eligible).length,rate:p.discovery.value,requestedModel,reportedModels,modelMismatch:!!requestedModel&&reportedModels.some(model=>!dateVersions.includes(model)&&model!==requestedModel&&!model.startsWith(requestedModel+"-")),diagnostics:[...new Set([...entries.flatMap(c=>c.diagnostic?[c.diagnostic]:[]),...identityNotes])]}
 })
 const questions=queries.map(query=>{const selected=discoveryRows.filter(r=>r.query===query),hit=mentions(selected);return{query,need:cards.find(c=>c.query===query)?.need??"Не сохранена",expected:platforms.length,received:journal.filter(c=>c.query===query&&c.response!==null).length,eligible:selected.length,mentions:hit.length,rate:selected.length===platforms.length?Math.round(100*hit.length/platforms.length):null,mentionedPlatforms:hit.map(r=>r.platform)}})
 const complete=payload.state==="measured",rawAnswerCount=journal.filter(c=>c.response!==null).length,expectedAnswerCount=queries.length*platforms.length
 const noMentions=questions.filter(q=>q.mentions===0),present=questions.filter(q=>q.mentions>0)
 const alternatives=analysis.competitors.map(c=>{const row=discoveryRows.find(r=>r.query===c.query&&r.response.includes(c.quote)&&literalMention(r.response,c.name)>=0);if(!row)throw Error("Alternative quote lacks answer evidence");return{name:c.name,mentions:c.mentions,denominator:discoveryRows.length,platforms:c.platforms,quote:c.quote,query:c.query,answerId:row.id}})
 const findings=[
  {title:"Что означает результат",detail:`Получено ${rawAnswerCount}/${expectedAnswerCount} ответов; пригодно ${discoveryRows.length}/${expectedAnswerCount}. Подтверждено ${analysis.mentions} текстовых упоминаний целевого названия. ${complete?"Панель полна.":"Аудит предварительный: общая доля упоминаний N/A до полного пригодного набора."}`},
  {title:"Различия между платформами",detail:platformSections.map(p=>`${PLATFORM_NAMES[p.platform]??p.platform}: ${p.eligible}/${p.expected} пригодных, ${p.mentions} упоминаний, доля ${p.rate===null?"N/A":p.rate+"%"}${p.modelMismatch?"; сообщённая модель отличается от запрошенной":""}`).join(". ")+". Это API-ответы; соответствие пользовательским поисковым приложениям не установлено."},
  {title:"Потребности без упоминаний",detail:`По ${noMentions.length} из ${queries.length} вопросов в пригодных полученных ответах целевое название не найдено. ${complete?"":"Непригодная или отсутствующая платформа не подтверждает отсутствие упоминания."} Причина отсутствия и дефект сайта из этого не следуют.`},
  {title:"Где присутствие уже есть",detail:present.length?`По ${present.length} из ${queries.length} вопросов есть упоминание хотя бы в одном пригодном ответе. Цитаты и ID ниже позволяют проверить контекст; упоминание не гарантирует однозначную рекомендацию.`:"В пригодных ответах подтверждённых упоминаний целевого названия нет. Это не означает отсутствия компании в знаниях всех нейросетей."},
  {title:"Альтернативы в ответах",detail:alternatives.length?`Показаны ${alternatives.length} названия из исходных пригодных ответов с цитатой и ID. ${complete?`Частоты относятся ко всем ${expectedAnswerCount} пригодным ответам панели`:`Частоты относятся к ${discoveryRows.length} пригодным ответам, не ко всем ${expectedAnswerCount} запланированным`}; это не рейтинг рынка и не проверка реальности/качества компаний.`:"Доказательных альтернатив для этой выборки не сохранено; список не дополнен выдуманными компаниями."},
 ]
 const actions:BasicAction[]=payload.addressedRecommendations.state==="observed"?payload.addressedRecommendations.recommendations.map(item=>({url:item.url,observedAt:item.observedAt,findingId:item.findingId,expectedGeoMetric:item.expectedGeoMetric,effect:"hypothesis",title:`Проверка ${item.findingId}: ${item.url}`,observation:`${item.observedAt}; URL ${item.url}. ${item.evidence}`,task:`${item.action} ${item.limitation}`,check:`${item.verification.expected} Сопоставимый GEO-повтор: ${item.expectedGeoMetric}.`,query:""})):[]
 const limitations=[...analysis.limitations,...geoPayloadNotes(payload),complete?"Все разделы BASIC включены. Полнота текущей панели не подтверждает независимую точность фактов, рекомендаций и аспектов.":"ПРЕДВАРИТЕЛЬНЫЙ BASIC содержит все разделы и исходные ответы, но не становится завершённым аудитом при неполной пригодной панели.","Вопросы согласованы пользователем; канонические имена используются без неподтверждённых aliases. Независимая разметка фактов, рекомендаций и аспектов не проведена.",complete?"Все ответы текущей панели пригодны для измерения. Прежние непригодные ответы не получают metadata задним числом и не входят в текущие показатели.":"Ответы с неизвестной metadata сохраняются в журнале, но исключаются из числителя и знаменателя упоминаний; общий показатель остаётся N/A.","Различие сообщённой и запрошенной модели требует разбора до сравнения динамики. Близкие формулировки не являются независимыми временными повторами.",...observations.map(o=>`Проверка контекста (${o.answerId}): ${o.observation}`)]
 const observedTimes=journal.map(c=>c.observedAt).filter((d):d is string=>!!d).sort()
 return{version:"basic-client-presentation-v1",companyName:job.companyName,website:job.websiteUrl??"",observedFrom:observedTimes[0]??null,observedAt:observedTimes.at(-1)??null,completionState:complete?"complete":"preliminary",rate:payload.discovery.mention.value,mentions:analysis.mentions,summary:`${job.companyName}: ${queries.length} вопросов, ${platforms.length} API-платформы. Получено ${rawAnswerCount}/${expectedAnswerCount} ответов, пригодно ${discoveryRows.length}/${expectedAnswerCount}; текстовых упоминаний ${analysis.mentions}. Общая доля ${payload.discovery.mention.value===null?"N/A — панель неполна":payload.discovery.mention.value+"%"}.`,questionCount:queries.length,platformCount:platforms.length,expectedAnswerCount,rawAnswerCount,eligibleAnswerCount:discoveryRows.length,findings,platforms:platformSections,questions,evidence:analysis.evidence.map(e=>({...e,warnings:warningsFor(e.id)})),alternatives,actions,actionsUnavailableReason:actions.length?null:(job.analysisSnapshot as {technicalAudit?:unknown}|null)?.technicalAudit?"Адресные исправления: N/A — ограниченная проверка не дала достаточных доказательств ошибки страницы. Отсутствие упоминаний само по себе не устанавливает причину; неподтверждённые исправления не назначены.":"N/A — пригодный технический аудит не сохранён. Адресные исправления без доказательств дефекта страницы не сформированы.",journal,limitations:[...new Set(limitations)],fingerprint:payload.fingerprint}
}
