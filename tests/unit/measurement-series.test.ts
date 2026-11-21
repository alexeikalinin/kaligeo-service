import { measuredSnapshot } from "@/tests/fixtures/measured-snapshot"
import { expect, it } from "vitest"
import { comparableSeries, confirmedDrop } from "@/lib/analysis/measurement-series"
const job=(id:string,score:number,day:number)=>({id,clientId:"c",clientEmail:"e",websiteUrl:"https://a.test",market:"ru",generatedQueries:["q"],selectedPlatforms:["CHATGPT"],analysisSnapshot:{entityMeasurementVersion:"e",methodologyVersion:"m",...measuredSnapshot()},completedAt:new Date(Date.UTC(2026,10,day)),report:{overallScore:score}})
it("preserves real zero scores and excludes other sites, markets and methodologies",()=>{
 const ref=job("a",0,20)
 const series=comparableSeries(ref,[job("b",20,18),ref,{...job("c",50,19),websiteUrl:"https://other.test"},{...job("d",40,19),market:"by"},{...job("x",30,19),analysisSnapshot:{entityMeasurementVersion:"different",methodologyVersion:"m"}}])
 expect(series.map(j=>j.report!.overallScore)).toEqual([20,0])
})
it("does not let copied baselines count as independent confirmations",()=>{
 const a=job("a",40,18),b=job("b",10,19),c={...job("c",10,20),analysisSnapshot:{...b.analysisSnapshot,baselineSourceJobId:"b"}}
 expect(confirmedDrop(c,[a,b])).toBeNull()
})
it("requires three compatible audits and a day between drop and confirmation",()=>{
 const a=job("a",40,18),b=job("b",10,19),c=job("c",0,20)
 expect(confirmedDrop(c,[a,b])?.delta).toBe(-40)
 expect(confirmedDrop(c,[a])).toBeNull()
 expect(confirmedDrop({...c,completedAt:new Date(b.completedAt.getTime()+3600000)},[a,b])).toBeNull()
 expect(confirmedDrop(job("c",35,20),[a,b])).toBeNull()
})
it("deduplicates historical chains of baseline copies rather than counting a third copy as confirmation",()=>{
 const a=job("a",40,17),b={...job("b",40,18),analysisSnapshot:{...a.analysisSnapshot,baselineSourceJobId:"a"}},c={...job("c",40,19),analysisSnapshot:{...a.analysisSnapshot,baselineSourceJobId:"b"}}
 expect(comparableSeries(a,[a,b,c])).toHaveLength(1)
})
it("does not present historical measurements without saved modes as verified email dynamics",()=>{
 const a=job("a",0,18),b={...job("b",10,19),analysisSnapshot:{entityMeasurementVersion:"e",methodologyVersion:"m"}}
 expect(comparableSeries(a,[a,b])).toHaveLength(1)
})
