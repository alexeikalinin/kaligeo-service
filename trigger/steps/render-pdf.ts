import {getMarketConfig,type Market} from "../../lib/market"
import { prisma } from "../../lib/prisma"

export async function verifyReportPdf(jobId: string): Promise<Buffer> {
  const job = await prisma.auditJob.findUniqueOrThrow({
    where: { id: jobId },
    select: {market:true,report:{select:{id:true}}},
  })

  if (!job.report) throw new Error("Report data not found")

  const response = await fetch(`${getMarketConfig(job.market as Market).appUrl}/api/report/generate-pdf`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": process.env.INTERNAL_SECRET ?? "",
    },
    body: JSON.stringify({ jobId }),
  })

  if (!response.ok) {
    throw new Error(`PDF generation failed: ${response.status}`)
  }

  // Delivery uses the token-protected download handler. Never publish a separate public copy.
  const bytes = Buffer.from(await response.arrayBuffer())
  if(bytes.subarray(0,5).toString()!=="%PDF-")throw Error("Invalid PDF response")
  return bytes
}
