import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { buildPdfData } from "@/lib/report/pdf-data"
import { renderReportPdf } from "@/lib/report/render-pdf"
import { exportHeaders, prepareReportJob, reportDelivery } from "@/lib/report/report-delivery"
export const maxDuration=60
export async function POST(req:NextRequest){
 if(!process.env.INTERNAL_SECRET||req.headers.get("x-internal-secret")!==process.env.INTERNAL_SECRET)return NextResponse.json({error:"Unauthorized"},{status:401})
 const {jobId}=await req.json()
 if(!jobId)return NextResponse.json({error:"jobId required"},{status:400})
 const job=await prisma.auditJob.findUnique({where:{id:jobId},include:{report:true,queryResults:true,baselineJob:{include:{report:true,queryResults:true}}}})
 if(!job?.report)return NextResponse.json({error:"Job or report not found"},{status:404})
 const preparedJob=await prepareReportJob(job)
 const delivery=reportDelivery(preparedJob)
 if(delivery.payload.state==="partial")return NextResponse.json({error:"incomplete_measurement",payload:delivery.payload},{status:409,headers:exportHeaders(delivery.payload.fingerprint)})
 const {data}=buildPdfData(preparedJob)
 const buffer=await renderReportPdf(data)
 return new NextResponse(new Uint8Array(buffer),{headers:{...exportHeaders(delivery.payload.fingerprint),"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="kaligeo-audit-${jobId}.pdf"`}})
}
