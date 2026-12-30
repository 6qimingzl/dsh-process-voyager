import * as React from 'react'
import {progressBeats} from '../storyBeats.ts'
import {quoteLead,noteReading,noteDisplay} from '../quoteLead.ts'
import type {BriefItem} from '../../core/taskBrief.ts'
import {JumpButton,type T} from './parts.tsx'

/** The source disclosure receives an already-authorized TaskBrief item, never
 * an event stream or an unverified model payload. It unmounts when its source
 * is revoked and is keyed by turn + event in the calling view. */
export function ReadGlyph({kind}:{kind:'note'|'receipt'|'more'|'back'|'file'}){
 const path=kind==='note'?'M5 4h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5z M8 8h7 M8 11h6 M8 14h4':kind==='receipt'?'M8 4h8l3 3v13H5V4h3 M9 10h6 M9 14h5':kind==='more'?'M6 5h13v14H6z M10 5v14 M13 9l3 3-3 3':kind==='back'?'M17 6l-6 6 6 6 M11 12h9':'M5 6h6l2 2h6v11H5z'
 return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
}
/** Presentation only: remove a redundant literal provenance prefix, never
 * rewrite the original shown in the disclosure. */
export function noteBody(s:string):string{
 const m=/^(?:公开说明|公开报告|公开发现|Public note|Public report)\s*[:：]\s*(\S[\s\S]*)$/iu.exec(s)
 return m?.[1]??s
}
export function LivePublicNote({note,session,selected,earlier,step,lang,t,lead=false}:{note:BriefItem;session:string;selected?:{kind:string;confidence:string;source:string};earlier:boolean;lead?:boolean;step?:number;lang:'zh'|'en';t:T}){
 const zh=lang==='zh',id=React.useId(),button=React.useRef<HTMLButtonElement>(null)
 const [expanded,setExpanded]=React.useState(false)
 const from=earlier?(zh?'此前的说明':'Earlier note'):note.code==='public-reply'?(zh?'原答复':'Original reply'):(zh?'公开说明':'From the conversation')
 const quote=noteBody(note.text),sourceSeq=note.ref.eventSeq,headline=lead?(selected?quoteLead(quote):noteReading(quote)):undefined
 const beats=zh&&!selected&&!lead&&note.code==='prior-public-note'?progressBeats(quote):undefined
 return <section className={'dsv-live-context'+(earlier?' is-earlier':'')} data-r12-context-note="" data-r12-certainty="reported" data-r121-semantic-reading={selected?'':undefined} data-event-seq={sourceSeq} data-p025-note-time={earlier?'earlier':'current'}>
  <div className={selected?'dsv-semantic-line':'dsv-public-line'} data-semantic-source={selected?.source} data-semantic-kind={selected?.kind} data-semantic-certainty={selected?.confidence}>
   <div className="dsv-note-heading"><span className="dsv-context-label">{from}</span>
   <button ref={button} type="button" onKeyDown={e=>{if(expanded&&e.key==='Escape'){e.preventDefault();e.stopPropagation();setExpanded(false)}}} data-p025-source-button="" className="dsv-note-source" aria-expanded={expanded} aria-controls={id} aria-label={expanded?(zh?'收起这段说明的原话':'Hide the original statement'):(zh?'查看这段说明的原话和出处':'Show the original statement and its source')} onClick={()=>setExpanded(v=>!v)}><ReadGlyph kind="note"/>{expanded?(zh?'收起原话':'Hide quote'):(zh?'查看原话':'View quote')}</button></div>
   {headline?<><h2 dir="auto" className="dsv-attributed-headline" data-p026-quote-lead="">{headline.lead}</h2>{headline.context?<p className="dsv-quote-context" dir="auto">{headline.context.replace(/[，；;]$/u,zh?'。':'.')}</p>:null}</>:beats?<p dir="auto" data-f9-progress="">{beats.map((b,i)=><React.Fragment key={i}>{i?<br/>:null}<strong>{b.role}　</strong>{noteDisplay(b.text)}</React.Fragment>)}</p>:<p dir="auto">{selected?quote:noteDisplay(quote)}</p>}
   {expanded?<div className="dsv-source-record" data-p025-source-record="" data-source-seq={sourceSeq} id={id} role="region" aria-label={zh?'原话与出处':'Original statement and source'} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setExpanded(false);button.current?.focus({preventScroll:true})}}}>
    <div className="dsv-source-identity">{zh?'原始说明':'Original statement'} · {zh?'第 '+note.ref.turnIndex+' 轮':'Turn '+note.ref.turnIndex}{step?(zh?'，第 '+step+' 步':', step '+step):''} · {zh?'记录 '+sourceSeq:'Event '+sourceSeq}</div>
    <blockquote dir="auto">{note.text}</blockquote>
    {selected?<small>{zh?'AI 选取了这段原话，没有改写。':'The AI selected this quotation without rewriting it.'}</small>:null}
    <JumpButton sessionId={session} turn={note.ref.turnIndex} step={step} seq={sourceSeq} quote={sourceSeq?quote:undefined} label={sourceSeq?(zh?'在对话中查看':'View in conversation'):(zh?'打开原话所在轮次':'Open the turn containing this quote')} t={t} quiet/>
   </div>:null}
  </div>
 </section>
}