#!/usr/bin/env node
// Offline frozen JSON materialization only. No dotenv, database, network or trust mutation.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const {buildAspectReviewBundle}=require(fileURLToPath(new URL('../../lib/quality/aspect-review-bundle.ts',import.meta.url)))
const read=path=>{if(statSync(path).size>16000000)throw Error('Oversized review input');return JSON.parse(readFileSync(path,'utf8'))}
try{
 const [plan,corpus,first,second,output,adjudication,...extra]=process.argv.slice(2)
 if(!plan||!corpus||!first||!second||!output||extra.length)throw Error('Invalid arguments')
 const result=buildAspectReviewBundle(read(corpus),read(first),read(second),read(plan),adjudication?read(adjudication):undefined)
 writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600})
 console.log(JSON.stringify({saved:true,heldoutCases:result.coverage.heldoutCases,adjudicated:result.coverage.adjudicated,reviewRequired:true,gatePassed:false,publicMetric:null}))
}catch{console.error('Aspect review bundle rejected. Usage: aspect-review-bundle.mjs plan.json corpus.json first-labels.json second-labels.json NEW-bundle.json [human-adjudication.json]. No label selection, review attestation or source fallback is automatic.');process.exitCode=1}
