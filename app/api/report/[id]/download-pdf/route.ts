import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getTierConfig, type Tier } from "@/lib/gates"
import { buildPdfData } from "@/lib/report/pdf-data"
import { renderReportPdf } from "@/lib/report/render-pdf"
import { exportHeaders, prepareReportJob } from "@/lib/report/report-delivery"
import { attachmentHeader } from "@/lib/report/download-utils"
export const maxDuration=60
export async function GET(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 const {id}=await params
 const job=await prisma.auditJob.findUnique({where:{id},include:{report:true,queryResults:true}})
 if(!job?.report)return NextResponse.json({error:"Отчёт не найден"},{status:404})
 if(job.reportToken!==req.nextUrl.searchParams.get("token"))return NextResponse.json({error:"Неверный токен"},{status:403})
 if(!getTierConfig(job.tier as Tier).hasPdf)return NextResponse.json({error:"upgrade_required"},{status:403})
 if(job.status!=="COMPLETED")return NextResponse.json({error:"report_not_ready"},{status:409})
 const {data,delivery}=buildPdfData(await prepareReportJob(job))
 if(delivery.payload.state==="partial")return NextResponse.json({error:"incomplete_measurement",payload:delivery.payload},{status:409,headers:exportHeaders(delivery.payload.fingerprint)})
 const buffer=await renderReportPdf(data)
 return new NextResponse(new Uint8Array(buffer),{headers:{...exportHeaders(delivery.payload.fingerprint),"Content-Type":"application/pdf","Content-Disposition":attachmentHeader(`kaligeo-${job.companyName}.pdf`,`kaligeo-${id}.pdf`)}})
}
