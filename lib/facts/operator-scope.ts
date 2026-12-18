import { assertReviewableMap, mapHash, validateBusinessMap } from "../questions/business-map"

/** Admin-only UI eligibility; the facts API still enforces every write independently. */
export function factualOperatorScope(job:{status:string;analysisSnapshot:unknown},enabled:boolean){
  const unavailable=(reason:string)=>({available:false as const,reason,entities:[] as {id:string;name:string}[]})
  if(!enabled)return unavailable("Проверка фактов не включена")
  if(job.status!=="COMPLETED")return unavailable("Проверка фактов доступна после завершения аудита")
  try{
    const snapshot=job.analysisSnapshot as {businessMap?:unknown;businessMapReview?:{state?:string;hash?:string}}|null
    const map=validateBusinessMap(snapshot?.businessMap)
    assertReviewableMap(map)
    if(snapshot?.businessMapReview?.state!=="approved"||snapshot.businessMapReview.hash!==mapHash(map))return unavailable("Требуется актуальное утверждение карты бизнеса")
    const ids=new Set(map.scope.map(item=>item.entityId))
    return {available:true as const,entities:map.entities.filter(entity=>ids.has(entity.id)&&entity.confidence==="supported").map(entity=>({id:entity.id,name:entity.name}))}
  }catch{return unavailable("Карта бизнеса не прошла проверку для фактического аудита")}
}
