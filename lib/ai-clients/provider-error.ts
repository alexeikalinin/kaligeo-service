export type FailureReason="payment"|"quota"|"authentication"|"access"|"rate_limit"|"timeout"|"connection"|"empty_response"|"provider_error"|"measurement_quality"
export function classifyProbeError(error:unknown):{reason:FailureReason;message:string;httpStatus?:number}{
 const e=error as {status?:number;statusCode?:number;name?:string;message?:string;code?:string;error?:{code?:string;message?:string};cause?:{name?:string;code?:string;message?:string}}
 const status=(e?.status??e?.statusCode??Number(/(?:error|HTTP|status)[:\s]+(\d{3})/i.exec(e?.message??"")?.[1]))||undefined,text=[e?.name,e?.message,e?.code,e?.error?.code,e?.error?.message,e?.cause?.name,e?.cause?.code,e?.cause?.message].join(" ").toLowerCase()
 let reason:FailureReason="provider_error",message="Провайдер не выполнил запрос. Проверьте состояние сервиса."
 if(status===402||/insufficient.(balance|credit)|credit balance|payment.required|billing.*(disabled|exhaust|limit)|not enough.*(balance|credit)/.test(text)){reason="payment";message="Недостаточно средств или требуется оплата. Проверьте баланс провайдера."}
 else if(/insufficient.quota|quota.*(exceed|exhaust)|resource.exhausted/.test(text)){reason="quota";message="Исчерпана или превышена квота. Проверьте баланс и лимиты провайдера."}
 else if(status===401){reason="authentication";message="Провайдер отклонил авторизацию. Проверьте API-ключ."}
 else if(status===403){reason="access";message="Доступ к модели запрещён. Проверьте разрешения и регион провайдера."}
 else if(status===429){reason="rate_limit";message="Превышена частота запросов. Дождитесь восстановления лимита."}
 else if(/timeout|timed.out|abort/.test(text)){reason="timeout";message="Провайдер не ответил за отведённое время."}
 else if(/fetch.failed|connect|network|enotfound|econn|socket/.test(text)){reason="connection";message="Не удалось установить соединение с провайдером."}
 else if(/empty.response/.test(text)){reason="empty_response";message="Провайдер вернул пустой ответ."}
 else if(/truncated provider response|response not eligible|invalid measured response contract/.test(text)){reason="measurement_quality";message="Ответ получен, но не пригоден для измерения: проверьте полноту и terminal status."}
 return {reason,message,...(status?{httpStatus:status}:{})}
}
