import Link from "next/link"
import type { Metadata } from "next"
import Research2026Form from "./Research2026Form"
import { GEO_GUIDE_PATH, GEO_GUIDE_TITLE, GEO_GUIDE_SECTIONS } from "@/lib/report/geo-guide"

export const metadata:Metadata={
  alternates: { canonical: "https://app.kaligeo.by/research-2026" },
  title:`${GEO_GUIDE_TITLE} | KaliGEO`,
  description:"Бесплатное методическое руководство: условия API-измерения, вопросы, упоминания, citations, ограничения и сопоставимые повторы.",
  openGraph:{images:["https://kaligeo.by/og-image.png"],url:"https://app.kaligeo.by/research-2026",title:GEO_GUIDE_TITLE,description:"Методическое руководство по GEO-аудиту, без неподтверждённых отраслевых бенчмарков.",type:"article"},
}
export default function Research2026Page(){
  return <main className="mx-auto w-full max-w-4xl px-6 py-12">
    <nav className="mb-10 flex justify-between"><Link href="/">KaliGEO</Link><Link href="/pricing">Заказать аудит →</Link></nav>
    <p className="mb-4 text-sm text-[var(--ink-3)]">Методическое руководство · Бесплатно</p>
    <h1 className="mb-6 text-4xl font-semibold">{GEO_GUIDE_TITLE}</h1>
    <p className="mb-6 leading-relaxed">Как проверить объект измерения, вопросы, полноту ответов, источники и условия повторного замера. Результаты API зависят от выбранных режимов и не представляют автоматически пользовательские AI-приложения.</p>
    <p className="mb-8 rounded-xl border border-[var(--rule)] p-5">Материал на этой странице — руководство, а не подтверждённое исследование рынка. Прежние заявления о числе компаний, отраслевых средних и трендах не подкреплены опубликованными исходными данными и здесь не используются.</p>
    <a className="my-5 block underline" href="/guides/geo-audit-example">Пример GEO-аудита в Минске и проверка результата через 30 дней</a>
        <a href={GEO_GUIDE_PATH} className="mb-10 inline-block rounded-lg bg-[var(--accent)] px-5 py-3 text-[var(--accent-ink)]">Скачать руководство PDF</a>
    <div className="grid gap-10 md:grid-cols-2">
      <section><h2 className="mb-4 text-xl font-semibold">Что внутри</h2><ol className="list-decimal space-y-3 pl-5">{GEO_GUIDE_SECTIONS.map(section=><li key={section.title}>{section.title}</li>)}</ol></section>
      <section><h2 className="mb-4 text-xl font-semibold">Получить ссылку по почте</h2><Research2026Form/></section>
    </div>
    <p className="mt-10 text-sm text-[var(--ink-3)]">KaliGEO сохраняет вопросы и ответы выбранных API-режимов. Упоминания, рекомендации и цитирование оцениваются отдельно; рост и срок эффекта не гарантируются.</p>
  </main>
}
