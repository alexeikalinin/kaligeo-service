import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"
import { factOperationSchema } from "@/lib/facts/journal"
import { applyFactualAudit, FactConflict, factualAuditEnabled, readCurrentFactualAudit } from "@/lib/facts/service"
import { Prisma } from "@prisma/client"
const headers={"Cache-Control":"private, no-store"}
async function isAdmin(){return !!process.env.ADMIN_SESSION_TOKEN&&(await cookies()).get("admin_session")?.value===process.env.ADMIN_SESSION_TOKEN}
export async function GET(_req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!factualAuditEnabled())return NextResponse.json({error:"Factual audit is not enabled"},{status:503,headers})
 if(!await isAdmin())return NextResponse.json({error:"No operator access"},{status:403,headers})
 const job=await prisma.auditJob.findUnique({where:{id:(await params).id},select:{id:true,analysisSnapshot:true}})
 if(!job)return NextResponse.json({error:"Audit not found"},{status:404,headers})
 try{return NextResponse.json(await readCurrentFactualAudit(job),{headers})}
 catch{return NextResponse.json({error:"Stored factual audit is invalid; review the saved contract"},{status:409,headers})}
}
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!factualAuditEnabled())return NextResponse.json({error:"Factual audit is not enabled"},{status:503,headers})
 if(req.headers.get("origin")!==new URL(req.url).origin)return NextResponse.json({error:"Invalid request origin"},{status:403,headers})
 if(!await isAdmin())return NextResponse.json({error:"No operator access"},{status:403,headers})
 try{
  const raw=await req.text()
  if(raw.length>30000)return NextResponse.json({error:"Operation payload too large"},{status:413,headers})
  const input=factOperationSchema.parse(JSON.parse(raw))
  const job=await prisma.auditJob.findUnique({where:{id:(await params).id},select:{id:true,status:true,analysisSnapshot:true}})
  if(!job)return NextResponse.json({error:"Audit not found"},{status:404,headers})
  return NextResponse.json(await applyFactualAudit(job,input,"admin-session"),{headers})
 }catch(error){
  if(error instanceof FactConflict)return NextResponse.json({error:error.message},{status:409,headers})
  return NextResponse.json({error:error instanceof Prisma.PrismaClientKnownRequestError?"Could not persist factual audit":error instanceof Error?error.message:"Invalid factual audit operation"},{status:400,headers})
 }
}
