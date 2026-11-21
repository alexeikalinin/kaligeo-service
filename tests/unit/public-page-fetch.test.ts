import { expect, it, vi } from "vitest"
const dns=vi.hoisted(()=>({lookup:vi.fn()}))
vi.mock("node:dns/promises",()=>({lookup:dns.lookup}))
import { fetchPublicPage, isPublicAddress } from "@/lib/analysis/public-page-fetch"
it("rejects private, mapped, metadata, reserved and documentation addresses",()=>{
 for(const ip of ["127.0.0.1","10.1.2.3","192.168.1.1","169.254.169.254","100.64.0.1","198.18.0.1","192.0.2.1","::1","::ffff:127.0.0.1","fc00::1","fe80::1","2001:db8::1","2002:7f00:1::"])expect(isPublicAddress(ip),ip).toBe(false)
 expect(isPublicAddress("8.8.8.8")).toBe(true)
 expect(isPublicAddress("2606:4700:4700::1111")).toBe(true)
})
it("does not send a request to a host with any private DNS answer",async()=>{
 dns.lookup.mockResolvedValue([{address:"8.8.8.8",family:4},{address:"127.0.0.1",family:4}])
 await expect(fetchPublicPage("https://brand.test/")).rejects.toThrow("Unsafe address")
})
it("rejects credentials, local names, unexpected ports and non-HTTP URLs",async()=>{
 for(const u of ["https://u:p@brand.test","http://localhost","http://a.local","http://brand.test:3000","file:///etc/passwd"])await expect(fetchPublicPage(u)).rejects.toThrow()
})
