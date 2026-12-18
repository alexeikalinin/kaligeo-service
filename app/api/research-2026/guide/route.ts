import { createElement } from "react"
import { renderToBuffer } from "@react-pdf/renderer"
import ResearchPDFDocument from "@/components/pdf/ResearchPDFDocument"
import { GEO_GUIDE_VERSION } from "@/lib/report/geo-guide"

export const runtime = "nodejs"
export async function GET(){
  const buffer=await renderToBuffer(createElement(ResearchPDFDocument))
  return new Response(new Uint8Array(buffer),{headers:{
    "Content-Type":"application/pdf",
    "Content-Disposition":'attachment; filename="kaligeo-geo-guide.pdf"',
    "Cache-Control":"public, max-age=3600, must-revalidate",
    "X-GEO-Guide-Version":GEO_GUIDE_VERSION,
  }})
}
