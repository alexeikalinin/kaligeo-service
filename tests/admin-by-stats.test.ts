import { expect, test } from "vitest"
import { businessStats, decision } from "../app/admin/(protected)/stats"
const start = new Date("2026-11-30T21:00:00Z")
const row = { id:"x", market:"by", tier:"BASIC", status:"COMPLETED", createdAt:start, paidAt:start, completedAt:start, subscriptionId:null, source:null }
test("payment date differs from acquisition date, currencies stay separate",()=>{
  expect(businessStats([row,{...row,paidAt:null,completedAt:null},{...row,market:"ru",createdAt:new Date(0)}],start))
    .toMatchObject({created:2,converted:1,conversion:"50%",paid:2,by:149,ru:4900,done:2})
})
test("exclude sandbox and trial",()=>{
  expect(businessStats([row,{...row,id:"t",source:"trial"},{...row,id:"q",source:"qa-acceptance"}],start,"x")).toMatchObject({conversion:"—",by:0,done:0})
})
test("review requires an explicit pending state",()=>{
  expect(decision(null)).toBeNull()
  expect(decision({businessMapReview:{state:"pending"}})).toBe(1)
  expect(decision({businessMapReview:{state:"approved"},questionReview:{state:"pending"}})).toBe(2)
})
test("count the first subscription sale only",()=>{
 const initial={...row,subscriptionId:"sub",tier:"MONITOR_START"}
 expect(businessStats([initial,{...initial,source:"renewal"},{...initial,source:"renewal-pending"}],start)).toMatchObject({created:1,paid:1,by:99})
})
