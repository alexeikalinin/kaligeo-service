/**
 * Tests for admin job management routes:
 *   DELETE /api/admin/jobs/[id]
 *   POST   /api/admin/jobs/[id]/confirm
 *   POST   /api/admin/jobs/[id]/restart
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockJobFindUnique    = vi.fn()
const mockJobUpdate        = vi.fn()
const mockJobDelete        = vi.fn()
const mockQueryResultDelete = vi.fn()
const mockReportDelete     = vi.fn()

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction:(fn:(tx:unknown)=>unknown)=>fn({auditJob:{deleteMany:mockJobDelete}}),
    auditJob: {
      findUnique: (...a: unknown[]) => mockJobFindUnique(...a),
      updateMany: (...a: unknown[]) => mockJobUpdate(...a),
      update:     (...a: unknown[]) => mockJobUpdate(...a),
      delete:     (...a: unknown[]) => mockJobDelete(...a),
    },
    queryResult: {
      deleteMany: (...a: unknown[]) => mockQueryResultDelete(...a),
    },
    report: {
      deleteMany: (...a: unknown[]) => mockReportDelete(...a),
    },
  },
}))

const mockTasksTrigger = vi.fn().mockResolvedValue({ id: "run-1" })
vi.mock("@trigger.dev/sdk/v3", () => ({
  tasks: { trigger: (...a: unknown[]) => mockTasksTrigger(...a) },
}))
vi.mock("@/trigger/audit-pipeline", () => ({ auditPipeline: {} }))

vi.mock("@/lib/notify", () => ({
  notifyAuditStarted: vi.fn().mockResolvedValue(undefined),
}))

// Admin session cookie mock
const mockCookiesGet = vi.fn()
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockImplementation(async () => ({
    get: (name: string) => mockCookiesGet(name),
  })),
}))

// ── Helpers ───────────────────────────────────────────────────────────────────

function withAdminCookie() {
  process.env.ADMIN_SESSION_TOKEN = "secret-token"
  mockCookiesGet.mockImplementation((name: string) =>
    name === "admin_session" ? { value: "secret-token" } : undefined
  )
}

function withoutAdminCookie() {
  mockCookiesGet.mockImplementation(() => undefined)
}

async function callDelete(id: string) {
  vi.resetModules()
  const mod = await import("@/app/api/admin/jobs/[id]/route")
  const req = new Request(`http://localhost/api/admin/jobs/${id}`, { method: "DELETE" })
  return mod.DELETE(req as never, { params: Promise.resolve({ id }) })
}

async function callConfirm(id: string, body: object = {}) {
  vi.resetModules()
  const mod = await import("@/app/api/admin/jobs/[id]/confirm/route")
  const req = new Request(`http://localhost/api/admin/jobs/${id}/confirm`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  return mod.POST(req as never, { params: Promise.resolve({ id }) })
}

async function callRestart(id: string) {
  vi.resetModules()
  const mod = await import("@/app/api/admin/jobs/[id]/restart/route")
  const req = new Request(`http://localhost/api/admin/jobs/${id}/restart`, { method: "POST" })
  return mod.POST(req as never, { params: Promise.resolve({ id }) })
}

const sampleJob = {
  id: "job-1",
  companyName: "ACME", market:"by",quotedMinor:null,
  tier: "STANDARD",
  status: "PENDING_PAYMENT",
  paidAt: null,
  errorMessage: null,
}

// ── DELETE /api/admin/jobs/[id] ───────────────────────────────────────────────

describe("DELETE /api/admin/jobs/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    withAdminCookie()
    mockTasksTrigger.mockResolvedValue({ id: "run-1" })
    mockJobFindUnique.mockResolvedValue(sampleJob)
    mockQueryResultDelete.mockResolvedValue({})
    mockReportDelete.mockResolvedValue({})
    mockJobDelete.mockResolvedValue({count:1})
  })

  it("deletes only an unprotected draft", async () => {
    const res = await callDelete("job-1")
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.deleted).toBe(1)
    expect(mockQueryResultDelete).not.toHaveBeenCalled()
    expect(mockReportDelete).not.toHaveBeenCalled()
    expect(mockJobDelete).toHaveBeenCalled()
  })

  it("refuses a protected audit without deleting its evidence",async()=>{
    mockJobDelete.mockResolvedValueOnce({count:0})
    expect((await callDelete("job-1")).status).toBe(409)
    expect(mockReportDelete).not.toHaveBeenCalled()
  })

  it("returns 404 when job not found", async () => {
    mockJobFindUnique.mockResolvedValue(null)
    const res = await callDelete("nonexistent")
    expect(res.status).toBe(404)
  })

  it("returns 401 without admin session", async () => {
    withoutAdminCookie()
    const res = await callDelete("job-1")
    expect(res.status).toBe(401)
    expect(mockJobDelete).not.toHaveBeenCalled()
  })
})

// ── POST /api/admin/jobs/[id]/confirm ─────────────────────────────────────────

describe("POST /api/admin/jobs/[id]/confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    withAdminCookie()
    mockTasksTrigger.mockResolvedValue({ id: "run-1" })
    mockJobFindUnique.mockResolvedValue(sampleJob)
    mockJobUpdate.mockResolvedValue({})
  })

  it("atomically confirms the original order once",async()=>{
    mockJobUpdate.mockResolvedValueOnce({count:1}).mockResolvedValueOnce({count:0})
    expect((await callConfirm("job-1",{minor:44900})).status).toBe(200)
    expect(mockJobUpdate).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({paidAt:null,status:"PENDING_PAYMENT"}),data:expect.objectContaining({quotedMinor:44900})}))
    expect((await callConfirm("job-1",{minor:44900})).status).toBe(409)
    expect(mockTasksTrigger).toHaveBeenCalledTimes(1)
  })
  it("rejects mismatches and manual subscription activation",async()=>{
    expect((await callConfirm("job-1",{tier:"ADVANCED",minor:69900})).status).toBe(400)
    mockJobFindUnique.mockResolvedValueOnce({...sampleJob,tier:"MONITOR_AGENT"})
    expect((await callConfirm("job-1",{minor:59900})).status).toBe(409)
    expect(mockTasksTrigger).not.toHaveBeenCalled()
  })

  it("returns 400 when job is already confirmed (paidAt set)", async () => {
    mockJobFindUnique.mockResolvedValue({ ...sampleJob, paidAt: new Date() })
    const res = await callConfirm("job-1")
    expect(res.status).toBe(400)
    expect(mockTasksTrigger).not.toHaveBeenCalled()
  })

  it("returns 404 when job not found", async () => {
    mockJobFindUnique.mockResolvedValue(null)
    const res = await callConfirm("nonexistent")
    expect(res.status).toBe(404)
  })

  it("returns 401 without admin session", async () => {
    withoutAdminCookie()
    const res = await callConfirm("job-1")
    expect(res.status).toBe(401)
    expect(mockTasksTrigger).not.toHaveBeenCalled()
  })
})

// ── POST /api/admin/jobs/[id]/restart ─────────────────────────────────────────

describe("POST /api/admin/jobs/[id]/restart", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    withAdminCookie()
    mockTasksTrigger.mockResolvedValue({ id: "run-1" })
    mockJobFindUnique.mockResolvedValue({ ...sampleJob, status: "FAILED", errorMessage: "timeout" })
    mockJobUpdate.mockResolvedValue({})
  })

  it("restarts failed job and triggers pipeline", async () => {
    const res = await callRestart("job-1")
    expect(res.status).toBe(200)
    expect(mockJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "PENDING", errorMessage: null },
      })
    )
    expect(mockTasksTrigger).toHaveBeenCalledWith("audit-pipeline", { jobId: "job-1" })
  })

  it("returns 400 when job is not in FAILED state", async () => {
    mockJobFindUnique.mockResolvedValue({ ...sampleJob, status: "RUNNING" })
    const res = await callRestart("job-1")
    expect(res.status).toBe(400)
    expect(mockTasksTrigger).not.toHaveBeenCalled()
  })

  it("returns 404 when job not found", async () => {
    mockJobFindUnique.mockResolvedValue(null)
    const res = await callRestart("nonexistent")
    expect(res.status).toBe(404)
  })

  it("returns 401 without admin session", async () => {
    withoutAdminCookie()
    const res = await callRestart("job-1")
    expect(res.status).toBe(401)
    expect(mockTasksTrigger).not.toHaveBeenCalled()
  })
})
