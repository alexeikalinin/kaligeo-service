export const MEASUREMENT_NOTE_LAYOUT={fontFace:"Courier New",fontSize:14,columns:90,linesPerPage:18,lineHeight:0.29} as const
export interface MeasurementNoteLine {text:string;start:number;end:number;breakAfter:string}
export interface MeasurementNotePage {lines:MeasurementNoteLine[];sourceText:string}

/** Monospace cell estimate; wide/fallback glyphs and tabs receive extra room. */
function cells(grapheme:string){
 if(grapheme==="\t")return 8
 let width=0
 for(const char of grapheme){
  if(/[\p{Mark}\u200c\u200d\ufe0e\ufe0f]/u.test(char))continue
  const point=char.codePointAt(0)!
  width+=point<=0x024f||point>=0x0400&&point<=0x052f?1:2
 }
 return width
}
const width=(text:string)=>{let count=0;for(const {segment} of new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(text))count+=cells(segment);return count}

/** Keeps exact source spans; soft wrapping never deletes a character or splits a grapheme/URL byte. */
export function paginateMeasurementNotes(notes:readonly string[],options:{columns?:number;linesPerPage?:number}={}){
 const columns=options.columns??MEASUREMENT_NOTE_LAYOUT.columns,linesPerPage=options.linesPerPage??MEASUREMENT_NOTE_LAYOUT.linesPerPage
 if(!Number.isInteger(columns)||columns<8||columns>200||!Number.isInteger(linesPerPage)||linesPerPage<1||linesPerPage>40)throw Error("Invalid measurement-note page budget")
 if(notes.some(note=>typeof note!=="string"))throw Error("Measurement notes must be strings")
 const sourceText=notes.join("\n\n"),lines:MeasurementNoteLine[]=[]
 let start=0,used=0,lastSpace:number|null=null
 const flush=(end:number,breakAfter="")=>{lines.push({text:sourceText.slice(start,end),start,end,breakAfter});start=end+breakAfter.length;used=0;lastSpace=null}
 for(const {segment,index} of new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(sourceText)){
  if(segment==="\n"||segment==="\r"||segment==="\r\n"){flush(index,segment);continue}
  const size=cells(segment)
  if(size>columns)throw Error("A single Unicode grapheme exceeds the slide line budget")
  if(used+size>columns&&index>start){
   if(lastSpace!==null&&lastSpace>start){const split=lastSpace;flush(split);used=width(sourceText.slice(start,index))}
   if(used+size>columns&&index>start)flush(index)
  }
  used+=size
  if(/[ \t]/u.test(segment))lastSpace=index+segment.length
 }
 if(start<sourceText.length)flush(sourceText.length)
 const pages:MeasurementNotePage[]=[]
 for(let index=0;index<lines.length;index+=linesPerPage){const part=lines.slice(index,index+linesPerPage);pages.push({lines:part,sourceText:part.map(line=>line.text+line.breakAfter).join("")})}
 return{sourceText,pages}
}
