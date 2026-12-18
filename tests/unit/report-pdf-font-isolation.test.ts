import * as React from "react"
import {expect,it,vi} from "vitest"
import {spawnSync} from "node:child_process"
import {mkdtempSync,writeFileSync,rmSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {renderReportPdf} from "@/lib/report/render-pdf"
import {buildPdfData} from "@/lib/report/pdf-data"
import {buildBasicAnalysis} from "@/lib/report/basic-analysis"
import {geoReportJob} from "@/tests/fixtures/geo-report"
const hasTextTool=spawnSync("pdftotext",["-v"],{timeout:3000}).status===0
it.skipIf(!hasTextTool)("preserves Latin and Cyrillic glyphs across repeated and concurrent report exports",async()=>{
 vi.stubGlobal("React",React)
 const dir=mkdtempSync(join(tmpdir(),"geo-pdf-fonts-"))
 try{
  const base=buildPdfData(geoReportJob() as never).data
  const render=async(name:string,index:number)=>{
   const answers=[{id:`a${index}`,platform:"CHATGPT",query:"Кого выбрать?",response:`${name}, Emisart и AMDG`,brandMentioned:true}]
   const basicAnalysis=buildBasicAnalysis(name,answers,["Emisart","AMDG"])
   const pdf=await renderReportPdf({...base,companyName:name,tier:"BASIC",basicAnalysis})
   const file=join(dir,`${index}.pdf`);writeFileSync(file,pdf)
   const text=spawnSync("pdftotext",["-layout",file,"-"],{encoding:"utf8",timeout:10000})
   expect(text.status,text.stderr).toBe(0)
   for(const expected of [name,"Emisart","AMDG","Подтверждения и альтернативы"])expect(text.stdout).toContain(expected)
  }
  await render("Первый клиент",0)
  await render("Следующий клиент",1)
  await Promise.all([render("Третий клиент",2),render("Четвёртый клиент",3)])
 }finally{rmSync(dir,{recursive:true,force:true});vi.unstubAllGlobals()}
},30000)
