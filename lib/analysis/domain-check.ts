/** Evaluates robots rules for a specific agent/path; says nothing about indexing. */
export function robotsAllows(text: string, agent: string, path = "/"): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = []
  let group: typeof groups[number] | undefined
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([^:#]+):\s*(.*?)\s*$/.exec(line.split("#")[0])
    if (!match) continue
    const [, rawKey, value] = match, key = rawKey.trim().toLowerCase()
    if (key === "user-agent") {
      if (!group || group.rules.length) { group = { agents: [], rules: [] }; groups.push(group) }
      group.agents.push(value.toLowerCase())
    } else if (group && (key === "allow" || key === "disallow")) {
      group.rules.push({ allow: key === "allow", path: value })
    }
  }
  const specificity = (g: typeof groups[number]) => Math.max(-1, ...g.agents.map(a => a === "*" ? 0 : a && agent.toLowerCase().includes(a) ? a.length : -1))
  const best = Math.max(-1, ...groups.map(specificity))
  let winner = -1, allowed = true
  for (const rule of groups.filter(g => specificity(g) === best && best >= 0).flatMap(g => g.rules)) {
    if (!rule.path) continue
    const end = rule.path.endsWith("$")
    const pattern = (end ? rule.path.slice(0, -1) : rule.path).split("*").map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")
    if (!new RegExp(`^${pattern}${end ? "$" : ""}`).test(path)) continue
    const length = rule.path.replace(/[*$]/g, "").length
    if (length > winner || (length === winner && rule.allow)) { winner = length; allowed = rule.allow }
  }
  return allowed
}

export function hasValidJsonLd(html: string): boolean {
  function valid(value: unknown): boolean {
    if (Array.isArray(value)) return value.some(valid)
    if (!value || typeof value !== "object") return false
    const obj = value as Record<string, unknown>
    return (typeof obj["@type"] === "string" || Array.isArray(obj["@type"])) || valid(obj["@graph"])
  }
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { if (valid(JSON.parse(match[1]))) return true } catch { /* invalid JSON is not valid markup */ }
  }
  return false
}
