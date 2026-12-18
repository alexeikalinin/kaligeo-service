#!/usr/bin/env node
// Offline drafts only: never signs a human privacy review or creates admitted labels.
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const hash=value=>createHash('sha256').update(value).digest('hex')
const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
export function prepareHumanReview(manifest,records){
 if(manifest?.version!=='geo-live-pilot-manifest-v1'||!Array.isArray(manifest.cases)||!Array.isArray(records)||!records.length||records.length>100)throw Error('Invalid manifest or bounded measured records')
 const seen=new Set()
 const cases=records.map(({filename,bytes})=>{
  if(!/^[a-z0-9-]+-q[1-9][0-9]*-measured\.json$/.test(filename))throw Error('Only measured files are accepted')
  const record=JSON.parse(bytes),business=manifest.cases.find(item=>item.id===record.caseId)
  if(!business||!Array.isArray(business.questions)||!business.questions.includes(record.question)||record.platform!==business.platform||record.trial!==0||filename!==`${business.id}-q${business.questions.indexOf(record.question)+1}-measured.json`)throw Error('Record does not match approved manifest')
  const text=record.measured?.response
  if(typeof text!=='string'||!text.trim()||text.length>100000||!Array.isArray(business.names)||!business.names.length||business.names.some(name=>typeof name!=='string'||!name.trim()))throw Error('Invalid response or target')
  if(seen.has(filename))throw Error('Duplicate record');seen.add(filename)
  return {caseId:filename.replace('-measured.json',''),sourceFile:filename,sourceFileHash:hash(bytes),responseHash:hash(text),domain:business.websiteUrl,question:record.question,names:business.names,text,privacyReviewed:false,humanAttestation:false,review:{reviewerId:'',notes:'',decision:'pending'}}
 })
 return {version:'semantic-human-review-draft-v1',status:'private-draft-not-human-reviewed',shareAllowed:false,gatePassed:false,limitations:['Actual saved live answers; not independent labels or a heldout corpus','Privacy review and independent collection/protocol approval remain required','Six responses from three businesses cannot establish class coverage or classifier accuracy'],cases}
}
export function reviewDraftHtml(packet){
 return `<!doctype html><html lang="ru"><meta charset="utf-8"><title>GEO — приватный черновик проверки</title><style>body{font:17px/1.5 system-ui;max-width:1000px;margin:40px auto;padding:0 24px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f4f4;padding:20px}section{border-top:1px solid #aaa;margin-top:40px}code{overflow-wrap:anywhere}.warning{padding:20px;background:#fff0d4}</style><h1>Приватный черновик проверки GEO</h1><p class="warning">Не передавать разметчикам до ручной privacy review. Это реальные сохранённые ответы, но не gold set. Ни один вывод не размечен. Допуск метрик: N/A.</p><ol><li>Проверьте каждый текст, вопрос и имена цели на персональные и конфиденциальные данные.</li><li>Запишите настоящего проверяющего, решение и обоснование. Черновик не считается согласием.</li><li>Только после проверки подготовьте вход существующего semantic-evaluation export с privacyReviewed=true. Не меняйте флаг автоматически.</li><li>Зафиксируйте corpus и протокол до независимой разметки. Два разных человека размечают отдельно, не видя предсказаний алгоритма. Текущие шесть ответов — начальный материал, не достаточная выборка.</li><li>Для будущей evidence разметки используйте UTF-16 offsets: text.slice(start,end) должен точно совпасть с quote. Ранги и labels сейчас намеренно не предложены.</li></ol>${packet.cases.map(item=>`<section><h2>${escape(item.caseId)}</h2><p>Источник: ${escape(item.domain)} · цель: ${escape(item.names.join(', '))}</p><p><strong>${escape(item.question)}</strong></p><p>SHA-256 ответа: <code>${escape(item.responseHash)}</code></p><pre>${escape(item.text)}</pre><p>Privacy review: pending. Reviewer: __________ Решение/обоснование: __________</p></section>`).join('')}</html>`
}
export function runReviewPreparation(inputDirectory,manifestPath,outputDirectory){
 const manifest=JSON.parse(readFileSync(manifestPath,'utf8'))
 const records=readdirSync(inputDirectory).filter(name=>name.endsWith('-measured.json')).sort().map(filename=>({filename,bytes:readFileSync(join(inputDirectory,filename),'utf8')}))
 const packet=prepareHumanReview(manifest,records)
 mkdirSync(outputDirectory,{mode:0o700}) // Existing directories are rejected; never overwrite review evidence.
 for(const [name,value] of [['review-draft.json',JSON.stringify(packet,null,2)+'\n'],['review-draft.html',reviewDraftHtml(packet)]])writeFileSync(join(outputDirectory,name),value,{flag:'wx',mode:0o600})
 return {saved:true,cases:packet.cases.length,privacyReviewed:false,gatePassed:false}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [input,manifest,output,...extra]=process.argv.slice(2);if(!input||!manifest||!output||extra.length)throw Error('Usage: prepare-human-review.mjs measured-directory approved-manifest.json NEW-private-directory');console.log(JSON.stringify(runReviewPreparation(input,manifest,output)))}catch{console.error('Human review draft preparation rejected; no automatic attestation or source fallback.');process.exitCode=1}
}
