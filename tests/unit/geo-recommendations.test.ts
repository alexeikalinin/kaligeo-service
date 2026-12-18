import * as React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { buildAddressedGeoRecommendations } from "@/lib/analysis/geo-recommendations"
import { inspectTechnicalPage } from "@/lib/analysis/technical-page-audit"
import { GeoRecommendations } from "@/components/report/GeoRecommendations"
import { reportDelivery } from "@/lib/report/report-delivery"
import { geoReportJob } from "@/tests/fixtures/geo-report"
const url="https://brand.test/",checkedAt="2026-11-21T00:00:00.000Z"
function input(body='<meta name="robots" content="noindex"><script type="application/ld+json">{invalid}</script>'){
 const page=inspectTechnicalPage(url,{url,status:200,headers:{"content-type":"text/html"},body,redirects:[]},{status:200,body:"User-agent: *\nAllow: /"},checkedAt)
 return{websiteUrl:url,createdAt:"2026-11-20T00:00:00Z",analysisSnapshot:{technicalAudit:{version:"technical-site-v1",checkedAt,selected:1,discovered:1,omitted:0,pages:[page],limitations:[]}}}
}
afterEach(()=>vi.unstubAllGlobals())
it("creates URL/evidence/action/recheck/metric hypotheses only from observed failures and is stable across reads",()=>{
 const source=input(),result=buildAddressedGeoRecommendations(source)
 expect(result.state).toBe("observed")
 expect(result.recommendations.map(item=>item.findingId)).toEqual(["index-directives","json-ld"])
 for(const item of result.recommendations){expect(item.url).toBe(url);expect(item.observedAt).toBe(checkedAt);expect(item.evidence).toBeTruthy();expect(item.action).toBeTruthy();expect(item.verification.expected).toBeTruthy();expect(item.effect).toBe("hypothesis")}
 expect(buildAddressedGeoRecommendations(source)).toEqual(result)
 const job=geoReportJob(),delivery=reportDelivery({...job,...source,analysisSnapshot:{...job.analysisSnapshot,...source.analysisSnapshot}})
 expect(delivery.payload.addressedRecommendations.recommendations).toHaveLength(2)
 expect(delivery.notes.join(" ")).toContain("Доказательство:")
 expect(delivery.notes.join(" ")).toContain("Гипотеза".toLowerCase())
})
it("keeps missing, wrong-site, cross-origin redirects and stale snapshots unavailable",()=>{
 expect(buildAddressedGeoRecommendations({websiteUrl:url,analysisSnapshot:null}).state).toBe("not_measured")
 for(const mutate of [(value:ReturnType<typeof input>)=>{value.websiteUrl="https://other.test/"},(value:ReturnType<typeof input>)=>{value.analysisSnapshot.technicalAudit.pages[0].finalUrl="https://other.test/"},(value:ReturnType<typeof input>)=>{value.createdAt="2026-11-22T00:00:00Z"}]){
  const value=input();mutate(value);const result=buildAddressedGeoRecommendations(value)
  expect(result.state).toBe("stale");expect(result.recommendations).toEqual([])
 }
})
it("does not turn unknown fetches, inconsistent counters, or healthy syntax into recommendations",()=>{
 const failed=input();failed.analysisSnapshot.technicalAudit.pages[0]=inspectTechnicalPage(url,null,null,checkedAt)
 expect(buildAddressedGeoRecommendations(failed).recommendations).toEqual([])
 const malformed=input();malformed.analysisSnapshot.technicalAudit.selected=2
 expect(buildAddressedGeoRecommendations(malformed).state).toBe("partial")
 const healthy=buildAddressedGeoRecommendations(input('<script type="application/ld+json">{}</script>'))
 expect(healthy.recommendations).toEqual([])
 expect(healthy.notes.join(" ")).toContain("не доказывает")
})
it("escapes saved evidence and presents a measured action as a hypothesis, without guaranteed uplift",()=>{
 vi.stubGlobal("React",React)
 const result=buildAddressedGeoRecommendations(input('<meta name="robots" content="noindex"><script>alert(1)</script>'))
 result.recommendations[0].evidence+=" <script>unsafe</script>"
 const html=renderToStaticMarkup(React.createElement(GeoRecommendations,{summary:result}))
 expect(html).toContain("&lt;script&gt;unsafe&lt;/script&gt;")
 expect(html).not.toContain("<script>")
 expect(html).toContain("гипотеза")
 expect(html).toContain("Как проверить выполнение")
})
