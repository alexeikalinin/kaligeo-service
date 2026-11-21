import { readModelIdentity, sameReportedModels } from "./model-identity"
import { readMeasurementPassport } from "./measurement-passport"
interface Measurement {generatedQueries:unknown;selectedPlatforms:string[];analysisSnapshot:unknown}
export function compatibleMeasurements(a:Measurement,b:Measurement){
 const x=a.analysisSnapshot as {entityMeasurementVersion?:string;methodologyVersion?:string}|null,y=b.analysisSnapshot as typeof x
 const p=readMeasurementPassport(a.analysisSnapshot),q=readMeasurementPassport(b.analysisSnapshot)
 if(!p||!q||p.hash!==q.hash||!Array.isArray(a.generatedQueries)||!Array.isArray(b.generatedQueries)||a.generatedQueries.some(v=>typeof v!=="string")||b.generatedQueries.some(v=>typeof v!=="string"))return false
 if(!sameReportedModels(readModelIdentity(a.analysisSnapshot,p.hash,a.selectedPlatforms,a.generatedQueries),readModelIdentity(b.analysisSnapshot,q.hash,b.selectedPlatforms,b.generatedQueries)))return false
 return !!x?.entityMeasurementVersion&&x.entityMeasurementVersion===y?.entityMeasurementVersion&&!!x.methodologyVersion&&x.methodologyVersion===y.methodologyVersion&&JSON.stringify(a.generatedQueries)===JSON.stringify(b.generatedQueries)&&[...a.selectedPlatforms].sort().join() === [...b.selectedPlatforms].sort().join()
}
export function measurementOrigin(id:string,snapshot:unknown){return (snapshot as {baselineSourceJobId?:string}|null)?.baselineSourceJobId??id}

/** SoV has its own contract; changing competitors must not invalidate mention-rate history. */
export function compatibleEntitySoV(a:Measurement,b:Measurement){
 if(!compatibleMeasurements(a,b))return false
 type Snapshot={entitySoV?:{version?:string;panelHash?:string}}
 const x=a.analysisSnapshot as Snapshot|null,y=b.analysisSnapshot as Snapshot|null
 return x?.entitySoV?.version==="entity-sov-v1"&&y?.entitySoV?.version==="entity-sov-v1"&&!!x.entitySoV.panelHash&&x.entitySoV.panelHash===y.entitySoV.panelHash
}
