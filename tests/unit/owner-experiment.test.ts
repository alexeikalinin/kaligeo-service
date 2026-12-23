import * as React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import {expect, it, vi, beforeEach} from "vitest"
const mock=vi.hoisted(()=>({ session:vi.fn(), query:vi.fn() }))
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:mock.session()})})}))
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(url)}}))
vi.mock("@/lib/prisma",()=>({prisma:{$queryRaw:mock.query, lead:{count:async()=>2},freemiumScan:{count:async()=>1}}}))
import Page from "@/app/admin/(protected)/experiment/page"
beforeEach(()=>{vi.stubGlobal("React",React);vi.stubEnv("ADMIN_SESSION_TOKEN","test-session");mock.query.mockReset()})
it("does not fetch data for guests", async()=>{
 mock.session.mockReturnValue(undefined)
 await expect(Page()).rejects.toThrow("/admin/login")
 expect(mock.query).not.toHaveBeenCalled()
})
it("separates baseline, partial results and future periods",async()=>{
 mock.session.mockReturnValue("test-session")
 const base={slot:"2026-12-23",measured:"2026-12-23",total:2006,matched:2006,discovery:1920,mentions:0,systems:{CHATGPT:[0,240]},direct:80,named:80,stable:0,questions:0,links:0,search:6,found:0}
 mock.query.mockResolvedValue([{summary:base},{summary:{...base,slot:"2027-01-22",measured:"2027-01-23",total:1700,matched:1600,discovery:1500,mentions:15,systems:{CHATGPT:[15,240]}}}])
 const html=renderToStaticMarkup(await Page())
 for(const text of ["0 / 1920","15 / 1500","1%","23.01.2027","15 / 240","22.03.2027","1600"])expect(html).toContain(text)
 expect(html).not.toContain("NaN")
})
