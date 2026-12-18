import { pathToFileURL } from "node:url"

/** Explicit candidate only: never falls back to DATABASE_URL or local dotenv files. */
export function stagingTarget(env){
 if(!env.GEO_STAGING_DATABASE_URL||!env.GEO_STAGING_EXPECTED_HOST)throw Error("Explicit staging URL and expected hostname required")
 const target=new URL(env.GEO_STAGING_DATABASE_URL)
 if(!["postgres:","postgresql:"].includes(target.protocol)||!target.hostname||target.hostname!==env.GEO_STAGING_EXPECTED_HOST.trim().toLowerCase()||!target.pathname.slice(1))throw Error("Staging target does not match declared hostname/database")
 for(const raw of [env.DATABASE_URL,env.DIRECT_URL,env.TRIGGER_PROD_DATABASE_URL].filter(Boolean)){
  const production=new URL(raw)
  // A different role/password or an explicit default port does not create a separate database.
  if(target.hostname===production.hostname&&(target.port||"5432")===(production.port||"5432")&&decodeURIComponent(target.pathname)===decodeURIComponent(production.pathname))throw Error("Staging target matches a configured production database")
 }
 return target
}
export const stagingRequiredColumns={
 MeasurementObservation:{id:["text",false],jobId:["text",false],platform:["text",false],query:["text",false],runKey:["text",false],trial:["integer",false],contract:["jsonb",false],status:["text",false],response:["text",true],sourceEvidence:["jsonb",true],observedAt:["timestamp without time zone",true],leaseToken:["text",true],leaseExpiresAt:["timestamp without time zone",true],createdAt:["timestamp without time zone",false]},
 MeasurementAttempt:{id:["text",false],observationId:["text",false],status:["text",false],errorCode:["text",true],startedAt:["timestamp without time zone",false],finishedAt:["timestamp without time zone",true]},
 ImplementationJournal:{jobId:["text",false],data:["jsonb",false],updatedAt:["timestamp without time zone",false]}
}
const requiredKeys=[
 {table:"MeasurementObservation",kind:"p",columns:["id"]},
 {table:"MeasurementAttempt",kind:"p",columns:["id"]},
 {table:"ImplementationJournal",kind:"p",columns:["jobId"]},
 {table:"MeasurementObservation",kind:"f",columns:["jobId"],target:"AuditJob",targetColumns:["id"]},
 {table:"MeasurementAttempt",kind:"f",columns:["observationId"],target:"MeasurementObservation",targetColumns:["id"]},
 {table:"ImplementationJournal",kind:"f",columns:["jobId"],target:"AuditJob",targetColumns:["id"]},
]
export function stagingSchemaSummary(rows,keys=[]){
 const missing=Object.entries(stagingRequiredColumns).flatMap(([table,columns])=>Object.keys(columns).filter(column=>!rows.some(row=>row.table_name===table&&row.column_name===column)).map(column=>`${table}.${column}`))
 const incompatible=Object.entries(stagingRequiredColumns).flatMap(([table,columns])=>Object.entries(columns).flatMap(([column,[type,nullable]])=>{
  const row=rows.find(row=>row.table_name===table&&row.column_name===column)
  return row&&(row.data_type!==type||row.is_nullable!==(nullable?"YES":"NO"))?[`${table}.${column}`]:[]
 }))
 const missingKeys=requiredKeys.filter(wanted=>!keys.some(key=>key.table_name===wanted.table&&key.kind===wanted.kind&&key.validated===true&&key.deferrable===false&&JSON.stringify(key.columns)===JSON.stringify(wanted.columns)&&(wanted.kind!=="f"||key.target_schema==="public"&&key.target_table===wanted.target&&key.delete_action==="c"&&JSON.stringify(key.target_columns)===JSON.stringify(wanted.targetColumns)))).map(key=>`${key.table}:${key.kind}:${key.columns.join(",")}`)
 return {schemaReady:missing.length===0&&incompatible.length===0&&missingKeys.length===0,missing,incompatible,missingKeys,checkConstraintsVerified:false,stagingDeploymentVerified:false,flagsVerified:false,gateComplete:false}
}
export async function runStagingPreflight(env=process.env){
 stagingTarget(env)
 const {Client}=await import("pg")
 const client=new Client({connectionString:env.GEO_STAGING_DATABASE_URL,application_name:"kaligeo-staging-preflight-readonly",options:"-c default_transaction_read_only=on",connectionTimeoutMillis:5000,statement_timeout:5000})
 try{
  await client.connect()
  const readOnly=await client.query("SHOW default_transaction_read_only")
  if(readOnly.rows[0]?.default_transaction_read_only!=="on")throw Error("Read-only session required")
  const result=await client.query("SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=ANY($1::text[])",[Object.keys(stagingRequiredColumns)])
  const keys=await client.query(`SELECT t.relname AS table_name,c.contype AS kind,c.convalidated AS validated,c.condeferrable AS deferrable,c.confdeltype AS delete_action,
   ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(num,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num ORDER BY k.ord) AS columns,
   n2.nspname AS target_schema,t2.relname AS target_table,
   ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(num,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num ORDER BY k.ord) AS target_columns
   FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
   LEFT JOIN pg_class t2 ON t2.oid=c.confrelid LEFT JOIN pg_namespace n2 ON n2.oid=t2.relnamespace
   WHERE n.nspname='public' AND t.relname=ANY($1::text[]) AND c.contype IN ('p','f')`,[Object.keys(stagingRequiredColumns)])
  return stagingSchemaSummary(result.rows,keys.rows)
 }finally{await client.end()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const summary=await runStagingPreflight();process.stdout.write(JSON.stringify(summary,null,2)+"\n");if(!summary.schemaReady)process.exitCode=1}
 catch{process.stderr.write("Staging preflight failed. Verify explicit target, access and schema; no migrations or flags were changed.\n");process.exitCode=1}
}
