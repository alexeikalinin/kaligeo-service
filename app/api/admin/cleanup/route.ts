import { matchesAdminSession } from "@/lib/admin-auth"
import { disposableDraft } from "@/lib/audit-retention"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"

async function isAuthed(): Promise<boolean> {
  const cookieStore = await cookies()
  return matchesAdminSession(cookieStore.get("admin_session")?.value)
}

export async function DELETE(_req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { count } = await prisma.auditJob.deleteMany({
    where: { ...disposableDraft, source: "qa-acceptance" },
  })
  return NextResponse.json({ ok: true, deleted: count })
}
