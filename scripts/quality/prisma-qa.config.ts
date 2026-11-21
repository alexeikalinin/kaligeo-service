import { defineConfig } from "prisma/config"
const raw=process.env.GEO_TEST_DATABASE_URL
if(!raw)throw new Error("Explicit QA URL is required")
const u=new URL(raw)
if(u.hostname!=="127.0.0.1"||u.username!=="geo_test"||u.password!=="local_test_only"||u.pathname!=="/kaligeo_geo_test")throw new Error("Unsafe QA URL")
// No dotenv. The diff command only compares schema to empty, not to the datasource.
export default defineConfig({schema:"../../prisma/schema.prisma",datasource:{url:raw}})
