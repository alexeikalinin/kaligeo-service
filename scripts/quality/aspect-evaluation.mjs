#!/usr/bin/env node
// Offline JSON intake only. Never reads dotenv, a database or provider credentials.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename)
const {aspectCorpusSchema,aspectTargetHash,evaluateHumanAspects,compareHumanAspectAnnotations}=require(fileURLToPath(new URL('../../lib/quality/aspect-evaluation.ts',import.meta.url)))
const read=path=>{if(statSync(path).size>16000000)throw Error('Oversized input');return JSON.parse(readFileSync(path,'utf8'))}
const save=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
try{
 const [mode,...args]=process.argv.slice(2)
 if(mode==='template'&&args.length===2){
  const corpus=aspectCorpusSchema.parse(read(args[0]))
  if(new Set(corpus.items.map(item=>item.id)).size!==corpus.items.length||corpus.items.some(item=>createHash('sha256').update(item.text).digest('hex')!==item.responseHash))throw Error('Corpus identity mismatch')
  save(args[1],{version:'aspect-human-labels-v1',source:'human_independent',annotatorId:'',humanAttestation:false,labels:corpus.items.flatMap(item=>['delivery','support','price','reliability'].map(aspect=>({id:item.id,entityId:item.entityId,responseHash:item.responseHash,targetHash:aspectTargetHash(item),aspect,label:'abstain',evidence:[]})))})
  console.log(JSON.stringify({saved:true,cases:corpus.items.length,reviewRequired:true,humanAttestation:false}))
 }else if(mode==='evaluate'&&args.length===3){
  const result=evaluateHumanAspects(read(args[0]),read(args[1]));save(args[2],result)
  console.log(JSON.stringify({saved:true,heldoutCases:result.heldoutCases,gatePassed:false,publicMetric:null}))
 }else if(mode==='agreement'&&args.length===4){
  const result=compareHumanAspectAnnotations(read(args[0]),read(args[1]),read(args[2]));save(args[3],result)
  console.log(JSON.stringify({saved:true,scoredPairs:result.scoredPairs,gatePassed:false,publicMetric:null}))
 }else throw Error('Unsupported command or arguments')
}catch{console.error('Aspect evaluation rejected. Use template corpus.json NEW-labels.json | evaluate corpus.json human-labels.json NEW-result.json | agreement corpus.json first-labels.json second-labels.json NEW-result.json. No automatic attestation or publication.');process.exitCode=1}
