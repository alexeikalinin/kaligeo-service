import { classifyRecommendation, type RecommendationLabel } from "./recommendation-evidence"
export interface RecommendationCase {id:string;text:string;names:string[];label:RecommendationLabel;rank:number|null}
/** Seed regression examples must never unlock a production quality gate. */
export function evaluateRecommendations(cases:RecommendationCase[],annotationSource:"synthetic_seed"|"human_independent"){
 const labels:RecommendationLabel[]=["absent","recommended","not_recommended","mentioned","unknown"]
 const predictions=cases.map(c=>({...c,prediction:classifyRecommendation(c.text,c.names)}))
 const classes=labels.map(label=>{
  const support=cases.filter(c=>c.label===label).length
  const tp=predictions.filter(c=>c.label===label&&c.prediction.label===label).length
  const predicted=predictions.filter(c=>c.prediction.label===label).length
  const precision=predicted?tp/predicted:null,recall=support?tp/support:null
  return {label,support,predicted,precision,recall,f1:precision!==null&&recall!==null&&precision+recall>0?2*precision*recall/(precision+recall):support?0:null}
 })
 const macroF1=classes.every(c=>c.f1!==null)?classes.reduce((sum,c)=>sum+c.f1!,0)/classes.length:null
 const recommendation=classes.find(c=>c.label==="recommended")!
 const eligible=annotationSource==="human_independent"&&cases.length>=300&&new Set(cases.map(c=>c.id)).size===cases.length&&classes.every(c=>c.support>=10)
 return {annotationSource,size:cases.length,classes,macroF1,
  rankAccuracy:cases.filter(c=>c.rank!==null).length?predictions.filter(c=>c.rank!==null&&c.rank===c.prediction.rank).length/cases.filter(c=>c.rank!==null).length:null,
  gatePassed:eligible&&recommendation.precision!==null&&recommendation.precision>=0.95&&macroF1!==null&&macroF1>=0.9,
  errors:predictions.filter(c=>c.prediction.label!==c.label||c.prediction.rank!==c.rank).map(c=>({id:c.id,expected:c.label,actual:c.prediction.label,expectedRank:c.rank,actualRank:c.prediction.rank}))}
}
