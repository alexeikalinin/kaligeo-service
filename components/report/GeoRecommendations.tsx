import type { AddressedGeoRecommendations } from "@/lib/analysis/geo-recommendations"
export function GeoRecommendations({summary}:{summary:AddressedGeoRecommendations}){
 if(summary.state!=="observed"||!summary.recommendations.length)return null
 return <section className="mx-auto max-w-6xl space-y-4 p-6" aria-label="Адресные GEO-рекомендации">
  <h2 className="text-xl font-semibold">Адресные GEO-рекомендации</h2>
  <p>Основаны на сохранённой технической проверке {summary.checkedAt}. Эффект на упоминания и цитирование — гипотеза для повторной проверки.</p>
  {summary.recommendations.map(item=><article key={item.id} className="space-y-3 rounded-lg border border-[var(--rule)] p-5">
   <h3 className="font-semibold">Проверка {item.findingId}</h3><a href={item.url} className="break-all underline" target="_blank" rel="noreferrer">{item.url}</a>
   <p><strong>Доказательство:</strong> {item.evidence}</p><p><strong>Изменение:</strong> {item.action}</p>
   <p><strong>Как проверить выполнение:</strong> {item.verification.expected}</p>
   <p><strong>Метрика повторного GEO-замера:</strong> {item.expectedGeoMetric==="discovery-mention-rate"?"доля спонтанных упоминаний":"нативное цитирование собственного сайта — при пригодных данных; иначе N/A"}.</p>
   <p className="text-sm text-[var(--ink-3)]">{item.limitation}</p>
  </article>)}
 </section>
}
