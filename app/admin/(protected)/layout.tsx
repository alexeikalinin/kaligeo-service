import { matchesAdminSession } from "@/lib/admin-auth"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import AdminShell from "./admin-shell"

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies()
  const isAuthed =
    matchesAdminSession(cookieStore.get("admin_session")?.value)

  if (!isAuthed) {
    redirect("/admin/login")
  }

  return <AdminShell>{children}</AdminShell>
}
