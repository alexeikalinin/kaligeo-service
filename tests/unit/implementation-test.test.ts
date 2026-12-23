import { it, expect } from "vitest"
import { implementationTest } from "@/lib/report/implementation-test"
const row = (platform: string, response: string, query = "Выбор") => ({ query, platform, response })
const g = {
  card: { query: "Выбор", mentionRule: { names: ["Acme"] } },
  answers: [row("GEMINI", "Другие"), row("CHATGPT", "Другие")],
  hits: [],
}
const task = { id: "work-1", title: "Условия заказа", lines: ["«Выбор» ответ", "https://example.test/"] }
it("uses the matching platform and prioritizes a lost mention", () => {
  const test = implementationTest([g], [task], [], [row("CHATGPT", "Acme"), row("GEMINI", "Нет")])!
  expect(test.lines[1]).toContain("было 1 из 2, сейчас 0 из 2")
  expect(test.lines[1]).toContain("OpenAI API")
  expect(test.lines[1]).not.toContain("Gemini")
  expect(test.lines[2]).toBe(task.lines[1])
})
it("does not compare duplicate or unrelated samples", () => {
  expect(
    implementationTest([g], [task], [], [row("CHATGPT", "Acme"), row("CHATGPT", "Acme")])!.lines[1],
  ).not.toContain("было")
  expect(implementationTest([g], [], [])).toBeUndefined()
})
