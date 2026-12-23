import {stages,slots,score,type Row,type Period} from "@/lib/promotion"
const messages:Record<string,string>={saved:"Запись сохранена.",invalid:"Проверьте поля. Для публикации нужны адрес и дата не позднее сегодняшней. Ссылка на сервис должна вести на kaligeo.by.",conflict:"Этот адрес уже есть или запись изменена. Обновите страницу.",error:"Изменения не сохранены. Проверьте уникальность адреса и доступность базы."}
const fmt=(s:string)=>s.split("-").reverse().join(".")
export function Journal({rows,periods,today,save,result}:{rows:Row[],periods:Period[],today:string,save?:(f:FormData)=>Promise<void>,result?:string}){
 const due=(r:Row)=>r.payload.next&&r.payload.next<=today&&!["Архив","Отказ"].includes(r.payload.stage)
 const published=rows.filter(r=>r.payload.stage==="Опубликовано")
 function editor(r?:Row){
   const p=r?.payload
   return <form action={save}>
     <input type="hidden" name="id" value={r?.id??""}/><input type="hidden" name="revision" value={r?.revision??0}/>
     <label>Площадка и автор<input required name="title" defaultValue={p?.title} maxLength={160}/></label>
     <label>Статус<select name="stage" defaultValue={p?.stage}>{stages.map(s=><option key={s}>{s}</option>)}</select></label>
     <label>Контакт<input name="contact" defaultValue={p?.contact}/></label>
     <label>Следующий шаг до<input name="next" type="date" defaultValue={p?.next}/></label>
     <label>Адрес обзора или статьи<input name="url" type="url" defaultValue={p?.url}/></label>
     <label>Дата размещения KaliGEO<input name="date" type="date" max={today} defaultValue={p?.date}/></label>
     <label>Ссылка на KaliGEO, проверенная вручную<input name="target" type="url" defaultValue={p?.target}/></label>
     <label>План и результат<textarea name="note" defaultValue={p?.note} rows={3}/></label>
     <button disabled={!save}>Сохранить в журнале</button>
   </form>
 }
 return <main className="kgj"><style>{`
 .kgj{max-width:1080px;margin:auto;padding:36px 16px;color:#101419;font:16px/1.48 Arial,sans-serif;overflow-wrap:anywhere}
 .kgj h1{font-size:clamp(26px,4vw,42px);letter-spacing:-.04em;font-weight:700;margin:14px 0}
 .kgj a{text-decoration:underline;color:inherit}.kgj p{margin:8px 0}.kgj article,.kgj section,.kgj>details{background:white;border:1px solid #deded9;border-radius:18px;padding:20px;margin:12px 0}
 .kgj header,.kgj form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:12px}
 .kgj section:first-child,.kgj button{background:#c8f24a}.kgj section b{display:block;font-size:32px}
 .kgj summary{font-weight:bold;cursor:pointer}.kgj small{color:#54605c;font-size:14px}.kgj em{background:#f1f3eb;border-radius:12px;padding:5px 10px;font:14px Arial;display:inline-block}
 .kgj input,.kgj select,.kgj textarea,.kgj button{box-sizing:border-box;width:100%;border:1px solid #ccc;border-radius:10px;padding:10px;font:15px Arial;margin-top:5px}
 .kgj label{font-size:14px}.kgj button{cursor:pointer;align-self:end;font-weight:bold}.kgj form{margin-top:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))}
 .kgj aside{display:flex;flex-wrap:wrap;gap:12px;margin:14px 0}.kgj aside div{flex:1;min-width:110px;padding:10px;background:#f6f7f3;border-radius:10px}.kgj strong{font-size:19px}.kgj time{color:#9e3717}`}</style>
 <a href="/admin/experiment">← Эксперимент KaliGEO</a>
 <h1>Внешнее продвижение</h1>
 {!save&&<p>Предпросмотр · сохранение отключено</p>}
 {result&&Object.hasOwn(messages,result)&&<p role="status">{messages[result]}</p>}
 <header>{[["К действию на сегодня",rows.filter(due).length],["Черновики",rows.filter(r=>r.payload.stage==="Черновик").length],["Размещено",published.length],["С проверенной ссылкой",published.filter(r=>r.payload.target).length]].map(([label,n])=><section key={label}><b>{n}</b>{label}</section>)}</header>
 <p>Сколько ответов Perplexity содержат адрес статьи среди источников. Вопросы без названия KaliGEO. Прочерк означает, что данных нет. Ссылка на обзор сама по себе не подтверждает упоминание бренда.</p>
 <details><summary>＋ Новая запись</summary>{editor()}</details>
 {[...rows].sort((a,b)=>Number(!!due(b))-Number(!!due(a))||(a.payload.next||"9999").localeCompare(b.payload.next||"9999")).map(r=>{
  const p=r.payload
  return <article key={r.id}><em>{p.stage}</em> <strong>{p.title}</strong>
   <p><small>{p.contact}</small> {p.url&&<a href={p.url} rel="noreferrer">Открыть материал ↗</a>}</p>
   <p>{p.note}</p>
   {p.next&&<time>Следующий шаг до {fmt(p.next)}</time>}
   {p.date&&<p>Размещение {fmt(p.date)} · {p.target?<a href={p.target}>Ссылка проверена</a>:"Ссылка не подтверждена"}</p>}
   {p.url&&<aside>{slots.map(slot=>{
    const period=periods.find(s=>s.slot===slot)
    return <div key={slot}><small>{fmt(period?.measured||slot)} {period&&p.date&&period.measured<p.date?"· до размещения":""}</small><br/><b>{score(period,p.url)}</b></div>
   })}</aside>}
   <details><summary>Изменить запись</summary>{editor(r)}</details>
   {!!r.history.length&&<details><summary>Предыдущие версии · {r.history.length}</summary>{r.history.map(({at,data},i)=><p key={i}>{at?new Date(at).toLocaleString("ru-RU",{timeZone:"Europe/Minsk"}):"Исходный план"} · {Object.values(data).filter(Boolean).join(" · ")}</p>)}</details>}
  </article>
 })}
 </main>
}
