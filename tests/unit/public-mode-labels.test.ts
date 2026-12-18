import {readFileSync,readdirSync} from "node:fs"
import {expect,it} from "vitest"
import {AI_CLIENTS} from "@/lib/ai-clients"
import {PLATFORM_NAMES} from "@/lib/report/platform-labels"
it("uses canonical API names in actual adapter/health outputs, including the Lite relay",()=>{
 for(const [platform,client] of Object.entries(AI_CLIENTS))expect(client.name).toBe(PLATFORM_NAMES[platform])
 expect(AI_CLIENTS.ALISA.name).toBe("YandexGPT Lite API (relay)")
 expect(AI_CLIENTS.CHATGPT.name).toBe("OpenAI API")
})
it.each(["ru","by"])("publishes accurate measurement scope in visible %s landing and machine-readable FAQ",market=>{
 const html=readFileSync(`landing/${market}/index.html`,"utf8")
 expect(html).toContain('data-geo-measurement-scope="api"')
 expect(html).toContain("YandexGPT Lite API (relay)")
 expect(html).toContain("условный пример, не замер")
 expect(html).not.toContain("живой запрос")
 const scripts=[...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match=>JSON.parse(match[1]))
 expect(scripts.length).toBeGreaterThan(0)
 const structured=JSON.stringify(scripts)
 expect(structured).toContain("API-режим")
 expect(structured).not.toContain("Каждый запрос тестируется в 6–8 AI-системах")
 expect(structured).not.toContain("YandexGPT, GigaChat и Алиса")
})

it.each(["ru","by"])("keeps %s blog product scope separate from consumer examples and updates all commercial CTAs",market=>{
 for(const filename of readdirSync(`landing/${market}/blog`).filter(file=>file.endsWith(".html")&&file!=="index.html")){
  const html=readFileSync(`landing/${market}/blog/${filename}`,"utf8")
  if(!html.includes("</h1>"))continue
  expect(html,filename).toContain('data-geo-product-scope="api"')
  expect(html,filename).not.toMatch(/Проверим как ChatGPT|GEO-аудит покажет как ChatGPT|Покажем точную картину: как вас видят ChatGPT|на восемь платформ: ChatGPT/)
  for(const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g))expect(()=>JSON.parse(match[1]),filename).not.toThrow()
 }
 const landing=readFileSync(`landing/${market}/index.html`,"utf8")
 const demo=landing.slice(landing.indexOf("const ENGINE_ICONS ="))
 expect(demo).toContain("engine: 'OpenAI API'")
 expect(demo).not.toContain("engine: 'ChatGPT'")
})
