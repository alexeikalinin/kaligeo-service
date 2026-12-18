import {execFileSync} from "node:child_process"
import {mkdtempSync,readFileSync,writeFileSync,statSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {expect,it} from "vitest"

it("executes local export/template/agreement, refuses unconfirmed labels and never overwrites outputs",()=>{
 const dir=mkdtempSync(join(tmpdir(),"geo-human-agreement-")),path=(name:string)=>join(dir,name)
 const run=(...args:string[])=>execFileSync(process.execPath,["scripts/quality/semantic-evaluation.mjs",...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"],env:{PATH:process.env.PATH,GEO_EVALUATION_SALT:"private-test-salt-01234567890123456789"}})
 try{
  writeFileSync(path("input.json"),JSON.stringify(Array.from({length:40},(_,i)=>({jobId:`job-${i}`,domain:`brand${i}.test`,question:`question ${i}`,response:`Упоминается Brand${i}.`,names:[`Brand${i}`],privacyReviewed:true}))))
  run("export",path("input.json"),path("corpus.json"));run("template",path("corpus.json"),path("template.json"))
  const template=JSON.parse(readFileSync(path("template.json"),"utf8")),corpus=JSON.parse(readFileSync(path("corpus.json"),"utf8"))
  expect(template.humanAttestation).toBe(false)
  expect(()=>run("agreement",path("corpus.json"),path("template.json"),path("template.json"),path("rejected.json"))).toThrow()
  for(const name of ["first","second"]){writeFileSync(path(`${name}.json`),JSON.stringify({...template,annotatorId:name,humanAttestation:true,labels:corpus.items.map((item:{id:string;responseHash:string;text:string})=>({id:item.id,responseHash:item.responseHash,label:"mentioned",rank:null,evidence:{start:0,end:item.text.length,quote:item.text}}))}))}
  const stdout=run("agreement",path("corpus.json"),path("first.json"),path("second.json"),path("report.json")),report=JSON.parse(readFileSync(path("report.json"),"utf8"))
  expect(report).toMatchObject({labelAgreement:1,cohenKappa:null,gatePassed:false})
  expect(stdout).not.toContain("Brand")
  expect(statSync(path("report.json")).mode&0o777).toBe(0o600)
  const original=readFileSync(path("report.json"),"utf8")
  expect(()=>run("agreement",path("corpus.json"),path("first.json"),path("second.json"),path("report.json"))).toThrow()
  expect(readFileSync(path("report.json"),"utf8")).toBe(original)
 }finally{rmSync(dir,{recursive:true,force:true})}
},15000)
