import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
const raw=process.env.GEO_TEST_DATABASE_URL
if(!raw)throw new Error("GEO_TEST_DATABASE_URL is required; DATABASE_URL is never used as fallback")
const url=new URL(raw)
if(url.protocol!=="postgresql:"||url.hostname!=="127.0.0.1"||url.username!=="geo_test"||url.password!=="local_test_only"||url.pathname!=="/kaligeo_geo_test"||!url.port||url.search)throw new Error("Only dedicated loopback QA PostgreSQL is allowed")
const dir=mkdtempSync(join(tmpdir(),"kaligeo-geo-pg-"))
try{
 const env={...process.env,DATABASE_URL:raw,DIRECT_URL:raw,GEO_TEST_SCHEMA_FILE:join(dir,"schema.sql")}
 const generated=spawnSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script","--config","scripts/quality/prisma-qa.config.ts"],{env,encoding:"utf8"})
 if(generated.status!==0)throw new Error("QA schema generation failed: "+generated.stderr)
 if(!generated.stdout.includes('CREATE TABLE "AuditJob"'))throw new Error("QA schema diff was not generated")
 writeFileSync(env.GEO_TEST_SCHEMA_FILE,generated.stdout)
 // The journal suite creates the empty schema and exercises migrations before the other suites.
 for (const filter of [["tests/postgres/measurement-journal.pg.ts"],["--exclude","tests/postgres/measurement-journal.pg.ts"]]) {
   const result=spawnSync(process.execPath,["node_modules/vitest/vitest.mjs","run","--config","vitest.postgres.config.ts",...filter],{env,stdio:"inherit"})
   if(result.status!==0){process.exitCode=result.status??1;break}
 }
}finally{rmSync(dir,{recursive:true,force:true})}
