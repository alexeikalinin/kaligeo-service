import {cookies} from "next/headers"
import {redirect} from "next/navigation"
import {randomUUID} from "node:crypto"
import {matchesAdminSession} from "@/lib/admin-auth"
import {prisma} from "@/lib/prisma"
import {parseEntry,type Row,type Period} from "@/lib/promotion"
import {Journal} from "./journal"
import drafts from "./drafts.json"

async function authorize(){
  if(!matchesAdminSession((await cookies()).get("admin_session")?.value)) redirect("/admin/login")
}
function today(){
  return new Date(Date.now()+10800000).toISOString().slice(0,10)
}
async function save(form:FormData){
  "use server"
  await authorize()
  const id=String(form.get("id")||randomUUID())
  const revision=Number(form.get("revision"))
  const seed=drafts.find(r=>r.id===id)
  let parsed
  try { parsed=parseEntry(form,today()) }
  catch { redirect("/admin/promotion?result=invalid") }
  const payload=JSON.stringify(parsed.data)
  const initial=JSON.stringify(seed?[{at:null,data:seed.payload}]:[])
  let written
  try {
    written=revision===0
      ? await prisma.$executeRaw`INSERT INTO "KaliGeoPromotion" (id,page_key,payload,history)
          VALUES (${id},${parsed.key},${payload}::jsonb,${initial}::jsonb) ON CONFLICT DO NOTHING`
      : await prisma.$executeRaw`UPDATE "KaliGeoPromotion" SET
          history=history || jsonb_build_array(jsonb_build_object('at',now(),'data',payload)),
          payload=${payload}::jsonb, page_key=${parsed.key}, revision=revision+1
          WHERE id=${id} AND revision=${revision}`
  } catch { redirect("/admin/promotion?result=error") }
  redirect("/admin/promotion?result="+(written?"saved":"conflict"))
}
export default async function Promotion({searchParams}:{searchParams:Promise<{result?:string}>}){
  await authorize()
  const rows=await prisma.$queryRaw<Row[]>`SELECT id,payload,revision,history FROM "KaliGeoPromotion" ORDER BY id`
  const periods=await prisma.$queryRaw<{summary:Period}[]>`SELECT summary FROM "KaliGeoExperiment" ORDER BY slot`
  return <Journal rows={[...rows,...drafts.filter(d=>!rows.some(r=>r.id===d.id))]} periods={periods.map(p=>p.summary)} today={today()} save={save} result={(await searchParams).result}/>
}
