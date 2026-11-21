import { NextRequest,NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"
import { coverageOperationSchema } from "@/lib/coverage/journal"
import { applyPanelCoverage,CoverageConflict,panelCoverageEnabled,readCoverage } from "@/lib/coverage/service"
const headers={"Cache-Control":"private, no-store"}
async function admin(){return !!process.env.ADMIN_SESSION_TOKEN&&(await cookies()).get("admin_session")?.value===process.env.ADMIN_SESSION_TOKEN}
export async function GET(_req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!panelCoverageEnabled())return NextResponse.json({error:"Panel coverage is disabled"},{status:503,headers})
 if(!await admin())return NextResponse.json({error:"No operator access"},{status:403,headers})
 const job=await prisma.auditJob.findUnique({where:{id:(await params).id},select:{id:true,analysisSnapshot:true,generatedQueries:true}})
 if(!job)return NextResponse.json({error:"Audit not found"},{status:404,headers})
 try{return NextResponse.json(readCoverage(job),{headers})}catch{return NextResponse.json({error:"Stored coverage is invalid"},{status:409,headers})}
}
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!panelCoverageEnabled())return NextResponse.json({error:"Panel coverage is disabled"},{status:503,headers})
 if(req.headers.get("origin")!==new URL(req.url).origin||!await admin())return NextResponse.json({error:"No same-origin operator access"},{status:403,headers})
 try{
  const raw=await req.text()
  if(raw.length>60000)return NextResponse.json({error:"Operation payload too large"},{status:413,headers})
  const input=coverageOperationSchema.parse(JSON.parse(raw))
  const job=await prisma.auditJob.findUnique({where:{id:(await params).id},select:{id:true,analysisSnapshot:true,generatedQueries:true}})
  if(!job)return NextResponse.json({error:"Audit not found"},{status:404,headers})
  return NextResponse.json(await applyPanelCoverage(job,input,"admin-session"),{headers})
 }catch(error){return NextResponse.json({error:error instanceof CoverageConflict?error.message:"Invalid coverage operation or persistence conflict"},{status:error instanceof CoverageConflict?409:400,headers})}
}
