#!/usr/bin/env node
// Offline HTML/PDF generation. No AI, DB, Trigger, dotenv or email.
import {createRequire} from 'node:module'
import {readFileSync,readdirSync,writeFileSync,mkdirSync,chmodSync,copyFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
const root=fileURLToPath(new URL('../../',import.meta.url)),require=createRequire(import.meta.url),ts=require('typescript')
const args=process.argv.slice(2),complete=args.includes('--complete'),caseIndex=args.indexOf('--case'),requestedCase=caseIndex>=0?args[caseIndex+1]:null
const allCases=['gamepark-minsk','viodent-minsk','clickmedia-minsk']
if(args.some((arg,i)=>arg!=='--complete'&&arg!=='--case'&&i!==caseIndex+1)||requestedCase&&!allCases.includes(requestedCase)||caseIndex>=0&&!requestedCase)throw Error('Usage: basic-client-reports.mjs [--complete] [--case approved-case-id]')
const out=join(root,complete?'.geo-pilot-local/basic-complete-2026-12-09':'.geo-pilot-local/basic-client-reports-2026-12-09')
mkdirSync(out,{recursive:true,mode:0o700});chmodSync(out,0o700)
const save=(name,value)=>{const path=join(out,name);writeFileSync(path,typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value,null,2)+'\n',{mode:0o600});chmodSync(path,0o600)}
// Isolate mutable renderer/font-subset state per PDF. Verify exact headings below.
if(!requestedCase){
 const reports=[]
 for(const id of allCases){const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--case',id,...(complete?['--complete']:[])],{cwd:root,encoding:'utf8',timeout:60000});if(result.status!==0)throw Error('PDF generation failed for '+id+': '+result.stderr);reports.push(JSON.parse(result.stdout))}
 save('generation.json',{generatedAt:new Date().toISOString(),source:complete?'merged-observations-2026-12-08-through-09':'preserved-basic-live-2026-12-08',aiCalls:0,databaseWrites:0,reports})
 if(complete){
  const delivery=join(root,'output/pdf/basic-2026-12-09');mkdirSync(delivery,{recursive:true,mode:0o700});chmodSync(delivery,0o700)
  for(const id of allCases)for(const extension of ['pdf','html']){const target=join(delivery,id+'-basic.'+extension);copyFileSync(join(out,id+'.'+extension),target);chmodSync(target,0o600)}
 }
 console.log(JSON.stringify(reports))
}else{
 for(const extension of ['.ts','.tsx'])require.extensions[extension]=(module,filename)=>module._compile(ts.transpileModule(readFileSync(filename,'utf8').replace(/import\.meta\.url/g,JSON.stringify(pathToFileURL(filename).href)),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,filename)
 const {createElement}=require('react'),{renderToBuffer}=require('@react-pdf/renderer')
 const {BasicClientPDFDocument}=require(join(root,'components/pdf/BasicClientPDFDocument.tsx'))
 const {basicClientPresentationForJob}=require(join(root,'lib/report/basic-client-presentation.ts'))
 const {basicClientHtml}=require(join(root,'lib/report/basic-html.ts'))
 const read=path=>JSON.parse(readFileSync(path,'utf8')),source=join(root,'.geo-pilot-local/basic-live-2026-12-08')
 const job=read(complete?join(out,requestedCase+'-report-input.json'):join(source,'review',requestedCase+'-report-input.json'))
 const raw=complete?read(join(out,requestedCase+'-raw-current-cells.json')):readdirSync(source).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).map(name=>read(join(source,name))).filter(cell=>cell.caseId===requestedCase)
 const prior=read(join(out,requestedCase+'-presentation.json')),observations=read(join(source,'review/agent-observations.json')).findings
 const presentation=basicClientPresentationForJob(job,raw,{alternativeNames:prior.alternatives.map(a=>a.name),observations})
 if(presentation.journal.length!==45||presentation.questions.length!==15||complete&&(presentation.completionState!=='complete'||presentation.rate===null||presentation.eligibleAnswerCount!==45)||!complete&&(presentation.completionState!=='preliminary'||presentation.rate!==null))throw Error('BASIC scope or completion mismatch')
 if(complete){
  if(prior.fingerprint!==presentation.fingerprint)throw Error('Selection notes refer to another projection')
  const selectionFinding=prior.findings.find(f=>f.title==='Альтернативы в ответах')
  const finding=presentation.findings.find(f=>f.title==='Альтернативы в ответах')
  if(selectionFinding&&finding)finding.detail=selectionFinding.detail
  presentation.limitations=[...new Set([...presentation.limitations,...prior.limitations])]
  if(prior.alternativeSelection)presentation.alternativeSelection=prior.alternativeSelection
 }
 save(requestedCase+'-presentation.json',presentation);save(requestedCase+'.html',basicClientHtml(presentation))
 const pdf=await renderToBuffer(createElement(BasicClientPDFDocument,{presentation}));save(requestedCase+'.pdf',pdf)
 const extracted=spawnSync('pdftotext',['-layout',join(out,requestedCase+'.pdf'),'-'],{encoding:'utf8',timeout:15000}),info=spawnSync('pdfinfo',[join(out,requestedCase+'.pdf')],{encoding:'utf8',timeout:15000})
 if(extracted.status!==0||info.status!==0||!/^Pages:\s+6\s*$/m.test(info.stdout))throw Error('BASIC must have six inspectable PDF pages')
 for(const alternative of presentation.alternatives)if(!extracted.stdout.includes(alternative.name+' ·'))throw Error('PDF lost alternative heading glyphs')
 if(!extracted.stdout.includes(presentation.companyName)||!extracted.stdout.includes(presentation.fingerprint))throw Error('PDF identity mismatch')
 const receipt={id:requestedCase,state:presentation.completionState,questions:presentation.questionCount,rawAnswers:presentation.rawAnswerCount,eligible:presentation.eligibleAnswerCount,alternatives:presentation.alternatives.length,evidence:presentation.evidence.length,pdfPages:6,pdfBytes:pdf.length,pdfTextVerified:true,fingerprint:presentation.fingerprint}
 save(requestedCase+'-generation.json',receipt);console.log(JSON.stringify(receipt))
}
