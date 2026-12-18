import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parse} from 'dotenv'
import {stagingTarget,runStagingPreflight} from './staging-preflight.mjs'

export const stagingFlags=['MEASUREMENT_JOURNAL_ENABLED','IMPLEMENTATION_JOURNAL_ENABLED','FACTUAL_AUDIT_ENABLED','ASPECT_SENTIMENT_ENABLED','PANEL_COVERAGE_ENABLED','COMPETITIVE_GAPS_ENABLED','RENDERED_CONTENT_AUDIT_ENABLED','SEARCH_PILOT_ENABLED']
const secrets=['ADMIN_SESSION_TOKEN','CLIENT_SESSION_SECRET','INTERNAL_SECRET']
// Initial isolated acceptance never dispatches external work. A separate live
// acceptance protocol must authorize and configure these integrations later.
const disabledIntegrations=['TRIGGER_SECRET_KEY','TRIGGER_PROD_SECRET_KEY','BLOB_READ_WRITE_TOKEN','RESEND_API_KEY','TELEGRAM_BOT_TOKEN','ADMIN_TELEGRAM_BOT_TOKEN','ADMIN_TELEGRAM_CHAT_ID','OPENAI_API_KEY','GOOGLE_AI_API_KEY','GOOGLE_GENERATIVE_AI_API_KEY','ANTHROPIC_API_KEY','PERPLEXITY_API_KEY','DEEPSEEK_API_KEY','GROK_API_KEY','GIGACHAT_CLIENT_ID','GIGACHAT_CLIENT_SECRET','YANDEX_RELAY_URL','YANDEX_RELAY_SECRET','YANDEX_SEARCH_API_KEY','YANDEX_SEARCH_FOLDER_ID','UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','ALFABANK_USER','ALFABANK_PASS','ALFABANK_USER_RU','ALFABANK_PASS_RU','ALFABANK_CALLBACK_TOKEN','ALFABANK_CALLBACK_TOKEN_RU','YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY','TELEGRAM_WEBHOOK_SECRET']
const present=value=>typeof value==='string'&&value.trim().length>0
/** Static configuration check, not an attestation of the deployed environment. */
export function stagingRuntimePolicy(runtime,production={},options={}){
 const issues=[]
 if(!['DATABASE_URL','DIRECT_URL','TRIGGER_PROD_DATABASE_URL'].some(key=>present(production[key])))issues.push('Known production database reference required for isolation comparison')
 if(runtime.NODE_TLS_REJECT_UNAUTHORIZED==='0')issues.push('NODE_TLS_REJECT_UNAUTHORIZED: certificate verification cannot be disabled')
 if(runtime.ALFABANK_BINDING_ENABLED==='true')issues.push('ALFABANK_BINDING_ENABLED: payment binding must be disabled')
 if(runtime.GEO_DEPLOYMENT_ENV!=='staging')issues.push('GEO_DEPLOYMENT_ENV: staging required')
 if(present(runtime.VERCEL_ENV)&&runtime.VERCEL_ENV!=='preview'&&runtime.VERCEL_ENV!=='development')issues.push('VERCEL_ENV: production or unknown runtime forbidden')
 for(const field of disabledIntegrations)if(present(runtime[field]))issues.push(`${field}: external integration must be disabled`)
 for(const field of secrets){
  if(!present(runtime[field])||runtime[field].trim().length<32||runtime[field].includes('[SENSITIVE]'))issues.push(`${field}: unique non-placeholder secret of at least 32 characters required`)
  if(present(production[field])&&runtime[field]===production[field])issues.push(`${field}: production secret reuse forbidden`)
 }
 if(new Set(secrets.map(field=>runtime[field]).filter(present)).size!==secrets.length)issues.push('Runtime authentication secrets must be distinct')
 for(const field of ['DATABASE_URL','DIRECT_URL']){
  if(!present(runtime[field])){issues.push(`${field}: explicit separate database required`);continue}
  try{
   const target=new URL(runtime[field])
   stagingTarget({GEO_STAGING_DATABASE_URL:runtime[field],GEO_STAGING_EXPECTED_HOST:options.expectedHost,...Object.fromEntries(['DATABASE_URL','DIRECT_URL','TRIGGER_PROD_DATABASE_URL'].map(key=>[key,production[key]]))})
   if(target.searchParams.has('host')||target.searchParams.has('hostaddr'))issues.push(`${field}: connection host override forbidden`)
  }catch{issues.push(`${field}: invalid target, hostname mismatch or production database reuse`)}
 }
 try{
  const a=new URL(runtime.DATABASE_URL),b=new URL(runtime.DIRECT_URL)
  if(decodeURIComponent(a.pathname)!==decodeURIComponent(b.pathname))issues.push('DATABASE_URL and DIRECT_URL database names differ')
 }catch{/* Field validation above provides safe diagnostics. */}
 for(const flag of stagingFlags)if(runtime[flag]!=='false'&&runtime[flag]!=='true')issues.push(`${flag}: explicit true or false required`)
 const enabled=stagingFlags.filter(flag=>runtime[flag]==='true')
 if(enabled.length&&options.schemaReady!==true)issues.push('Enabled flags require a successful separate schema preflight')
 if(runtime.SEARCH_PILOT_ENABLED==='true'&&runtime.MEASUREMENT_JOURNAL_ENABLED!=='true')issues.push('SEARCH_PILOT_ENABLED requires MEASUREMENT_JOURNAL_ENABLED')
 return {version:'staging-runtime-policy-v1',configurationReady:issues.length===0,issues,enabledFlags:enabled,integrationsDisabled:disabledIntegrations.every(field=>!present(runtime[field])),schemaReady:options.schemaReady===true,deployedEnvironmentVerified:false,flagsVerified:false,gateComplete:false}
}

export async function runStagingConfigurationAcceptance(env=process.env){
 if(!env.GEO_STAGING_RUNTIME_ENV_FILE||!env.GEO_STAGING_EXPECTED_HOST)throw Error('Explicit runtime file and expected host required')
 const runtime=parse(readFileSync(env.GEO_STAGING_RUNTIME_ENV_FILE))
 const initial=stagingRuntimePolicy(runtime,env,{expectedHost:env.GEO_STAGING_EXPECTED_HOST,schemaReady:true})
 // Check the file before opening any database connection. schemaReady is only
 // provisional here; the returned result always uses the actual preflight.
 if(!initial.configurationReady)return {...initial,schemaReady:false,configurationReady:false,schemaPreflight:null}
 const schemaPreflight=await runStagingPreflight({...env,GEO_STAGING_DATABASE_URL:runtime.DATABASE_URL})
 const policy=stagingRuntimePolicy(runtime,env,{expectedHost:env.GEO_STAGING_EXPECTED_HOST,schemaReady:schemaPreflight.schemaReady})
 return {...policy,configurationReady:policy.configurationReady&&schemaPreflight.schemaReady,schemaPreflight}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  // Read exactly the supplied runtime file. No process.env merge or dotenv fallback.
  const summary=await runStagingConfigurationAcceptance()
  process.stdout.write(JSON.stringify(summary,null,2)+'\n');if(!summary.configurationReady)process.exitCode=1
 }catch{process.stderr.write('Staging runtime configuration check failed; explicit isolated file and expected hostname required. No runtime, schema or flags were changed.\n');process.exitCode=1}
}
