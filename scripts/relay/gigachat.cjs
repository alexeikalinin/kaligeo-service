// Fixed upstreams only. No provider credentials or conversations are stored on disk.
const http = require("node:http")
const https = require("node:https")
const {readFileSync} = require("node:fs")
const {timingSafeEqual, randomUUID} = require("node:crypto")
const secret = Buffer.from(process.env.GIGA_PROOF || "")
if (secret.length !== 64) throw Error("Missing relay proof")
const ca = readFileSync(__dirname + "/root.crt")
let active = 0
const server = http.createServer({requestTimeout:15000,headersTimeout:10000}, async (req,res) => {
  const end = (status, data = "{}") => {
    res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"})
    res.end(data)
  }
  const oauth = req.url === "/relay/gigachat/oauth"
  if (req.method !== "POST" || (!oauth && req.url !== "/relay/gigachat/chat")) return end(404)
  const proof = Buffer.from(req.headers["x-geo-proof"] || "")
  if (proof.length !== secret.length || !timingSafeEqual(proof,secret)) return end(401)
  const auth = req.headers.authorization || ""
  if (!auth.startsWith(oauth ? "Basic " : "Bearer ")) return end(401)
  if (active >= 12) return end(429)
  active++
  try {
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > 65536) return end(413)
      chunks.push(chunk)
    }
    const body = Buffer.concat(chunks).toString()
    if (oauth) {
      if (body !== "scope=GIGACHAT_API_PERS") return end(400)
    } else {
      const data = JSON.parse(body)
      if (data.model !== "GigaChat-2" || data.stream || !Array.isArray(data.messages) ||
          !Number.isInteger(data.max_tokens) || data.max_tokens < 1 || data.max_tokens > 1000) return end(400)
    }
    const url = oauth ? "https://ngw.devices.sberbank.ru:9443/api/v2/oauth" : "https://api.giga.chat/v1/chat/completions"
    const result = await new Promise((resolve,reject) => {
      const upstream = https.request(url,{ca,method:"POST",signal:AbortSignal.timeout(85000),headers:{
        Authorization:auth,RqUID:randomUUID(),"Content-Type":oauth?"application/x-www-form-urlencoded":"application/json"
      }}, r => {
        let bytes = 0
        const parts = []
        r.on("data",chunk => {bytes+=chunk.length; if(bytes>1048576) r.destroy(Error("Oversize")); else parts.push(chunk)})
        r.on("error",reject)
        r.on("end",()=>resolve({status:r.statusCode,id:r.headers["x-request-id"],data:Buffer.concat(parts)}))
      })
      upstream.on("error",reject)
      upstream.end(body)
    })
    if (result.id) res.setHeader("x-request-id",result.id)
    end(result.status,result.status===200 ? result.data : "{}")
  } catch(e) { end(e instanceof SyntaxError ? 400 : 502) }
  finally { active-- }
})
server.listen(18082,"127.0.0.1")
