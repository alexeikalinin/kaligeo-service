import {calculateCitationMetrics} from '../analysis/citation-metrics'
import {currentAnswerObservations} from '../analysis/current-observations'
import type {GeoReportInput} from './geo-payload'
import {recommendationReadContext} from './recommendation-context'

export const CURRENT_CITATION_POLICY_VERSION='current-native-citations-v1'
/** Native citations bind to current answer bytes and approved discovery scope.
 * Default answer provenance is sufficient; an optional attempt journal is not required.
 */
export function currentCitationMetrics(job:GeoReportInput){
 const context=recommendationReadContext(job)
 if(!context||!job.id||!job.websiteUrl)return null
 const cards=context.cards.filter(card=>card.decision==='accept'&&card.mentionRule.metric!=='recognition')
 const panel=context.platforms.flatMap(platform=>cards.map(card=>({platform,query:card.query})))
 const observations=currentAnswerObservations(job.id,context.rows,context.platforms,cards.map(card=>card.query),job.analysisSnapshot)
 return calculateCitationMetrics(panel,observations,job.websiteUrl)
}
