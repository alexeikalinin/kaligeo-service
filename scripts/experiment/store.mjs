import pg from 'pg'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const slot=process.argv[2]
const data=JSON.parse(execFileSync('python3',['scripts/experiment/snapshot.py',slot],{encoding:'utf8'}))
if (new Date(data.measured+'T21:30:00+03:00') < new Date(slot+'T21:30:00+03:00') || Date.now()<Date.parse(slot+'T21:30:00+03:00')) throw Error('Invalid date')
const u=new URL(process.env.DIRECT_URL)
if(process.env.EXPERIMENT_TUNNEL==='1'){u.hostname='127.0.0.1';u.port='16543'}
const db=new pg.Client({connectionString:u.href,connectionTimeoutMillis:10000})
await db.connect()
try {
 await db.query('BEGIN')
 if(slot==='2026-12-23') await db.query(readFileSync('scripts/experiment/setup.sql','utf8'))
 const result=await db.query(`INSERT INTO "KaliGeoExperiment" (slot,summary) VALUES ($1,$2::jsonb)
 ON CONFLICT(slot) DO UPDATE SET summary=EXCLUDED.summary
 WHERE ("KaliGeoExperiment".summary->>'total')::int < (EXCLUDED.summary->>'total')::int
 OR (NOT ("KaliGeoExperiment".summary ? 'citationPages')
     AND "KaliGeoExperiment".summary = (EXCLUDED.summary - 'citationPages'))`,[slot,data])
 const {rows}=await db.query('SELECT slot, summary FROM "KaliGeoExperiment" WHERE slot=$1',[slot])
 if(!rows.length || !rows[0].summary.citationPages || rows[0].summary.matched!==data.matched || rows[0].summary.mentions!==data.mentions) throw Error('Existing result differs')
 await db.query('COMMIT')
 console.log({written:result.rowCount,slot,matched:data.matched,mentions:data.mentions})
} finally {await db.end()}
