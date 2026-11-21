import { defineConfig } from "vitest/config"
export default defineConfig({resolve:{alias:{"@":new URL(".",import.meta.url).pathname}},test:{environment:"node",include:["tests/postgres/*.pg.ts"],setupFiles:["tests/postgres/setup.ts"],fileParallelism:false,testTimeout:20000,hookTimeout:30000}})
