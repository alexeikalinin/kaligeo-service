import {createHash,randomBytes,randomUUID} from 'node:crypto'

/** Synthetic report-delivery oracle only. Never evidence of live AI visibility or human review. */
export function localReportFixture(){
 const id=`qa-report-${randomUUID()}`,name='QA-SYNTHETIC Brand'
 const queries=['Где заказать услугу?','Кого выбрать?',`Что известно о компании ${name}?`]
 const platforms=['CHATGPT','GEMINI'],at='2026-11-20T00:00:00.000Z'
 const card=(query,index)=>({query,entityId:'company',audienceId:'buyers',need:'choice',intent:'choice',rationale:'Synthetic delivery fixture',expectedAnswer:index===2?'brand-facts':'companies',mentionRule:{metric:index===2?'recognition':'company',names:[name],explanation:'Synthetic exact target'},evidence:[],decision:'accept',critique:'QA fixture, not human acceptance'})
 const passport={version:'measurement-passport-v1',configVersion:'qa-synthetic-no-provider',systemPromptHash:createHash('sha256').update('NO PROVIDER CALLED').digest('hex'),panelHash:createHash('sha256').update(JSON.stringify(queries)).digest('hex'),surfaces:platforms.map(platform=>({platform,provider:'QA-SYNTHETIC',model:'synthetic-fixture-no-provider',mode:'api-model',search:false,maxOutputTokens:1000,temperature:null,nativeCitations:false,resolvedModel:null,actualGeo:null,locale:null})),responsePolicyVersion:'provider-completeness-v2',modelIdentityPolicy:'reported-model-v1',repetitions:1,sampling:'synthetic-regression-only'}
 return{id,name,token:randomBytes(24).toString('hex'),at,queries,platforms,snapshot:{scoreVersion:'entity-frequency-v1',entityMeasurementVersion:'qa-synthetic-e1',methodologyVersion:'qa-synthetic-report-delivery-v1',qualityEvidenceSource:'synthetic-regression-not-live',businessMap:{entities:[{id:'company',name,kind:'company',attributes:[],sources:[],confidence:'supported'}],relationships:[],audiences:[{id:'buyers',name:'QA покупатели',needs:['choice'],entityIds:['company'],sources:[],confidence:'supported'}],geography:[],scope:[{entityId:'company',audienceId:'buyers',metric:'company',rationale:'Synthetic choice'}],unknowns:['Synthetic fixture, not independent human evidence']},questionCards:queries.map(card),measurementPassport:{...passport,hash:createHash('sha256').update(JSON.stringify(passport)).digest('hex'),recordedAt:at}},rows:platforms.flatMap((platform,i)=>queries.map((query,n)=>({id:`${id}-${platform}-${n}`,platform,query,response:n===2||n===i?name:'Other QA-SYNTHETIC company'})))}
}

export async function seedLocalReport(pool,fixture){
 const client=await pool.connect()
 try{
  await client.query('BEGIN')
  await client.query(`INSERT INTO "AuditJob" (id,status,tier,"clientEmail","websiteUrl","companyName",niche,competitors,"reportToken","selectedPlatforms","createdAt","updatedAt","completedAt",market,source,"emailOptOut","aiBudgetUsd","analysisSnapshot","generatedQueries") VALUES ($1,'COMPLETED','STANDARD','qa-report@example.test','https://qa-synthetic.example.test',$2,'QA synthetic delivery','{}'::text[],$3,$4::"Platform"[],$5,$5,$5,'ru','qa-acceptance',true,0,$6::jsonb,$7::jsonb)`,[fixture.id,fixture.name,fixture.token,fixture.platforms,fixture.at,JSON.stringify(fixture.snapshot),JSON.stringify(fixture.queries)])
  await client.query(`INSERT INTO "Report" (id,"jobId","visibilityScores","competitorMatrix","weakPoints","actionPlan","overallScore") VALUES ($1,$2,'{}'::jsonb,'[]'::jsonb,'[]'::jsonb,'{"30d":[],"60d":[],"90d":[]}'::jsonb,99)`,[`report-${fixture.id}`,fixture.id])
  for(const row of fixture.rows)await client.query(`INSERT INTO "QueryResult" (id,"jobId",platform,query,response,"brandMentioned",competitors,sources,sentiment,"positionScore","createdAt") VALUES ($1,$2,$3::"Platform",$4,$5,false,'{}'::text[],'{}'::text[],'absent',0,$6)`,[row.id,fixture.id,row.platform,row.query,row.response,fixture.at])
  await client.query('COMMIT')
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}

/** Opt-in aspect publication fixture: approvals are synthetic contracts, never human validation. */
export function localAspectReportFixture(){
 const fixture=localReportFixture(),hash=value=>createHash('sha256').update(value).digest('hex')
 fixture.queries[2]=`Что известно о компании «${fixture.name}»? Укажи источники.`
 fixture.snapshot.questionCards[2].query=fixture.queries[2]
 const passport={...fixture.snapshot.measurementPassport};delete passport.hash;delete passport.recordedAt
 const recordedAt=fixture.at
 passport.panelHash=hash(JSON.stringify(fixture.queries))
 fixture.snapshot.measurementPassport={...passport,hash:hash(JSON.stringify(passport)),recordedAt}
 fixture.rows=fixture.rows.map((row,index)=>({...row,query:fixture.queries[index%fixture.queries.length],createdAt:fixture.at,response:index%3===2||row.response===fixture.name?`${fixture.name} доставка быстрая. ${fixture.name} доставка медленная.`:row.response}))
 fixture.snapshot.businessMapReview={state:'approved',hash:hash(JSON.stringify(fixture.snapshot.businessMap)),notes:'QA-SYNTHETIC contract only; no human admission'}
 fixture.snapshot.questionReview={state:'approved',hash:hash(JSON.stringify(fixture.queries)),notes:'QA-SYNTHETIC contract only; no human admission'}
 fixture.snapshot.answerProvenance=Object.fromEntries(fixture.rows.map(row=>[row.id,{version:'answer-measurement-v1',answerId:row.id,jobId:fixture.id,platform:row.platform,query:row.query,responseHash:hash(row.response),observedAt:fixture.at,runKey:'audit',trial:0,requestContract:{panelHash:hash(JSON.stringify([row.query])),surfaces:[{platform:row.platform}]},sourceEvidence:{responseMetadata:{resolvedModel:'QA-SYNTHETIC-no-provider',requestId:null,responseId:null,finishReason:'stop',completionStatus:'normal',filterReason:null,truncated:false,refusal:false,inputTokens:null,outputTokens:null}}}]))
 fixture.privateAspectMarker='QA_PRIVATE_FORGED_ASPECT_QUOTE_NOT_A_SOURCE_ANSWER'
 fixture.snapshot.aspectSentiment={version:'aspect-sentiment-metrics-v1',state:'admitted',publicMetric:999,entries:[{quote:fixture.privateAspectMarker}],groups:[{positiveSpans:999}],admission:{status:'admitted'}}
 return fixture
}
