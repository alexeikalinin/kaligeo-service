#!/usr/bin/env node
// Offline only. Produces a new candidate file; never uploads, restarts or overwrites input.
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const require = createRequire(import.meta.url)
const { normalizeYandexRelayResponse } = require("./normalize-yandex-response.cjs")
export const ARCHIVE_SOURCE_SHA256 = "a4373cb624d6c2fd88389232b86eb4ce12b575698b5e49e5b1f04ce34dc833c8"
const oldSnippet = `    const data = JSON.parse(text)
    const answer = data.result?.alternatives?.[0]?.message?.text ?? ""

    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ text: answer }))`

export function patchArchivedRelaySource(source) {
  const hash = createHash("sha256").update(source).digest("hex")
  if (hash !== ARCHIVE_SOURCE_SHA256) throw Error("Relay source differs from the reviewed archive; inspect changes before preparing a patch")
  if (source.split(oldSnippet).length !== 2 || source.split('const http = require("http")').length !== 2) throw Error("Expected relay patch anchors are not unique")
  const replacement = `    const data = JSON.parse(text)
    const requestId = yandexResponse.headers.get("x-request-id")
    if (requestId) res.setHeader("x-request-id", requestId)

    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify(normalizeYandexRelayResponse(data)))`
  return source.replace('const http = require("http")', `const http = require("http")\n\n${normalizeYandexRelayResponse.toString()}`).replace(oldSnippet, replacement)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const [input, output, ...extra] = process.argv.slice(2)
    if (!input || !output || extra.length || resolve(input) === resolve(output)) throw Error("Usage: prepare-yandex-metadata-patch.mjs reviewed-source.js new-candidate.js")
    const patched = patchArchivedRelaySource(readFileSync(input, "utf8"))
    writeFileSync(output, patched, { flag: "wx", mode: 0o600 })
    console.log(JSON.stringify({ prepared: true, sourceHash: ARCHIVE_SOURCE_SHA256, candidateHash: createHash("sha256").update(patched).digest("hex"), deployed: false }))
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Patch preparation failed")
    process.exitCode = 1
  }
}
