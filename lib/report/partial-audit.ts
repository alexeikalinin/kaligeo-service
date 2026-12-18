import { buildGeoReportPayload,type GeoReportInput } from "./geo-payload"

const reasons:Record<string,string>={payment:"Требуется оплата или пополнение баланса провайдера.",quota:"Квота провайдера исчерпана или превышена; проверьте лимиты и баланс.",authentication:"Провайдер отклонил API-ключ.",access:"Доступ к модели запрещён.",rate_limit:"Превышена частота запросов.",timeout:"Провайдер не ответил вовремя.",connection:"Нет соединения с провайдером.",measurement_quality:"Ответ не пригоден для полного измерения.",empty_response:"Провайдер вернул пустой ответ.",unconfigured:"Подключение к платформе не настроено.",provider_error:"Провайдер не выполнил запрос; причина не подтверждена."}
export function hasPartialBasicAuditMarker(job:GeoReportInput){
 const snapshot=job.analysisSnapshot as {partialAudit?:{version?:unknown};scoreVersion?:unknown;entityMeasurementVersion?:unknown;questionCards?:unknown}|null
 return job.status==="FAILED"&&['BASIC','MONITOR_START'].includes(job.tier??'')&&snapshot?.partialAudit?.version==="basic-partial-audit-v1"&&snapshot.scoreVersion==="entity-frequency-v1"&&typeof snapshot.entityMeasurementVersion==='string'&&Array.isArray(snapshot.questionCards)&&Array.isArray(job.generatedQueries)
}
/** A deliberate incomplete BASIC result is inspectable, never a completed audit or export. */
export function partialBasicAudit(job:GeoReportInput&{executionDiagnostics?:unknown}){
 if(!hasPartialBasicAuditMarker(job))return null
 const payload=buildGeoReportPayload(job)
 if(payload.state!=="partial")return null
 const diagnostics=Array.isArray(job.executionDiagnostics)?job.executionDiagnostics:[]
 const platforms=payload.platforms.filter(platform=>platform.coverage.numerator<platform.coverage.denominator).map(platform=>{
  const row=diagnostics.find(row=>row&&typeof row==='object'&&row.platform===platform.platform)
  const failure=Array.isArray(row?.failures)?row.failures.find((failure:unknown)=>failure&&typeof failure==='object'&&'reason'in failure&&typeof failure.reason==='string'&&Object.hasOwn(reasons,failure.reason)):null
  const reason=typeof failure?.reason==='string'?failure.reason:'provider_error'
  return{platform:platform.platform,answered:platform.coverage.numerator,expected:platform.coverage.denominator,reason,message:reasons[reason]??reasons.provider_error}
 })
 return{payload,platforms,title:"Частичный аудит: платформа недоступна",message:"Полученные ответы сохранены. Общий показатель и полный экспорт недоступны до завершения проверки."}
}
