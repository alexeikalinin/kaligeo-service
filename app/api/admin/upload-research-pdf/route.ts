import { NextResponse } from "next/server"
import { GEO_GUIDE_PATH } from "@/lib/report/geo-guide"

/** Historical research blobs are archives; do not overwrite or republish them. */
export async function GET(){
  return NextResponse.json({error:"Historical research publishing retired",guidePath:GEO_GUIDE_PATH},{status:410})
}
