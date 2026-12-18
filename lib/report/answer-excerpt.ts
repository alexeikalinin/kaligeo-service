import {literalMention} from "../analysis/entity-visibility"

// Keep the matching list item, without borrowing text from adjacent retailers.
export function answerExcerpt(text:string,name:string){
 const clean=text.replace(/\*\*|__|`/g,"").replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,"$1")
 const line=clean.split(/\r?\n/).find(l=>literalMention(l,name)>=0)?.replace(/^\s*(?:\d+[.)]|[-*•])\s+/,"").trim()
 if(!line)return name
 if(line.length<=230)return line
 const at=literalMention(line,name)
 const start=at>65?line.lastIndexOf(" ",at-35)+1:0
 const tail=line.slice(start)
 if(tail.length<=230)return (start?"… ":"")+tail
 const end=Math.max(tail.lastIndexOf(" ",224),at-start+name.length)
 return (start?"… ":"")+tail.slice(0,end).trimEnd()+"…"
}
