import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { request as httpRequest } from "node:http"
import { request as httpsRequest } from "node:https"

export function isPublicAddress(address:string):boolean {
 if(isIP(address)===4){
  const [a,b,c]=address.split(".").map(Number)
  return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19)||a===192&&b===0||a===192&&b===88&&c===99||a===198&&b===51&&c===100||a===203&&b===0&&c===113)
 }
 if(isIP(address)===6){
  const a=address.toLowerCase()
  return /^[23]/.test(a)&&!/^2001:db8:|^2002:/.test(a)&&!(a.startsWith("2001:")&&(parseInt(a.split(":")[1]||"0",16)<0x200))
 }
 return false
}
export interface PublicPage {url:string;status:number;headers:Record<string,string>;body:string;redirects:string[]}
/** DNS is validated and pinned for every hop; automatic redirects are disabled. */
export async function fetchPublicPage(raw:string,maxBytes=1_000_000,scope?:{allowedOrigin:string}):Promise<PublicPage>{
 let current=new URL(raw)
 const redirects:string[]=[]
 const deadline=Date.now()+15_000
 for(let hop=0;hop<=4;hop++){
  if(scope&&current.origin!==scope.allowedOrigin)throw new Error("Redirect outside allowed origin")
  if(!["http:","https:"].includes(current.protocol)||current.username||current.password||current.port&&!['80','443'].includes(current.port))throw new Error("Unsafe URL")
  const hostname=current.hostname.replace(/^\[|\]$/g,"")
  if(hostname==="localhost"||hostname.endsWith(".localhost")||hostname.endsWith(".local"))throw new Error("Unsafe host")
  const remaining=deadline-Date.now()
  if(remaining<=0)throw new Error("Fetch timeout")
  let dnsTimer:ReturnType<typeof setTimeout>|undefined
  let addresses:{address:string;family:number}[]
  try{addresses=await Promise.race([lookup(hostname,{all:true}),new Promise<never>((_,reject)=>{dnsTimer=setTimeout(()=>reject(new Error("DNS timeout")),remaining)})])}
  finally{clearTimeout(dnsTimer)}
  if(!addresses.length||addresses.some(a=>!isPublicAddress(a.address)))throw new Error("Unsafe address")
  const address=addresses[0]
  const page=await new Promise<PublicPage>((resolve,reject)=>{
   let settled=false
   const fail=(error:Error)=>{if(!settled){settled=true;clearTimeout(timer);reject(error)}}
   const complete=(page:PublicPage)=>{if(!settled){settled=true;clearTimeout(timer);resolve(page)}}
   const req=(current.protocol==="https:"?httpsRequest:httpRequest)(current,{
    method:"GET",agent:false,family:address.family,
    lookup:(_host,options,callback)=>options.all?callback(null,[address]):callback(null,address.address,address.family),
    headers:{"User-Agent":"KaliGEO-TechnicalAudit/1.0","Accept":"text/html,text/plain,application/xml;q=0.9","Accept-Encoding":"identity"},
   },res=>{
    res.on("error",fail)
    const headers:Record<string,string>={}
    for(const [key,value] of Object.entries(res.headers))if(value!==undefined)headers[key]=Array.isArray(value)?value.join(", "):value
    if(res.statusCode&&res.statusCode>=300&&res.statusCode<400){
     // Only redirect headers are needed. Draining an arbitrary redirect body after
     // clearing the deadline could leave an unlimited stream/socket alive.
     complete({url:current.href,status:res.statusCode,headers,body:"",redirects:[]})
     res.destroy();req.destroy();return
    }
    let size=0;const chunks:Buffer[]=[]
    res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>maxBytes){fail(new Error("Page too large"));res.destroy();req.destroy()}else chunks.push(chunk)})
    res.on("aborted",()=>fail(new Error("Response aborted before complete body")))
    res.on("close",()=>{if(!res.readableEnded)fail(new Error("Response closed before complete body"))})
    res.on("end",()=>complete({url:current.href,status:res.statusCode??0,headers,body:Buffer.concat(chunks).toString("utf8"),redirects:[]}))
   })
   const timer=setTimeout(()=>{fail(new Error("Fetch timeout"));req.destroy()},Math.max(1,deadline-Date.now()))
   req.on("close",()=>fail(new Error("Request closed before complete response")));req.on("error",fail);req.end()
  })
  if(page.status>=300&&page.status<400){
   if(!page.headers.location)throw new Error("Redirect without location")
   redirects.push(current.href);current=new URL(page.headers.location,current);continue
  }
  return {...page,redirects}
 }
 throw new Error("Too many redirects")
}
