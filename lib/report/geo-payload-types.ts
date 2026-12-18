import type { publicAspectMetrics } from "../analysis/aspect-publication"
import type { competitiveGapReportContext } from "../competitive-gaps/service"
import type { AddressedGeoRecommendations } from "../analysis/geo-recommendations"
import type { PanelCoverageSummaryData } from "../analysis/panel-coverage"
import type { EntityMeasurement } from "../analysis/entity-visibility"
export interface GeoMetric {
  numerator: number
  denominator: number
  value: number | null
  unit: "percent"
  state: "measured" | "partial" | "not_measured" | "historical"
}
export interface GeoReportPayload {
  version: "geo-report-v1"
  projectionVersion: "geo-display-v2"
  semanticPolicy: {version:"geo-semantic-availability-v1";legacy:"not_measured";validatedEvidence:"separate-contracts"}
  fingerprint: string
  methodology: string | null
  scoreVersion: string | null
  state: "measured" | "partial" | "historical"
  completedAt: string | null
  passportHash: string | null
  discovery: {mention:GeoMetric;coverage:GeoMetric;answerIds:string[]}
  recognition: {mention:GeoMetric;coverage:GeoMetric;answerIds:string[]}
  platforms: {platform:string;discovery:GeoMetric;coverage:GeoMetric;recognition:GeoMetric}[]
  evidence: {aspectSentiment:ReturnType<typeof publicAspectMetrics>|null;citation:unknown;recommendation:unknown;entitySoV:unknown;modelIdentity:unknown;facts:unknown;renderedContent:unknown;competitiveGaps:ReturnType<typeof competitiveGapReportContext>|null}
  addressedRecommendations: AddressedGeoRecommendations
  questionCoverage: PanelCoverageSummaryData
  entities: EntityMeasurement[]
  warnings: string[]
}
export function formatGeoMetric(metric: GeoMetric): string {
  return metric.value === null ? `N/A (${metric.numerator}/${metric.denominator})` : `${metric.value}% (${metric.numerator}/${metric.denominator})`
}
