const raw=process.env.GEO_TEST_DATABASE_URL
if(!raw)throw new Error("Explicit QA URL required")
const u=new URL(raw)
if(u.protocol!=="postgresql:"||u.hostname!=="127.0.0.1"||u.username!=="geo_test"||u.password!=="local_test_only"||u.pathname!=="/kaligeo_geo_test"||!u.port||u.search)throw new Error("Unsafe PostgreSQL test target")
process.env.DATABASE_URL=raw
process.env.DIRECT_URL=raw
process.env.MEASUREMENT_JOURNAL_ENABLED="true"
// No dotenv, provider calls or message delivery are part of this suite.
