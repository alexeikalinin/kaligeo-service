/** A question or buyer's instruction is not an assertion that the seller offers the service. */
export function unsupportedPromise(text:string,source:string){
 const key=(s:string)=>s.toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ").trim()
 const evidence=key(source)
 return text.split(/(?<=[.!?])\s+|\n+/).some(raw=>{
 const s=key(raw)
 if(!s||evidence.includes(s)||s.endsWith("?")) return false
 if(/гарантиру(ет|ют|ем)|100\s*%|лучший на рынке|обеспечит уверенность|известен ли продавец|много положительных отзывов/.test(s))return true
 if(/(?:предлага[ею]т|предоставля[ею]т|оказыва[ею]т|можете|сможете|можно|доступ[не]|принима[ею]т|выполня[ею]т|занима[ею]тся|действу[ею]т|осуществля[ею]т|есть в наличии|мы |у нас |в магазине |в этом магазине ).{0,95}(?:обмен|гарант|скид|бесплат|достав|в наличии|самовывоз|рассроч|акци[яию]|оплат|вернуть|сертификат|ремонт|чистк|возврат)/.test(s)&&!/(?:уточните|проверьте|узнайте|спросите).{0,60}(?:ли |есть ли|условия|возможность)/.test(s))return true
 if(/(?:обмен|доставк|гаранти|скидк|возврат|ремонт).{0,50}(?:доступ|возмож|бесплат|предусмотр|осуществл|действует|составляет)/.test(s))return true
 return [...s.matchAll(/\d[\d .,]*\s*(?:byn|руб|₽|%|дн|дней|час|мес|лет)/gu)].some(m=>!evidence.includes(m[0]))
 })
}
