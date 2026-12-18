import { brandQuestions } from "@/lib/analysis/query-methodology"
import { coverageCards, coverageMap, coverageGroups, coverageReview } from "./panel-coverage"
import { mapHash } from "@/lib/questions/business-map"
import { questionHash } from "@/lib/questions/review"
import { coverageScope, readPanelCoverage, applyCoverageOperation } from "@/lib/coverage/journal"
import { measurementVersion } from "@/lib/analysis/entity-visibility"
import { createMeasurementPassport } from "@/lib/analysis/measurement-passport"
import { summarizeModelIdentity } from "@/lib/analysis/model-identity"
import { TIER_CONFIG, type Tier } from "@/lib/gates"
import { geoReportJob } from "./geo-report"

export function paidAudit(tier: Tier) {
  const config = TIER_CONFIG[tier],
    platforms = config.platforms
  const occasions = [
    "дня рождения",
    "свадьбы",
    "юбилея",
    "выпускного",
    "первого свидания",
    "Дня матери",
    "новоселья",
    "корпоратива",
  ]
  const flowers = ["роз", "тюльпанов", "пионов", "лилий"]
  const cards = Array.from({ length: config.queryCount - 2 }, (_, i) => {
    const detail = flowers[Math.floor(i / 16)] + " для " + occasions[Math.floor(i / 2) % 8]
    return {
      ...coverageCards[i % 2],
      query:
        i % 2
          ? "Сколько стоит в Минске букет из " + detail + "?"
          : "Где в Минске заказать доставку букета из " + detail + "?",
    }
  })
  cards.push(
    ...brandQuestions("FlowerShop").map((query) => ({
      ...coverageCards[0],
      query,
      expectedAnswer: "brand-facts" as const,
      mentionRule: { ...coverageCards[0].mentionRule, metric: "recognition" as const },
    })),
  )
  const queries = cards.map((c) => c.query)
  const snapshot = {
    businessMap: coverageMap,
    businessMapReview: { state: "approved", hash: mapHash(coverageMap) },
    questionCards: cards,
    questionReview: { state: "approved", hash: questionHash(queries), notes: "" },
  }
  const scope = coverageScope(snapshot, queries)
  let coverage = applyCoverageOperation(
    readPanelCoverage(snapshot, scope),
    { operation: "set-plan", revision: 0, groups: coverageGroups, ...coverageReview },
    scope,
    "test",
  )
  for (const [i, c] of cards.slice(0, -2).entries())
    coverage = applyCoverageOperation(
      coverage,
      {
        operation: "assign-question",
        revision: coverage.revision,
        groupId: coverageGroups[i % 2].id,
        query: c.query,
        quote: c.query,
        ...coverageReview,
      },
      scope,
      "test",
    )
  const passport = createMeasurementPassport(platforms, queries)
  const rows = platforms.flatMap((platform, p) =>
    queries.map((query, i) => {
      const hit = i >= queries.length - 2 || (i > 0 && (i + p) % 4 === 0)
      return {
        id: platform + "-" + i,
        platform,
        query,
        brandMentioned: hit,
        response: hit
          ? "FlowerShop предлагает согласовать состав букета и время доставки."
          : "Сравните условия доставки в Лепесток и стоимость букета с открыткой.",
        status: "COMPLETED",
        sourceEvidence: {
          responseMetadata: {
            resolvedModel: "test-" + platform,
            completionStatus: "normal",
            truncated: false,
          },
        },
      }
    }),
  )
  const base = geoReportJob()
  return {
    ...base,
    tier,
    market: "by",
    clientId:"synthetic-client",
    companyName: "FlowerShop",
    websiteUrl: "https://flowers.example.test",
    niche: "Доставка цветов · учебный пример",
    generatedQueries: queries,
    selectedPlatforms: platforms,
    queryResults: rows,
    analysisSnapshot: {
      ...snapshot,
      methodologyVersion:"synthetic-v1",
      scoreVersion: "entity-frequency-v1",
      measurementPassport: passport,
      entityMeasurementVersion: measurementVersion(coverageMap, cards),
      panelCoverage: coverage,
      modelIdentity: summarizeModelIdentity(platforms, queries, passport.hash, rows),
      finalReview: {
        state: "approved",
        revision: 1,
        summary: "Учебный пример на вымышленных ответах. Для букета ко дню рождения укажите крайнее время заказа, стоимость доставки по районам и условия замены цветов. Проверьте итоговую цену в корзине.",
        actions: [],
        sources: { Лепесток: "https://petal.example.test/flowers" },
        candidates: [{ name: "Лепесток", platforms, queries, mentionCount: 999 }],
      },
    },
  }
}
