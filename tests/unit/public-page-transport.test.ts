import { beforeEach, expect, it, vi } from "vitest"
const state=vi.hoisted(()=>({lookup:vi.fn(),request:vi.fn(),replies:[] as {status:number;headers:Record<string,string>;body:string}[]}))
vi.mock("node:dns/promises",()=>({lookup:state.lookup}))
vi.mock("node:https",async()=>{
 const {EventEmitter}=await import("node:events")
 const {Readable}=await import("node:stream")
 return {request:state.request.mockImplementation((_url,options,callback)=>{
  const req=Object.assign(new EventEmitter(),{end:()=>{},destroy:()=>req})
  req.destroy=(error?:Error)=>{if(error)req.emit("error",error);req.emit("close");return req}
  req.end=()=>{queueMicrotask(()=>{
   const reply=state.replies.shift()!
   const res=Object.assign(Readable.from([Buffer.from(reply.body)]),{statusCode:reply.status,headers:reply.headers})
   res.on("end",()=>req.emit("close"));res.on("close",()=>req.emit("close"))
   // Exercise the real pinned lookup callback used by the request.
   options.lookup("brand.test",{all:true},(_error:unknown,addresses:unknown)=>{expect(addresses).toEqual([{address:"8.8.8.8",family:4}])})
   callback(res)
  })}
  return req
 })}
})
import { fetchPublicPage } from "@/lib/analysis/public-page-fetch"
beforeEach(()=>{state.replies=[];state.lookup.mockReset();state.request.mockClear();state.lookup.mockResolvedValue([{address:"8.8.8.8",family:4}])})
it("pins validated DNS and preserves final response evidence",async()=>{
 state.replies.push({status:200,headers:{"content-type":"text/html"},body:"page"})
 const p=await fetchPublicPage("https://brand.test/")
 expect(p.body).toBe("page");expect(p.status).toBe(200)
 expect(state.request.mock.calls[0][1].agent).toBe(false)
})
it("validates a redirect destination before opening another connection",async()=>{
 state.replies.push({status:302,headers:{location:"http://127.0.0.1/private"},body:""})
 state.lookup.mockResolvedValueOnce([{address:"8.8.8.8",family:4}]).mockResolvedValueOnce([{address:"127.0.0.1",family:4}])
 await expect(fetchPublicPage("https://brand.test/")).rejects.toThrow("Unsafe address")
 expect(state.request).toHaveBeenCalledTimes(1)
})
it("bounds streamed response size",async()=>{
 state.replies.push({status:200,headers:{},body:"123456789"})
 await expect(fetchPublicPage("https://brand.test/",4)).rejects.toThrow("too large")
})
it("does not follow an asset redirect outside its explicitly allowed origin",async()=>{
 state.replies.push({status:302,headers:{location:"https://other-public.test/file.js"},body:""})
 await expect(fetchPublicPage("https://brand.test/file.js",500000,{allowedOrigin:"https://brand.test"})).rejects.toThrow("outside allowed origin")
 expect(state.request).toHaveBeenCalledTimes(1)
 expect(state.lookup).toHaveBeenCalledTimes(1)
})
