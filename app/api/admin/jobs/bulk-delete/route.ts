import { deleteDrafts, ProtectedAudit, protectedMessage } from "@/lib/audit-retention"
import { matchesAdminSession } from "@/lib/admin-auth"
import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"

async function isAuthed(): Promise<boolean> {
  const cookieStore = await cookies()
  return matchesAdminSession(cookieStore.get("admin_session")?.value)
}

export async function POST(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { ids } = await req.json() as { ids: string[] }

  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || ids.some(id => typeof id !== "string" || !id)) {
    return NextResponse.json({ error: "ids must be a non-empty array" }, { status: 400 })
  }

  try {
    const deleted = await deleteDrafts(ids)
    return NextResponse.json({ ok: true, deleted })
  } catch (error) {
    if (error instanceof ProtectedAudit) return NextResponse.json({error:protectedMessage},{status:409})
    throw error
  }
}
