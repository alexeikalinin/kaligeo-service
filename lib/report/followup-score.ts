import { sameMeasurementScope, type SeriesJob } from "../analysis/measurement-series"
import { measurementOrigin } from "../analysis/measurement-compatibility"
import { canonicalReportMetrics, type GeoReportInput } from "./geo-payload"
type Job=SeriesJob & GeoReportInput
/** A delivery email must use the same scope/model/panel gate as the report itself. */
export function followupBaselineScore(current:Job,baseline:Job):number|null{
 if(!sameMeasurementScope(current,baseline)||measurementOrigin(current.id,current.analysisSnapshot)===measurementOrigin(baseline.id,baseline.analysisSnapshot))return null
 return canonicalReportMetrics(baseline).projection?.overallScore??null
}
