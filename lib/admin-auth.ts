/** Missing configuration never authenticates a missing cookie/password. Read per request. */
export function matchesAdminSession(value:unknown,expected:unknown=process.env.ADMIN_SESSION_TOKEN):boolean{
 return typeof expected==="string"&&expected.trim().length>0&&typeof value==="string"&&value===expected
}

/** Production-only diagnostics require an explicit, non-conflicting runtime declaration. */
export function productionDiagnosticsRuntime(env:Record<string,string|undefined>=process.env):boolean{
 const declared=[env.VERCEL_ENV,env.GEO_DEPLOYMENT_ENV].filter(value=>value!==undefined)
 return declared.length>0&&declared.every(value=>value==="production")
}
