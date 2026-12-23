/** A question or buyer's instruction is not an assertion that the seller offers the service. */
export function unsupportedPromise(text:string,source:string){
 const key=(s:string)=>s.toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ").trim()
 const evidence=key(source)
 // Even questions and illustrative examples can imply that a real branch exists.
 const addresses=/(?:^|[^\p{L}])((?:ул\.|улиц(?:е|а|у|ы|ей)|проспект(?:е|а|у)?|пр-т|переул(?:ке|ок|ка)|шоссе|площад(?:ь|и))\s+[А-ЯЁІЎA-Z][\p{L}–-]+(?:\s+[А-ЯЁІЎA-Z][\p{L}–-]+){0,2}(?:,?\s*(?:д\.\s*)?\d+[\p{L}]?(?:[/-]\d+)?)?)/gu
 const canonical=(s:string)=>key(s).replace(/[, .]+/g," ").trim()
 const known=new Set([...source.matchAll(addresses)].map(m=>canonical(m[1])))
 if([...text.matchAll(addresses)].some(m=>!known.has(canonical(m[1]))))return true
 if(/(?:позитивн|положительн|восторженн|хорош|отличн|высок)[а-яё]*\s+(?:отзыв|рейтинг|оценк)|(?:отзыв|оценк)[а-яё]*\s+(?:покупателей\s+)?(?:подтверждают|доказывают|свидетельствуют)/iu.test(text)&&!evidence.includes(key(text)))return true
 return text.split(/(?<=[.!?])\s+|\n+/).some(raw=>{
 const s=key(raw)
 if(!s||evidence.includes(s)||s.endsWith("?")) return false
 if(/(?:обменять|отремонтировать|вернуть|заказать|сдать|купить).{0,55}можно (?:в|у|через)|(?:таких как|например,? в|в том числе в).{1,50}(?:предлага|принима|оказыва)|(?:можно|можете) (?:обменять|сдать|вернуть|отремонтировать).{0,55} (?:у нас|в магазине|в сервисе)/u.test(s))return true
 if(/гарантиру(ет|ют|ем)|100\s*%|лучший на рынке|обеспечит уверенность|известен ли продавец|много положительных отзывов/.test(s))return true
 if(/(?:предлага[ею]т|предоставля[ею]т|оказыва[ею]т|можете|сможете|можно|доступ[не]|принима[ею]т|выполня[ею]т|занима[ею]тся|действу[ею]т|осуществля[ею]т|есть в наличии|мы |у нас |в магазине |в этом магазине ).{0,95}(?:обмен|гарант|скид|бесплат|достав|в наличии|самовывоз|рассроч|акци[яию]|оплат|вернуть|сертификат|ремонт|чистк|возврат)/.test(s)&&!/(?:уточните|проверьте|узнайте|спросите).{0,60}(?:ли |есть ли|условия|возможность)/.test(s))return true
 if(/(?:обмен|доставк|гаранти|скидк|возврат|ремонт).{0,50}(?:доступ|возмож|бесплат|предусмотр|осуществл|действует|составляет)/.test(s))return true
 return [...s.matchAll(/\d[\d .,]*\s*(?:byn|руб|₽|%|дн|дней|час|мес|лет)/gu)].some(m=>!evidence.includes(m[0]))
 })
}
