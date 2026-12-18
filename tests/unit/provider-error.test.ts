import {expect,it} from "vitest"
import {classifyProbeError} from "@/lib/ai-clients/provider-error"
it("classifies a fetch connect timeout from its recorded cause without treating it as missing credit",()=>{
 const result=classifyProbeError(Object.assign(new TypeError("fetch failed"),{cause:{name:"ConnectTimeoutError",code:"UND_ERR_CONNECT_TIMEOUT",message:"Connect Timeout Error (private endpoint)"}}))
 expect(result.reason).toBe("timeout");expect(result.message).not.toContain("баланс")
 expect(JSON.stringify(result)).not.toContain("private endpoint")
})
it("recognizes an explicit Anthropic low-credit response even with HTTP 400",()=>{
 const result=classifyProbeError({status:400,message:'400 {"error":{"message":"Your credit balance is too low to access the Anthropic API."}}'})
 expect(result.reason).toBe("payment");expect(result.httpStatus).toBe(400)
})
it("keeps TLS or ordinary connection failures distinct from balance errors",()=>{
 for(const cause of [{code:"SELF_SIGNED_CERT_IN_CHAIN",message:"certificate chain verification failed"},{code:"ECONNREFUSED",message:"connection refused"}])expect(classifyProbeError(Object.assign(new TypeError("fetch failed"),{cause})).reason).toBe("connection")
})
