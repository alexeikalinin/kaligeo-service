import { headers } from "next/headers"
import { marketFromHost } from "@/lib/market"
import { Suspense } from "react"
import { DemoReportClient } from "./DemoReportClient"
import { getRegion } from "@/lib/regions"
import { buildBasicDemo } from "./basic-demo"

export const metadata = {
  alternates: { canonical: "https://app.kaligeo.by/report/demo" },
  title: "Пример отчёта GEO-аудита с разбором ответов ИИ — KaliGEO",
  openGraph:{title:"Пример отчёта GEO-аудита — KaliGEO",description:"Демонстрационные данные, примеры ответов и пояснения к показателям.",url:"https://app.kaligeo.by/report/demo",images:["https://kaligeo.by/og-image.png"]},
  description: "Учебный пример GEO-отчёта: видимость по API-платформам, исходные ответы и сравнение тарифов. Все демонстрационные данные синтетические.",
}

export default async function DemoReportPage() {
  const market = marketFromHost((await headers()).get("host"))
  const prices=getRegion(market).prices
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--bone)" }}>
        <p style={{ color: "var(--ink-3)", fontSize: 14 }}>Загрузка демо...</p>
      </div>
    }>
      <DemoReportClient market={market} prices={{BASIC:prices.basic.label,STANDARD:prices.standard.label,ADVANCED:prices.advanced.label}} basicDemo={buildBasicDemo()} />
    </Suspense>
  )
}
