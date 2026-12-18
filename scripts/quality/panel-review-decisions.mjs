#!/usr/bin/env node
// Offline intake only: no dotenv, database, HTTP, provider calls or release mutation.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const {panelReviewDecisionTemplate,importPanelReviewDecisions,verifyAcceptedPanelArtifact}=require(fileURLToPath(new URL('../../lib/quality/panel-review-acceptance.ts',import.meta.url)))
const read=path=>{if(statSync(path).size>4000000)throw Error('Oversized panel review input');return JSON.parse(readFileSync(path,'utf8'))}
const save=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
export function runPanelReviewIntake(draftPath,manifestPath,decisionsPath,outputDirectory){
 const draft=read(draftPath),manifest=read(manifestPath),decisions=read(decisionsPath),result=importPanelReviewDecisions(draft,manifest,decisions)
 if(result.artifact&&!verifyAcceptedPanelArtifact(result.artifact,draft,manifest,decisions))throw Error('Accepted artifact verification failed')
 mkdirSync(outputDirectory,{mode:0o700}) // Existing directories/symlinks are rejected; never overwrite review evidence.
 save(join(outputDirectory,'review-intake.json'),result.report)
 if(result.artifact)save(join(outputDirectory,'approved-panel.json'),result.artifact)
 return{saved:true,status:result.report.status,approvedArtifactCreated:!!result.artifact,acceptanceScope:"limited-pilot",marketRepresentativenessValidated:false,fullMethodologyValidated:false,cases:result.report.cases.length,paidCallsAllowed:false,databaseApprovalApplied:false,gatePassed:false}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [mode,...args]=process.argv.slice(2)
  if(mode==='template'&&args.length===3){save(args[2],panelReviewDecisionTemplate(read(args[0]),read(args[1])));console.log(JSON.stringify({saved:true,humanAttestation:false,approvalCreated:false,gatePassed:false}))}
  else if(mode==='import'&&args.length===4)console.log(JSON.stringify(runPanelReviewIntake(...args)))
  else if(mode==='verify'&&args.length===4){const valid=verifyAcceptedPanelArtifact(read(args[3]),read(args[0]),read(args[1]),read(args[2]));console.log(JSON.stringify({valid,paidCallsAllowed:false,databaseApprovalApplied:false,gatePassed:false}));if(!valid)process.exitCode=1}
  else throw Error('Unsupported panel review command')
 }catch{console.error('Panel review intake rejected. Use template draft.json source-manifest.json NEW-decisions.json | import draft.json source-manifest.json human-decisions.json NEW-directory | verify draft.json source-manifest.json human-decisions.json approved-panel.json. No automatic human attestation, paid calls or database approval.');process.exitCode=1}
}
