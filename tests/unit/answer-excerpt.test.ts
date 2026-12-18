import {it,expect} from "vitest"
import {answerExcerpt} from "@/lib/report/answer-excerpt"
it("keeps the retailer's own list item and drops markup",()=>{
 expect(answerExcerpt("1. Other\n2. **Retailer** — games.\n3. Unrelated","Retailer")).toBe("Retailer — games.")
 expect(answerExcerpt("1. [Retailer](https://shop.example) sells consoles.","Retailer")).toBe("Retailer sells consoles.")
})
