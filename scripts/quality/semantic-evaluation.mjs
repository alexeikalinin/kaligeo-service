#!/usr/bin/env node
// Local JSON-only intake. Never reads env DATABASE_URL or calls a provider.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const {exportSemanticCorpus,evaluateHumanRecommendations,compareHumanAnnotations,corpusSchema}=require(fileURLToPath(new URL('../../lib/quality/semantic-evaluation.ts',import.meta.url)))
const [mode,inputPath,labelsOrOutput,outputPath,agreementOutput,...extra]=process.argv.slice(2)
try{
 const read=path=>JSON.parse(readFileSync(path,'utf8'))
 if(extra.length||agreementOutput&&mode!=='agreement')throw Error('Unexpected arguments')
 if(mode==='export'&&inputPath&&labelsOrOutput&&!outputPath){
  const corpus=exportSemanticCorpus(read(inputPath),process.env.GEO_EVALUATION_SALT??randomBytes(32).toString('hex'))
  writeFileSync(labelsOrOutput,JSON.stringify(corpus,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log(JSON.stringify({version:corpus.version,cases:corpus.items.length,saved:true}))
 }else if(mode==='template'&&inputPath&&labelsOrOutput&&!outputPath){
  const corpus=corpusSchema.parse(read(inputPath))
  const labels={version:'semantic-human-labels-v1',source:'human_independent',annotatorId:'reviewer-id',humanAttestation:false,labels:corpus.items.map(item=>({id:item.id,responseHash:item.responseHash,label:'abstain',rank:null,evidence:null}))}
  writeFileSync(labelsOrOutput,JSON.stringify(labels,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log(JSON.stringify({saved:true,reviewRequired:true}))
 }else if(mode==='agreement'&&inputPath&&labelsOrOutput&&outputPath&&agreementOutput){
  const report=compareHumanAnnotations(read(inputPath),read(labelsOrOutput),read(outputPath))
  writeFileSync(agreementOutput,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log(JSON.stringify({saved:true,gatePassed:false,pairedHeldout:report.pairedHeldout,disagreements:report.disagreements.length}))
 }else if(mode==='evaluate'&&inputPath&&labelsOrOutput&&outputPath){
  const report=evaluateHumanRecommendations(read(inputPath),read(labelsOrOutput))
  writeFileSync(outputPath,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log(JSON.stringify({saved:true,gatePassed:report.gatePassed,heldoutCases:report.heldoutCases}))
 }else throw Error('Usage: semantic-evaluation.mjs export input.json corpus.json | template corpus.json labels.json | evaluate corpus.json labels.json report.json | agreement corpus.json first-labels.json second-labels.json agreement.json')
}catch(error){console.error(error instanceof Error?error.message:'Evaluation input rejected');process.exitCode=1}
