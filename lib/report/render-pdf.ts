import { randomUUID } from "node:crypto"
import { MeasuredReport, registerReportFonts } from "@/components/pdf/MeasuredReport"
import { createElement } from "react"
import { renderToBuffer } from "@react-pdf/renderer"
import { ReportPDFDocument, type ReportData } from "@/components/pdf/ReportPDFDocument"
export async function renderReportPdf(data: ReportData) {
  if (data.brief?.metric) {
    const prefix = randomUUID()
    const dispose = registerReportFonts(prefix)
    try {
      return await renderToBuffer(
        createElement(MeasuredReport, { data, brief: data.brief, prefix }) as unknown as Parameters<
          typeof renderToBuffer
        >[0],
      )
    } finally {
      dispose()
    }
  }
  return renderToBuffer(
    createElement(ReportPDFDocument, { data }) as unknown as Parameters<typeof renderToBuffer>[0],
  )
}
