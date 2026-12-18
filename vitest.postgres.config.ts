import { defineConfig } from "vitest/config"
// Docker Desktop may be CPU constrained alongside the desktop app; retain a finite DB deadline.
export default defineConfig({resolve:{alias:{"@":new URL(".",import.meta.url).pathname}},test:{environment:"node",include:["tests/postgres/*.pg.ts"],setupFiles:["tests/postgres/setup.ts"],fileParallelism:false,testTimeout:60000,hookTimeout:60000}})
