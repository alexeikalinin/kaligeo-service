import { expect, test } from "vitest"
import { parseBalance, reserveWarnings } from "@/lib/provider-reserve"
const at = new Date()
const probe = { status: "ok", checkedAt: at.toISOString() }
test("a successful API probe never proves credit", () => {
  expect(reserveWarnings(null, null, probe)).toEqual(["Остаток неизвестен"])
  expect(reserveWarnings(parseBalance("3,25", "3.25", "USD"), at, probe)).toHaveLength(1)
  expect(reserveWarnings(parseBalance("10", "3", "USD"), at, probe)).toEqual([])
})
test("credit, API failure and stale data are independent", () => {
  expect(
    reserveWarnings(
      parseBalance("1", "3", "USD"),
      at,
      { ...probe, status: "error", reason: "payment" },
      at.getTime() + 86400000,
    ),
  ).toHaveLength(4)
  for (const x of ["", "-2", "NaN", "1e4", "3.333"]) expect(() => parseBalance(x, "1", "USD")).toThrow()
  expect(() => parseBalance("1", "0", "USD")).toThrow()
})
