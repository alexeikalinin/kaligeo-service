#!/usr/bin/env node
// Offline draft only: no dotenv, database, network or approval mutations.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const {createPanelReviewDraft,validatePanelReviewDraft}=require(fileURLToPath(new URL('../../lib/quality/panel-review-draft.ts',import.meta.url)))
const read=path=>{if(statSync(path).size>2000000)throw Error('Oversized draft input');return JSON.parse(readFileSync(path,'utf8'))}
try{
 const [mode,...args]=process.argv.slice(2)
 if(mode==='prepare'&&args.length===2){
  const manifest=read(args[0]),draft=createPanelReviewDraft(manifest),summary=validatePanelReviewDraft(draft,manifest)
  if(!summary.valid)throw Error('Invalid generated draft')
  writeFileSync(args[1],JSON.stringify(draft,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log(JSON.stringify({saved:true,status:draft.status,hash:draft.hash,cases:draft.cases.length,questions:draft.cases.reduce((sum,item)=>sum+item.questions.length,0),coverage:summary.coverage,humanReviewed:false,paidCallsAllowed:false,gatePassed:false}))
 }else if(mode==='validate'&&args.length===2){
  const result=validatePanelReviewDraft(read(args[0]),read(args[1]));console.log(JSON.stringify(result));if(!result.valid)process.exitCode=1
 }else throw Error('Unsupported draft operation')
}catch{console.error('Panel review draft rejected. Use prepare source-manifest.json NEW-draft.json | validate draft.json source-manifest.json. No approval or paid calls were performed.');process.exitCode=1}
