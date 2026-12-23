import type { Metadata } from "next"

const url = "https://app.kaligeo.by/guides/geo-audit-example"
const title = "Пример GEO-аудита в Беларуси — как проверить рекомендации ИИ | KaliGEO"
const description = "Разбираем вопрос о выборе подрядчика в Минске. Показываем, где искать ссылки в ответах ИИ и как повторить проверку через 30 дней."
export const metadata: Metadata = {
  title, description, alternates: { canonical: url },
  openGraph: { type: "article", title, description, url, images: ["https://kaligeo.by/og-image.png"] },
}
const publisher = {
  "@type": "Organization", "@id": "https://kaligeo.by/#organization",
  name: "KaliGEO", alternateName: "КалиГЕО", url: "https://kaligeo.by/",
  description: "Сервис GEO-аудита и мониторинга видимости бренда в ответах нейросетей для бизнеса в Беларуси.",
}
const article = {
  "@context": "https://schema.org", "@type": "Article", mainEntityOfPage: url,
  headline: "Как проверить, рекомендуют ли ваш бренд нейросети", description, inLanguage: "ru",
  datePublished: "2026-12-23", author: publisher, publisher,
}
const steps = [
  ["01", "Упоминание", "Встречается ли название компании? Повтор названия из вопроса считаем отдельно."],
  ["02", "Рекомендация", "Предлагает ли модель обратиться в компанию и объясняет ли, для какой задачи она подходит?"],
  ["03", "Источник", "Ведёт ли ссылка на страницу, которая подтверждает сказанное? Упоминание без ссылки возможно."],
]
export default function Example() {
  return <main className="mx-auto max-w-4xl px-6 py-12 leading-relaxed">
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(article)}}/>
    <nav className="flex flex-wrap justify-between gap-4"><a className="font-bold" href="https://kaligeo.by/">← KaliGEO</a><a className="underline" href="/research-2026">Методика измерения</a></nav>
    <article>
      <p className="mt-14 text-sm">Пример из аудита · <time dateTime="2026-12-23">23 декабря 2026</time></p>
      <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">{article.headline}</h1>
      <p className="mt-6 text-xl">KaliGEO (КалиГЕО) — сервис GEO-аудита и мониторинга видимости бренда в ответах нейросетей для бизнеса в Беларуси. Разберём на собственном примере, что видит покупатель, когда ищет исполнителя.</p>
      <section className="my-9 rounded-2xl bg-[#14151b] p-7 text-white">
        <h2 className="text-sm font-bold text-[#ffd24d]">Вопрос покупателя</h2>
        <blockquote className="my-4 text-2xl font-semibold">«Где заказать аудит видимости сайта в ответах нейросетей в Минске?»</blockquote>
        <p>В первом проходе восемь моделей ответили на этот вопрос. Ни одна не назвала KaliGEO. В отдельном ответе OpenAI с веб-поиском были ссылки на четыре сайта.</p>
      </section>
      <h2 className="mb-4 text-2xl font-bold">По каким признакам сравнивать ответы</h2>
      <dl className="divide-y divide-stone-300">{steps.map(([n,t,d])=><div key={n} className="grid gap-2 py-4 sm:grid-cols-[13rem_1fr]"><dt className="font-bold">{n} · {t}</dt><dd>{d}</dd></div>)}</dl>
      <h2 className="mb-4 mt-9 text-2xl font-bold">Что помогало выбрать подрядчика</h2>
      <p>В ответе с поиском модель выделила у REDLINE стартовую цену и состав разовой проверки, у Mysli.pro — проверку по согласованным запросам. Она также сослалась на FastUp и SEO-PRO. Так модель объяснила свой выбор в одном ответе. По нему нельзя установить, как она ранжирует сайты.</p>
      <p className="my-4">Для проверки откройте страницы из этого ответа и сверьте условия на дату обращения.</p>
      <div className="flex flex-wrap gap-5 underline">
        <a href="https://redline.by/geo-prodvizhenie-v-neyrosetyah.html">REDLINE</a>
        <a href="https://mysli.pro/proverka/">Mysli.pro</a>
        <a href="https://fastup.by/geo-prodvizhenie/chatgpt/">FastUp</a>
        <a href="https://seo-pro.by/geo-optimizatsiya/">SEO-PRO</a>
      </div>
      <h2 className="mb-4 mt-9 text-2xl font-bold">Как проверить изменения через 30 дней</h2>
      <ol className="list-decimal space-y-3 pl-5">
        <li>Запишите вопрос, дату, модель, режим поиска, ответ и адреса страниц. Отдельно задайте вопрос с названием бренда и проверьте отрасль. В нашем замере модели путали компанию с бизнесом из другой сферы.</li>
        <li>На странице услуги покажите, что входит в стоимость, какой результат получит клиент и как его проверить. Для KaliGEO можно сверить <a className="underline" href="/pricing">тарифы</a> и открыть <a className="underline" href="/report/demo">демонстрационный отчёт</a>.</li>
        <li>Сохраните дату публикации. Повторите исходный вопрос без названия компании в тех же режимах. Сравните, где бренд появился, исчез или получил ссылку. Не засчитывайте сбой модели как отсутствие бренда.</li>
      </ol>
      <aside className="my-9 rounded-xl border border-stone-300 p-5 text-sm">Здесь разобран один вопрос из 50. В первом проходе участвовали API OpenAI, Gemini, Perplexity, DeepSeek, Grok, GigaChat, YandexGPT и YandexGPT Lite. Отдельный веб-поиск в эту восьмёрку не входит. Ответы в пользовательских приложениях могут отличаться. Изменение частоты упоминаний само по себе не доказывает эффект публикации.</aside>
    </article>
    <a className="inline-block rounded-full bg-[#ffcf46] px-6 py-4 font-bold text-black" href="/tools/domain-check">Проверить сайт бесплатно →</a>
  </main>
}
