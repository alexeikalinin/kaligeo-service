import {afterEach,it,expect,vi} from 'vitest'
import {geoReportJob} from '@/tests/fixtures/geo-report'
import {buildGeoReportPayload,geoPayloadNotes} from '@/lib/report/geo-payload'
afterEach(()=>vi.unstubAllEnvs())
it('keeps public aspect output off by default and invalidates fingerprint when enabled',()=>{
 const base=geoReportJob(),job={...base,analysisSnapshot:{...base.analysisSnapshot,aspectSentiment:{admitted:true,value:100,privateQuote:'PRIVATE_ASPECT_QUOTE'}}}
 vi.stubEnv('ASPECT_SENTIMENT_ENABLED','false')
 const disabled=buildGeoReportPayload(job)
 expect(disabled.evidence.aspectSentiment).toBeNull()
 vi.stubEnv('ASPECT_SENTIMENT_ENABLED','true')
 const enabled=buildGeoReportPayload(job)
 expect(enabled.evidence.aspectSentiment).toMatchObject({version:'aspect-publication-v1',state:'unavailable',groups:[]})
 expect(enabled.fingerprint).not.toBe(disabled.fingerprint)
 expect(buildGeoReportPayload(job).fingerprint).toBe(enabled.fingerprint)
 expect(JSON.stringify(enabled)).not.toContain('PRIVATE_ASPECT_QUOTE')
 expect(geoPayloadNotes(enabled).join(' ')).toContain('Тональность по аспектам: N/A')
})
it('does not turn archived snapshots into current aspect measurements when the flag is enabled',()=>{
 vi.stubEnv('ASPECT_SENTIMENT_ENABLED','true')
 const job=geoReportJob(),payload=buildGeoReportPayload({...job,analysisSnapshot:{aspectSentiment:{admitted:true,value:100}}})
 expect(payload.state).toBe('historical');expect(payload.evidence.aspectSentiment).toBeNull()
})

it('binds completion eligibility to report fingerprints rather than reusing a delivering artifact',()=>{
 vi.stubEnv('ASPECT_SENTIMENT_ENABLED','true')
 const job=geoReportJob()
 expect(buildGeoReportPayload({...job,status:'DELIVERING'}).fingerprint).not.toBe(buildGeoReportPayload({...job,status:'COMPLETED'}).fingerprint)
})
