import Link from "next/link"
import { Metadata } from "next"
import DomainCheckWidget from "@/components/portal/DomainCheckWidget"

const url = "https://app.kaligeo.by/tools/domain-check"
const title = "Бесплатная проверка сайта для ИИ-поиска — KaliGEO"
const description = "Проверьте доступ Googlebot к главной странице, наличие llms.txt, JSON-LD, title и H1 в исходном HTML. Бесплатно и без регистрации."

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: url },
  openGraph: { title, description, url, images: ["https://kaligeo.by/og-image.png"], type: "website", siteName: "KaliGEO" },
}

const tool = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Техническая проверка сайта для ИИ-поиска",
  url, description, inLanguage: "ru", operatingSystem: "Web",
  applicationCategory: "DeveloperApplication",
  offers: { "@type": "Offer", price: "0", priceCurrency: "BYN" },
  provider: { "@type": "Organization", name: "KaliGEO", url: "https://kaligeo.by/" },
}

export default function DomainCheckPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--bone)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Header */}
      <header
        style={{
          borderBottom: "1px solid var(--rule)",
          padding: "16px", gap: 12, flexWrap: "wrap",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Link
          href="https://kaligeo.by/"
          style={{
            fontFamily: "var(--font-mono)",
            fontWeight: 700,
            fontSize: "13px",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "var(--ink)",
            textDecoration: "none",
          }}
        >
          KaliGEO
        </Link>
        <a href="https://kaligeo.by/blog/" style={{ marginLeft: "auto", fontSize: 14 }}>Блог</a>
        <Link
          href="/my/login"
          style={{
            fontSize: "13px",
            color: "var(--ink-3)",
            textDecoration: "none",
            padding: "6px 12px",
            border: "1px solid var(--rule)",
            borderRadius: "var(--radius-md)",
          }}
        >
          Личный кабинет →
        </Link>
      </header>

      {/* Main */}
      <main
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "64px 24px",
          maxWidth: "640px",
          margin: "0 auto",
          width: "100%",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: "48px" }}>
          <p
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11px",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--ink-3)",
              margin: "0 0 12px",
            }}
          >
            Бесплатный инструмент
          </p>
          <h1
            style={{
              fontFamily: "var(--font-sans)",
              fontSize: "clamp(28px, 5vw, 40px)",
              fontWeight: 700, letterSpacing: "-0.035em",
              margin: "0 0 12px",
              lineHeight: 1.15,
            }}
          >
            Проверка технической готовности сайта к ИИ-поиску
          </h1>
          <p style={{ fontSize: "16px", color: "var(--ink-3)", margin: 0, lineHeight: 1.6 }}>
            Введите домен, чтобы проверить главную страницу без регистрации. Затем можно бесплатно проверить, упоминают ли нейросети ваш бренд.
          </p>
        </div>

        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(tool) }} />
        <DomainCheckWidget />
        <section style={{ width: "100%", marginTop: 44, lineHeight: 1.65, fontSize: 16 }}>
          <h2 className="text-2xl mb-4">Что проверяет KaliGEO</h2>
          <ul className="space-y-3">
            <li><strong>robots.txt.</strong> Есть ли запрет на обход главной страницы для Googlebot. Для других роботов правила могут отличаться.</li>
            <li><strong>llms.txt.</strong> Доступен ли непустой файл с дополнительной информацией о сайте. Он необязателен.</li>
            <li><strong>JSON-LD.</strong> Есть ли в исходном HTML разметка с корректным синтаксисом и типом объекта. Содержание разметки нужно сверить со страницей вручную.</li>
            <li><strong>Title и H1.</strong> Видны ли заголовки в исходном HTML до выполнения JavaScript.</li>
          </ul>
          <a className="my-6 block rounded-2xl border p-5 font-semibold underline underline-offset-4" href="/guides/geo-audit-example">Пример GEO-аудита в Минске и проверка результата через 30 дней</a>
        <h2 className="text-2xl mt-10 mb-4">Частые вопросы</h2>
          <h3 className="font-semibold">Если все проверки пройдены, появится ли сайт в ответах ИИ?</h3>
          <p>Гарантии нет. Проверка не показывает, попала ли страница в индекс и цитируют ли её ИИ-ассистенты. Статус индексации конкретного URL можно посмотреть в Google Search Console.</p>
          <h3 className="font-semibold mt-5">Что делать, если проверка не нашла заголовки?</h3>
          <p>Откройте исходный код главной страницы и найдите title и H1. Если они появляются только после загрузки JavaScript, проверьте отрисованную страницу в Search Console.</p>
          <h3 className="font-semibold mt-5">Как проверить упоминания бренда?</h3>
          <p>Для этого нужны отдельные запросы к моделям. В <Link className="underline" href="/report/demo">примере отчёта</Link> показано, как сравнивать ответы и источники.</p>
        </section>
      </main>
    </div>
  )
}
