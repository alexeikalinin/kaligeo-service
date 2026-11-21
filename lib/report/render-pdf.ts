import { createElement } from "react"
import { renderToBuffer } from "@react-pdf/renderer"
import { ReportPDFDocument, type ReportData } from "@/components/pdf/ReportPDFDocument"
export async function renderReportPdf(data:ReportData){
 return renderToBuffer(createElement(ReportPDFDocument,{data}) as unknown as Parameters<typeof renderToBuffer>[0])
}
