import { expect, it } from "vitest"
import { spawnSync } from "node:child_process"
for(const target of [undefined,"postgresql://geo_test:local_test_only@remote.invalid:5432/kaligeo_geo_test","postgresql://geo_test:local_test_only@127.0.0.1:5432/production"]){
 it(`does not fall back to application DB or accept unsafe QA target ${target?"URL":"missing"}`,()=>{
  const env:NodeJS.ProcessEnv={...process.env,DATABASE_URL:"postgresql://must-not-connect.invalid/production"}
  delete env.GEO_TEST_DATABASE_URL
  if(target)env.GEO_TEST_DATABASE_URL=target
  const r=spawnSync(process.execPath,["scripts/quality/test-postgres-journal.mjs"],{env,encoding:"utf8"})
  expect(r.status).not.toBe(0)
  expect(r.stderr).toMatch(/required|allowed/)
  expect(r.stdout).not.toContain("RUN")
 })
}
