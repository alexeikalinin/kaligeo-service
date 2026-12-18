import {expect,it} from 'vitest'
import {stagingFlags,stagingRuntimePolicy} from '@/scripts/quality/staging-runtime-policy.mjs'
const base=()=>({GEO_DEPLOYMENT_ENV:'staging',VERCEL_ENV:'preview',DATABASE_URL:'postgresql://qa:secret@stage.test/geo_staging',DIRECT_URL:'postgresql://qa:secret@stage.test/geo_staging',ADMIN_SESSION_TOKEN:'a'.repeat(48),CLIENT_SESSION_SECRET:'b'.repeat(48),INTERNAL_SECRET:'c'.repeat(48),...Object.fromEntries(stagingFlags.map(flag=>[flag,'false']))})
const check=(runtime:Record<string,string>,production={DATABASE_URL:'postgresql://app:prod@production.test/geo'},options={})=>stagingRuntimePolicy(runtime,production,{expectedHost:'stage.test',...options})
it('admits only an explicit inert runtime configuration, never deployed flags or the external gate',()=>{
 expect(check(base())).toMatchObject({configurationReady:true,integrationsDisabled:true,enabledFlags:[],schemaReady:false,deployedEnvironmentVerified:false,flagsVerified:false,gateComplete:false})
 expect(stagingRuntimePolicy(base(),{})).toMatchObject({configurationReady:false})
})
it('rejects production declarations, active external integrations and reused authentication secrets without leaking values',()=>{
 for(const change of [{GEO_DEPLOYMENT_ENV:'production'},{VERCEL_ENV:'production'},{OPENAI_API_KEY:'secret-model-key'},{TRIGGER_SECRET_KEY:'tr_prod_secret'},{RESEND_API_KEY:'re_secret'},{BLOB_READ_WRITE_TOKEN:'blob-secret'},{ALFABANK_PASS:'bank-secret'},{YOOKASSA_SECRET_KEY:'payment-secret'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'},{UPSTASH_REDIS_REST_TOKEN:'redis-secret'}]){
  const result=check({...base(),...change});expect(result.configurationReady).toBe(false)
  for(const value of Object.values(change))if(value.includes('secret'))expect(JSON.stringify(result)).not.toContain(value)
 }
 const reused=base();expect(check(reused,{DATABASE_URL:'postgresql://app:prod@production.test/geo',ADMIN_SESSION_TOKEN:reused.ADMIN_SESSION_TOKEN}).configurationReady).toBe(false)
 expect(check({...base(),CLIENT_SESSION_SECRET:'a'.repeat(48)}).configurationReady).toBe(false)
 expect(check({...base(),ADMIN_SESSION_TOKEN:'[SENSITIVE]'}).configurationReady).toBe(false)
})
it('rejects a production database even under another role and rejects URL host overrides',()=>{
 const production={DATABASE_URL:'postgresql://app:prod@stage.test/geo_staging'}
 expect(check(base(),production).configurationReady).toBe(false)
 expect(check({...base(),DATABASE_URL:base().DATABASE_URL+'?host=production.test'}).configurationReady).toBe(false)
 expect(check({...base(),DIRECT_URL:'postgresql://qa:secret@other.test/geo_staging'}).configurationReady).toBe(false)
 expect(check({...base(),DIRECT_URL:'postgresql://qa:secret@stage.test/another_db'}).configurationReady).toBe(false)
})
it('requires explicit flag values, schema acceptance before enabling and the search-journal dependency',()=>{
 expect(check({...base(),FACTUAL_AUDIT_ENABLED:''}).configurationReady).toBe(false)
 expect(check({...base(),MEASUREMENT_JOURNAL_ENABLED:'true'}).configurationReady).toBe(false)
 expect(check({...base(),MEASUREMENT_JOURNAL_ENABLED:'true'},{DATABASE_URL:'postgresql://app:prod@production.test/geo'},{schemaReady:true})).toMatchObject({configurationReady:true,flagsVerified:false,gateComplete:false})
 expect(check({...base(),SEARCH_PILOT_ENABLED:'true'},{DATABASE_URL:'postgresql://app:prod@production.test/geo'},{schemaReady:true}).configurationReady).toBe(false)
 expect(check({...base(),MEASUREMENT_JOURNAL_ENABLED:'true',SEARCH_PILOT_ENABLED:'true'},{DATABASE_URL:'postgresql://app:prod@production.test/geo'},{schemaReady:true}).configurationReady).toBe(true)
})
