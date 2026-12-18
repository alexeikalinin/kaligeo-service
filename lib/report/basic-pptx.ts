import {paginateMeasurementNotes} from "./measurement-note-pages"
import type {DecisionBrief} from "./decision-brief"
import pptxgen from "pptxgenjs"
import type {BasicAnalysis} from "./basic-analysis"
import {PLATFORM_NAMES} from "./basic-analysis"
export async function generateBasicPptx(a:BasicAnalysis,website:string,date:Date|null,domain:string,brief?:DecisionBrief){
 const p=new pptxgen();p.layout="LAYOUT_WIDE";p.author="KaliGEO";p.title=`KaliGEO BASIC — ${a.companyName}`;p.subject="Разовый замер AI-видимости: результаты и первые действия"
 const ink="0F1115",muted="6A6D75",lime="C8F24A",rule="E5E5E1"
 function slide(title:string){const s=p.addSlide();s.background={color:"FAFAF7"};s.addText(title,{x:.55,y:.45,w:12.2,h:.7,fontFace:"Arial",fontSize:27,bold:true,color:ink,breakLine:false});s.addShape(p.ShapeType.line,{x:.55,y:1.35,w:12.2,h:0,line:{color:rule,width:1}});s.addText(`KaliGEO · BASIC · ${a.companyName} · ${date?new Date(date).toLocaleDateString("ru-RU",{timeZone:"Europe/Minsk"}):""} · ${domain}`,{x:.55,y:7.12,w:12.2,h:.2,fontFace:"Arial",fontSize:8,color:muted});return s}
 function text(s:pptxgen.Slide,t:string,y:number,h:number,size=17){s.addText(t,{x:.65,y,w:12,h,fontFace:"Arial",fontSize:size,color:ink,margin:0,breakLine:false,valign:"top",fit:"shrink"})}
 let s=slide(`${a.companyName}: результаты BASIC`);text(s,website,1.65,.4,15);s.addText(`${a.rate}%`,{x:.65,y:2.2,w:4,h:1.1,fontFace:"Arial",fontSize:64,bold:true,color:ink,margin:0});text(s,`${a.mentions} из ${a.answerCount} ответов содержат название компании`,3.5,.5,24);text(s,a.summary,4.35,1,20);text(s,"Разовый снимок ответов API. Не доля рынка, не прогноз продаж и не гарантия рекомендации.",6,.55,14)
 s=slide("В каких моделях компания появляется чаще");a.platforms.forEach((r,i)=>{const y=1.8+i*1.3;s.addText(PLATFORM_NAMES[r.platform]??r.platform,{x:.65,y,w:3,h:.4,fontSize:20,fontFace:"Arial",color:ink});s.addShape(p.ShapeType.rect,{x:4,y:y+.03,w:6,h:.3,line:{color:rule},fill:{color:rule}});if(r.rate)s.addShape(p.ShapeType.rect,{x:4,y:y+.03,w:6*r.rate/100,h:.3,line:{color:lime},fill:{color:lime}});s.addText(`${r.mentions}/${r.answers} · ${r.rate}%`,{x:10.35,y,w:2.25,h:.45,fontSize:20,fontFace:"Arial",color:ink})});text(s,a.findings[1].detail,6, .65,15)
 for(let page=0;page<Math.ceil(a.questions.length/8);page++){s=slide(`Без подсказки бренда · ${page*8+1}–${Math.min((page+1)*8,a.questions.length)} из ${a.questionCount}`);a.questions.slice(page*8,page*8+8).forEach((q,i)=>{const y=1.65+i*.59;s.addText(`${page*8+i+1}. ${q.query}`,{x:.65,y,w:10.6,h:.53,fontFace:"Arial",fontSize:13,color:ink,margin:0,valign:"middle"});s.addText(`${q.mentions}/${q.answers}`,{x:11.5,y,w:1,h:.45,fontFace:"Arial",fontSize:17,bold:true,color:ink,margin:0})});text(s,"Справа — число моделей с упоминанием. Полные ответы находятся в веб-отчёте.",6.6,.35,12)}
 s=slide("Подтверждения из исходных ответов");const examples=a.platforms.map(r=>a.evidence.find(e=>e.platform===r.platform)).filter(e=>!!e);examples.forEach((e,i)=>{const y=1.65+i*1.65;s.addText(`${PLATFORM_NAMES[e.platform]??e.platform} · ${e.query}`,{x:.65,y,w:12,h:.55,fontFace:"Arial",fontSize:14,bold:true,color:ink,margin:0});s.addText(`«${e.quote}»`,{x:.65,y:y+.6,w:12,h:.95,fontFace:"Arial",fontSize:14,color:ink,margin:0,valign:"top"})});if(!examples.length)text(s,"Подтверждённых упоминаний в этой выборке нет.",2,1,22)
 s=slide("Кого модели называют в этой выборке");a.competitors.forEach((c,i)=>{const y=1.8+i*1.4;s.addText(`${c.name} · ${c.mentions}/${a.answerCount} ответов · ${c.rate}%`,{x:.65,y,w:12,h:.45,fontFace:"Arial",fontSize:22,bold:true,color:ink,margin:0});s.addText(`Модели: ${c.platforms.map(x=>PLATFORM_NAMES[x]??x).join(", ")}\nПример: «${c.quote}»`,{x:.65,y:y+.55,w:12,h:.8,fontFace:"Arial",fontSize:13,color:ink,margin:0})});text(s,"Это частота упоминаний в сохранённых ответах, а не рейтинг рынка. Заявления моделей о компаниях не проверены независимо.",6.3,.6,13)
 if(!a.actions.length){s=slide("Адресные действия: N/A");text(s,"Нет пригодных сохранённых доказательств дефекта страницы. Низкая доля упоминаний сама по себе не устанавливает причину и не является основанием для правки сайта.",1.75,2,23)}
 a.actions.forEach((action,i)=>{s=slide(`${i+1}. ${action.title}`);text(s,`Основание: ${action.observation}`,1.75,.8,19);text(s,action.task,2.9,2.25,19);s.addShape(p.ShapeType.rect,{x:.55,y:5.5,w:12.2,h:.9,line:{color:lime},fill:{color:lime}});s.addText(`Критерий выполнения: ${action.check}`,{x:.75,y:5.67,w:11.8,h:.55,fontFace:"Arial",fontSize:15,color:ink,margin:0})})
 for(const section of [...(brief?.sections??[]),{title:"Методика и ограничения",lines:a.limitations}]){
  const blocks=paginateMeasurementNotes(section.lines,{columns:86,linesPerPage:16})
  blocks.pages.forEach((page,i)=>{
   const current=slide(section.title+(blocks.pages.length>1?` · ${i+1}/${blocks.pages.length}`:""))
   current.addNotes(page.sourceText)
   page.lines.forEach((line,n)=>{if(line.text)current.addText(line.text,{x:.65,y:1.55+n*.32,w:12,h:.31,fontFace:"Courier New",fontSize:14,color:ink,margin:0,wrap:false})})
  })
 }
 return await p.write({outputType:"nodebuffer"}) as Buffer
}
