import { NextRequest,NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"
import { applyCompetitiveGapReview,competitiveGapsEnabled,GapConflict,gapOperationSchema,readCompetitiveGapOperator } from "@/lib/competitive-gaps/service"
const headers={"Cache-Control":"private, no-store"}
async function admin(){return !!process.env.ADMIN_SESSION_TOKEN&&(await cookies()).get("admin_session")?.value===process.env.ADMIN_SESSION_TOKEN}
const select={id:true,status:true,websiteUrl:true,competitors:true,analysisSnapshot:true} as const
export async function GET(_req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!competitiveGapsEnabled())return NextResponse.json({error:"Competitive gap review disabled"},{status:503,headers})
 if(!await admin())return NextResponse.json({error:"No operator access"},{status:403,headers})
 const job=await prisma.auditJob.findUnique({where:{id:(await params).id},select})
 if(!job)return NextResponse.json({error:"Audit not found"},{status:404,headers})
 try{return NextResponse.json(readCompetitiveGapOperator(job),{headers})}catch{return NextResponse.json({error:"Current source registry or business scope unavailable"},{status:409,headers})}
}
export async function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(!competitiveGapsEnabled())return NextResponse.json({error:"Competitive gap review disabled"},{status:503,headers})
 if(req.headers.get("origin")!==new URL(req.url).origin||!await admin())return NextResponse.json({error:"No same-origin operator access"},{status:403,headers})
 try{
  const raw=await req.text()
  if(raw.length>60000)return NextResponse.json({error:"Review payload too large"},{status:413,headers})
  const operation=gapOperationSchema.parse(JSON.parse(raw))
  const job=await prisma.auditJob.findUnique({where:{id:(await params).id},select})
  if(!job)return NextResponse.json({error:"Audit not found"},{status:404,headers})
  return NextResponse.json(await applyCompetitiveGapReview(job,operation,"admin-session"),{headers})
 }catch(error){return NextResponse.json({error:error instanceof GapConflict?error.message:"Invalid review or persistence failure"},{status:error instanceof GapConflict?409:400,headers})}
}
