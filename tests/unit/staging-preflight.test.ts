import { expect, it } from "vitest"
import { stagingTarget, stagingSchemaSummary } from "@/scripts/quality/staging-preflight.mjs"
it("requires an explicit staging target, matches hostname and rejects the same production connection",()=>{
 expect(()=>stagingTarget({DATABASE_URL:"postgresql://prod:secret@prod.test/db"})).toThrow("Explicit staging")
 const env={GEO_STAGING_DATABASE_URL:"postgresql://staging:secret@stage.test/db",GEO_STAGING_EXPECTED_HOST:"stage.test"}
 expect(stagingTarget(env).hostname).toBe("stage.test")
 expect(()=>stagingTarget({...env,GEO_STAGING_EXPECTED_HOST:"other.test"})).toThrow("does not match")
 expect(()=>stagingTarget({...env,DATABASE_URL:env.GEO_STAGING_DATABASE_URL})).toThrow("production")
 expect(()=>stagingTarget({...env,GEO_STAGING_DATABASE_URL:"https://stage.test/db"})).toThrow("does not match")
})
it("does not equate a schema check with flags, staging deployment or full external acceptance",()=>{
 const empty=stagingSchemaSummary([])
 expect(empty.schemaReady).toBe(false)
 expect(empty.missing).toContain("MeasurementObservation.runKey")
 expect(empty.gateComplete).toBe(false)
 expect(empty.flagsVerified).toBe(false)
 expect(empty.stagingDeploymentVerified).toBe(false)
})
it("does not mistake another database role, encoded name or explicit default port for staging isolation",()=>{
 const env={GEO_STAGING_DATABASE_URL:"postgresql://qa:qa-pass@shared.test:5432/%67eo",GEO_STAGING_EXPECTED_HOST:"shared.test",DATABASE_URL:"postgresql://app:prod-pass@shared.test/geo?sslmode=require"}
 expect(()=>stagingTarget(env)).toThrow("production database")
 expect(()=>stagingTarget({...env,DATABASE_URL:undefined,DIRECT_URL:"postgresql://direct:other-pass@shared.test/geo"})).toThrow("production database")
 expect(()=>stagingTarget({...env,DATABASE_URL:undefined,TRIGGER_PROD_DATABASE_URL:"postgresql://worker:worker-pass@shared.test:5432/geo"})).toThrow("production database")
 expect(stagingTarget({...env,GEO_STAGING_DATABASE_URL:"postgresql://qa:qa-pass@shared.test/geo_staging"}).pathname).toBe("/geo_staging")
})

it("requires actual compatible column types/nullability and validated cascade identity keys",async()=>{
 const {stagingRequiredColumns}=await import("@/scripts/quality/staging-preflight.mjs")
 const rows=Object.entries(stagingRequiredColumns).flatMap(([table_name,columns])=>Object.entries(columns).map(([column_name,[data_type,nullable]])=>({table_name,column_name,data_type,is_nullable:nullable?"YES":"NO"})))
 const keys=[
  ...["MeasurementObservation","MeasurementAttempt","ImplementationJournal"].map(table_name=>({table_name,kind:"p",columns:[table_name==="ImplementationJournal"?"jobId":"id"],validated:true,deferrable:false})),
  ...[{table_name:"MeasurementObservation",column:"jobId",target_table:"AuditJob"},{table_name:"MeasurementAttempt",column:"observationId",target_table:"MeasurementObservation"},{table_name:"ImplementationJournal",column:"jobId",target_table:"AuditJob"}].map(({table_name,column,target_table})=>({table_name,kind:"f",columns:[column],validated:true,deferrable:false,target_schema:"public",target_table,target_columns:["id"],delete_action:"c"})),
 ]
 expect(stagingSchemaSummary(rows,keys)).toMatchObject({schemaReady:true,gateComplete:false,checkConstraintsVerified:false})
 expect(stagingSchemaSummary(rows).schemaReady).toBe(false)
 for(const field of [{data_type:"text"},{is_nullable:"YES"}]){
  const changed=rows.map(row=>row.table_name==="MeasurementObservation"&&row.column_name==="trial"?{...row,...field}:row)
  expect(stagingSchemaSummary(changed,keys).incompatible).toContain("MeasurementObservation.trial")
 }
 for(const change of [{validated:false},{deferrable:true},{delete_action:"a"},{target_schema:"other"},{target_table:"OtherJob"},{target_columns:["otherId"]}]){
  const changed=keys.map(key=>key.kind==="f"&&key.table_name==="MeasurementObservation"?{...key,...change}:key)
  expect(stagingSchemaSummary(rows,changed).schemaReady).toBe(false)
 }
 expect(stagingSchemaSummary(rows,keys.map(key=>key.table_name==="MeasurementObservation"&&key.kind==="p"?{...key,columns:["jobId"]}:key)).schemaReady).toBe(false)
})
