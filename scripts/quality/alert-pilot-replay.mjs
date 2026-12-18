#!/usr/bin/env node
// Explicit local JSON only: no dotenv, database, mail or provider calls.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
const require=createRequire(import.meta.url),ts=require('typescript')
require.extensions['.ts']=(module,filename)=>{
 const rewriteModuleUrl=context=>{
  const visit=node=>ts.isPropertyAccessExpression(node)&&ts.isMetaProperty(node.expression)&&node.expression.keywordToken===ts.SyntaxKind.ImportKeyword&&node.name.text==='url'?ts.factory.createStringLiteral(pathToFileURL(filename).href):ts.visitEachChild(node,visit,context)
  return source=>ts.visitNode(source,visit)
 }
 module._compile(ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},transformers:{before:[rewriteModuleUrl]}}).outputText,filename)
}
const {replayAlertPilot,alertReplayHash}=require(fileURLToPath(new URL('../../lib/quality/alert-pilot-replay.ts',import.meta.url)))
try{
 const [input,output,...extra]=process.argv.slice(2)
 if(!input||!output||extra.length)throw Error('Usage: alert-pilot-replay.mjs frozen-input.json report.json')
 const path=input==='hash'?output:input
 if(statSync(path).size>10*1024*1024)throw Error('Replay input exceeds 10 MiB')
 const parsed=JSON.parse(readFileSync(path,'utf8'))
 if(input==='hash')console.log(alertReplayHash(parsed))
 else {
 const report=replayAlertPilot(parsed)
 writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600})
 console.log(JSON.stringify({saved:true,...report.summary,gatePassed:false}))
 }
}catch(error){console.error(error instanceof Error?error.message:'Replay input rejected');process.exitCode=1}
