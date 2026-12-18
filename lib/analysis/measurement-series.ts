import { readMeasurementPassport } from "./measurement-passport"
import { compatibleMeasurements, measurementOrigin } from "./measurement-compatibility"
export interface SeriesJob {id:string;clientId:string|null;clientEmail:string;websiteUrl:string;market:string;generatedQueries:unknown;selectedPlatforms:string[];analysisSnapshot:unknown;completedAt:Date|null;report?:{overallScore:number}|null}
export function sameMeasurementScope(a:SeriesJob,b:SeriesJob){return !!readMeasurementPassport(a.analysisSnapshot)&&!!readMeasurementPassport(b.analysisSnapshot)&&a.clientId===b.clientId&&a.clientEmail===b.clientEmail&&a.websiteUrl===b.websiteUrl&&a.market===b.market&&compatibleMeasurements(a,b)}
export function comparableSeries(reference:SeriesJob,jobs:SeriesJob[]){
 const unique=new Map<string,SeriesJob>()
 const known=new Map([...jobs,reference].map(j=>[j.id,j]))
 function origin(job:SeriesJob){
  const visited=new Set<string>();let current=job
  while(true){
   if(visited.has(current.id))return null
   visited.add(current.id)
   const id=measurementOrigin(current.id,current.analysisSnapshot)
   if(id===current.id)return id
   // A missing intermediate may itself copy another observation already in
   // this series. Its unseen ancestry cannot establish independence.
   if(!known.has(id))return null
   current=known.get(id)!
  }
 }
 for(const job of [...jobs].sort((a,b)=>(a.completedAt?.getTime()??0)-(b.completedAt?.getTime()??0))){
  if(!sameMeasurementScope(reference,job)||!job.completedAt||!job.report||!Number.isFinite(job.report.overallScore))continue
  const source=origin(job)
  if(source&&!unique.has(source))unique.set(source,job)
 }
 return [...unique.values()]
}
/** Three independent compatible audits; the last repeats the drop at least 24h later. */
export function confirmedDrop(latest:SeriesJob,candidates:SeriesJob[],threshold=10){
 const series=comparableSeries(latest,[...candidates,latest])
 const index=series.findIndex(j=>j.id===latest.id)
 if(index<2)return null
 const [baseline,first,confirmation]=series.slice(index-2,index+1)
 if(confirmation.completedAt!.getTime()-first.completedAt!.getTime()<86400000)return null
 if(!baseline.report||!first.report||!confirmation.report)return null
 const delta=confirmation.report.overallScore-baseline.report.overallScore
 return first.report.overallScore-baseline.report.overallScore<=-threshold&&delta<=-threshold?{baseline,first,confirmation,delta}:null
}
