import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/": ["./landing/ru/index.html", "./landing/by/index.html"], "/api/report/*/download-pdf": ["./public/fonts/*.ttf", "./public/fonts/web/InstrumentSerif-Regular.ttf"], "/api/report/generate-pdf": ["./public/fonts/*.ttf","./public/fonts/web/InstrumentSerif-Regular.ttf"], "/api/research-2026/guide": ["./public/fonts/*.ttf"] },
}

export default nextConfig
