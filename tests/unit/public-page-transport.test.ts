import { afterEach, beforeEach, expect, it, vi } from "vitest"
const state=vi.hoisted(()=>({lookup:vi.fn(),request:vi.fn(),redirectStreams:[] as {destroyed:boolean;resume:ReturnType<typeof vi.fn>}[],replies:[] as {status:number;headers:Record<string,string>;body:string;failure?:"request-close"|"response-close"|"response-aborted"|"timeout"|"endless-redirect"}[]}))
vi.mock("node:dns/promises",()=>({lookup:state.lookup}))
vi.mock("node:https",async()=>{
 const {EventEmitter}=await import("node:events")
 const {Readable}=await import("node:stream")
 return {request:state.request.mockImplementation((_url,options,callback)=>{
  const req=Object.assign(new EventEmitter(),{end:()=>{},destroy:()=>req})
  req.destroy=(error?:Error)=>{if(error)req.emit("error",error);req.emit("close");return req}
  req.end=()=>{queueMicrotask(()=>{
   const reply=state.replies.shift()!
   if(reply.failure==="request-close"){req.emit("close");return}
   if(reply.failure==="timeout")return
   if(reply.failure==="endless-redirect"){
    const res=Object.assign(new Readable({read(){}}),{statusCode:reply.status,headers:reply.headers})
    const resume=vi.spyOn(res,"resume")
    state.redirectStreams.push(res as unknown as typeof state.redirectStreams[number])
    // This stream never emits end. Headers alone must trigger connection cleanup.
    callback(res);expect(resume).not.toHaveBeenCalled();return
   }
   if(reply.failure){
    const res=Object.assign(new Readable({read(){}}),{statusCode:reply.status,headers:reply.headers})
    callback(res);res.emit("data",Buffer.from(reply.body));res.emit(reply.failure==="response-close"?"close":"aborted");req.emit("close");return
   }
   const res=Object.assign(Readable.from([Buffer.from(reply.body)]),{statusCode:reply.status,headers:reply.headers})
   // ClientRequest close follows the IncomingMessage end listeners on a complete response.
   res.on("end",()=>queueMicrotask(()=>req.emit("close")));res.on("close",()=>queueMicrotask(()=>req.emit("close")))
   // Exercise the real pinned lookup callback used by the request.
   options.lookup("brand.test",{all:true},(_error:unknown,addresses:unknown)=>{expect(addresses).toEqual([{address:"8.8.8.8",family:4}])})
   callback(res)
  })}
  return req
 })}
})
import { fetchPublicPage } from "@/lib/analysis/public-page-fetch"
beforeEach(()=>{state.replies=[];state.redirectStreams=[];state.lookup.mockReset();state.request.mockClear();state.lookup.mockResolvedValue([{address:"8.8.8.8",family:4}])})
afterEach(()=>vi.useRealTimers())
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
it("destroys an endless redirect body before following the next validated hop",async()=>{
 state.replies.push({status:302,headers:{location:"/final"},body:"",failure:"endless-redirect"},{status:200,headers:{"content-type":"text/html"},body:"final"})
 const result=await fetchPublicPage("https://brand.test/")
 expect(result).toMatchObject({url:"https://brand.test/final",body:"final",redirects:["https://brand.test/"]})
 expect(state.redirectStreams).toHaveLength(1)
 expect(state.redirectStreams[0].destroyed).toBe(true)
 expect(state.redirectStreams[0].resume).not.toHaveBeenCalled()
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
it.each(["request-close","response-close","response-aborted"] as const)("settles %s promptly instead of hanging or accepting a partial body",async failure=>{
 state.replies.push({status:200,headers:{"content-type":"text/html"},body:"incomplete",failure})
 const outcome=await Promise.race([fetchPublicPage("https://brand.test/").then(()=>"unexpected-success",error=>String(error.message)),new Promise<string>(resolve=>setTimeout(()=>resolve("unsettled"),100))])
 expect(outcome).not.toBe("unsettled");expect(outcome).not.toBe("unexpected-success");expect(outcome).toMatch(/closed|aborted/)
})
it("settles on the hard deadline even when destroy itself emits no error",async()=>{
 vi.useFakeTimers();state.replies.push({status:200,headers:{},body:"",failure:"timeout"})
 const outcome=fetchPublicPage("https://brand.test/").then(()=>"unexpected-success",error=>String(error.message))
 await vi.advanceTimersByTimeAsync(15000)
 expect(await outcome).toBe("Fetch timeout")
 expect(vi.getTimerCount()).toBe(0)
})
it("bounds stalled DNS before any request and clears the deadline after settlement",async()=>{
 vi.useFakeTimers();state.lookup.mockReturnValue(new Promise(()=>{}))
 const outcome=fetchPublicPage("https://brand.test/").then(()=>"unexpected-success",error=>String(error.message))
 await vi.advanceTimersByTimeAsync(15000)
 expect(await outcome).toBe("DNS timeout");expect(state.request).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0)
})
it("does not retain DNS or request deadline timers after a complete response",async()=>{
 vi.useFakeTimers();state.replies.push({status:200,headers:{},body:"complete"})
 expect((await fetchPublicPage("https://brand.test/")).body).toBe("complete")
 expect(vi.getTimerCount()).toBe(0)
})
