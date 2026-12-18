import {it,expect} from 'vitest'
import {mkdtempSync,writeFileSync,readFileSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
// Synthetic CLI transport fixture; never a human evaluation or production registry entry.
it('creates unsigned aspect templates and refuses to evaluate them or overwrite existing files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'geo-aspect-cli-'))
 try{
  const h=(s:string)=>createHash('sha256').update(s).digest('hex')
  const items=['dev','heldout'].map(split=>{const text=`Brand: доставка быстрая. ${split}`;return{id:split,entityId:'brand',text,responseHash:h(text),names:['Brand'],otherEntityNames:[],jobGroup:h('job'+split),questionGroup:h('q'+split),domainGroup:h('domain'+split),textGroup:h(text),split,privacyReviewed:true}})
  const corpus=join(dir,'corpus.json'),labels=join(dir,'labels.json'),result=join(dir,'result.json')
  writeFileSync(corpus,JSON.stringify({version:'aspect-human-corpus-v1',items}))
  const run=(args:string[])=>spawnSync(process.execPath,[resolve('scripts/quality/aspect-evaluation.mjs'),...args],{encoding:'utf8',timeout:20000})
  expect(run(['template',corpus,labels]).status).toBe(0)
  const template=JSON.parse(readFileSync(labels,'utf8'))
  expect(template.humanAttestation).toBe(false);expect(template.labels).toHaveLength(8)
  expect(template.labels.every((row:{label:string})=>row.label==='abstain')).toBe(true)
  expect(statSync(labels).mode&0o777).toBe(0o600)
  expect(run(['template',corpus,labels]).status).toBe(1)
  expect(run(['evaluate',corpus,labels,result]).status).toBe(1)
  // Structural evaluation may accept a test attestation but can never publish metrics.
  writeFileSync(labels,JSON.stringify({...template,annotatorId:'synthetic-reviewer',humanAttestation:true}))
  expect(run(['evaluate',corpus,labels,result]).status).toBe(0)
  expect(JSON.parse(readFileSync(result,'utf8'))).toMatchObject({gatePassed:false,publicMetric:null,humanAbstentions:4})
 }finally{rmSync(dir,{recursive:true,force:true})}
},30000)
