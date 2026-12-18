import {readFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'

/** Mechanical consistency only: never turns tests or self-attestation into acceptance. */
export function checkRoadmapReadiness(roadmap,state){
 const headings=[...roadmap.matchAll(/^### G([1-8])\. [^\n]+ — ([0-5])\/5\s*$/gm)]
 if(headings.length!==8||headings.some((h,i)=>Number(h[1])!==i+1))throw Error('Exactly eight ordered fixed roadmap groups required')
 const groups=headings.map((h,i)=>{
  const end=i<7?headings[i+1].index:roadmap.indexOf('\n**Текущий статус:',h.index)
  if(end<0)throw Error('Current roadmap boundary missing')
  const checks=[...roadmap.slice(h.index+h[0].length,end).matchAll(/^- (✅|☐) /gm)]
  const completed=checks.filter(check=>check[1]==='✅').length
  if(checks.length!==5||completed!==Number(h[2]))throw Error(`G${h[1]} heading/checklist mismatch`)
  return{id:`G${h[1]}`,completed,total:5}
 })
 const completed=groups.reduce((sum,g)=>sum+g.completed,0),total=40,percent=Math.round(100*completed/total)
 const label=`GEO update: ${completed}/${total} — ${percent}%`
 if(state.completedCriteria!==completed||state.totalCriteria!==total||state.displayPercent!==percent||state.label!==label)throw Error('Release state does not match fixed roadmap acceptance')
 return{label,completed,total,percent,remaining:total-completed,groups,acceptanceIndependentlyVerified:false}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const root=new URL('../../',import.meta.url)
  const state=JSON.parse(readFileSync(new URL('docs/quality/release-state.json',root),'utf8'))
  if(fileURLToPath(new URL(state.roadmap,root))!==fileURLToPath(new URL('docs/quality/measurement-and-audit-roadmap-2026-11-19.md',root)))throw Error('Unexpected roadmap target')
  const roadmap=readFileSync(new URL(state.roadmap,root),'utf8')
  console.log(JSON.stringify(checkRoadmapReadiness(roadmap,state)))
 }catch(error){console.error(error instanceof Error?error.message:'Readiness check failed');process.exitCode=1}
}
