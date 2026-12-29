import {settingsLang} from './settingsStrings.ts'
import * as React from 'react'
import {scopeSummaryModel} from '../mapPresentation.ts'
import type {SnapshotResponse} from '../../core/types.ts'
import {captureCurrent,makePlayback,permitted,visibleAt,type Axis,type Capture,type Filter,type Point} from '../playbackProjection.ts'
type T=(k:string)=>string
type Props={snapshot:SnapshotResponse;t:T;onActiveChange?:(active:boolean)=>void}
const PAGE=20
type Slice={pos:number;chosen:string|null;located:string|null;filter:Filter;turns:number[]|null;page:number}
const fresh=():Slice=>({pos:0,chosen:null,located:null,filter:'all',turns:null,page:0})
const v=(s:string,fields:Record<string,string|number>)=>s.replace(/\{(\w+)\}/g,(m,k)=>Object.prototype.hasOwnProperty.call(fields,k)?String(fields[k]):m)
const conciseTime=(n:number|undefined,none:string)=>{if(!n)return none;try{return new Date(n).toLocaleString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}catch{return none}}
/** Operates on a short-lived projection; no Host API, log reads, preferences, caches or model calls. */
function Readback({capture:c,current,t,onClose}:{capture:Capture;current:SnapshotResponse;t:T;onClose:()=>void}){
 const [axis,setAxis]=React.useState<Axis>('facts'),[groups,setGroups]=React.useState(()=>({facts:fresh(),revisions:fresh()}))
 const dialog=React.useRef<HTMLDialogElement>(null),back=React.useRef<HTMLButtonElement>(null),titleId=React.useId()
 const tr=(k:string)=>t('playback.'+k)
 React.useLayoutEffect(()=>{const el=dialog.current;if(!el)return
  if(typeof el.showModal!=='function'){onClose();return}
  try{if(!el.open)el.showModal();back.current?.focus({preventScroll:true})}catch{onClose()}
  return ()=>{if(el.open)el.close()}
 },[onClose])
 const st=groups[axis],frames=c[axis],pos=Math.min(st.pos,Math.max(0,frames.length-1)),frame=frames[pos]
 const patch=(d:Partial<Slice>)=>setGroups(g=>({...g,[axis]:{...g[axis],...d}}))
 const advance=(n:number)=>{const next=Math.max(0,Math.min(frames.length-1,n)),count=visibleAt(c,axis,next,st.turns===null?null:new Set(st.turns),st.filter).length;patch({pos:next,page:Math.floor(Math.max(0,count-1)/PAGE)})}
 const turnSet=React.useMemo(()=>st.turns===null?null:new Set(st.turns),[st.turns])
 const visible=React.useMemo(()=>visibleAt(c,axis,pos,turnSet,st.filter),[c,axis,pos,turnSet,st.filter])
 const selected=st.chosen?visible.find(p=>p.id===st.chosen):undefined
 const ordered=visible,pages=Math.ceil(ordered.length/PAGE),page=Math.min(st.page,Math.max(0,pages-1)),rows=ordered.slice(page*PAGE,(page+1)*PAGE)
 const idLabel=(p:Point)=>v(tr('turn'),{n:p.turn})+' · '+v(tr('action'),{n:p.unit})
 const summary=(p:Point)=>p.kind==='revision'?tr('role.'+p.previous)+' → '+tr('role.'+p.next):p.kind==='receipt'?tr(p.outcome||'unknown'):tr(p.kind)
 const locate=(p:Point)=>{const i=ordered.findIndex(x=>x.id===p.id);if(i<0)return;patch({located:p.id,page:Math.floor(i/PAGE)});if(dialog.current){const row=Array.from(dialog.current.querySelectorAll<HTMLElement>('[data-pb-row]')).find(el=>el.dataset.pbRow===p.id);row?.scrollIntoView({block:'nearest'})}}
 const setFilterScope=(filter:Filter,turns:number[]|null)=>{const next=visibleAt(c,axis,pos,turns===null?null:new Set(turns),filter),i=st.chosen?next.findIndex(p=>p.id===st.chosen):-1;patch({filter,turns,page:i<0?0:Math.floor(i/PAGE)})}
 const toggleTurn=(n:number)=>{const selected=new Set(st.turns??[]);if(selected.has(n))selected.delete(n);else selected.add(n);setFilterScope(st.filter,selected.size?[...selected]:null)}
 const counts=React.useMemo(()=>{const byTurn=new Map<number,number>();for(const point of visibleAt(c,axis,pos,null,st.filter))byTurn.set(point.turn,(byTurn.get(point.turn)??0)+1);return byTurn},[c,axis,pos,st.filter])
 const rangeLabel=scopeSummaryModel({mode:st.turns===null?'all':'selected',totalTurns:c.turns.length,shown:c.turns.filter(n=>!turnSet||turnSet.has(n)).map(turnIndex=>({turnIndex})),hitCount:visible.length,filter:st.filter,categoryLabel:tr(st.filter),records:true},t).text
 const en=settingsLang()==='en'
 const [jump,setJump]=React.useState('')
 React.useEffect(()=>setJump(''),[axis])
 const total=frames.length,status=frame?v(tr('step'),{i:pos+1,n:total}):tr('empty')
 return <dialog className="dsv-pb-dialog" data-pb-dialog="" ref={dialog} aria-labelledby={titleId}
   onCancel={e=>{e.preventDefault();e.stopPropagation();onClose()}}
   onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose()}else e.stopPropagation()}} onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
  <div className="dsv-pb-body">
   <header className="dsv-pb-head"><h2 id={titleId}>{tr('title')}</h2><button className="dsv-btn" data-pb-close="" ref={back} onClick={onClose}>{tr('exit')}</button></header>
   <p className="dsv-pb-sub">{tr('help')}</p>
   <div className="dsv-pb-row" role="group" aria-label={tr('title')}><button className="dsv-btn" data-pb-axis="facts" aria-pressed={axis==='facts'} onClick={()=>setAxis('facts')}>{tr('facts')}</button>
   {!c.factsOnly?<button className="dsv-btn" data-pb-axis="revisions" aria-pressed={axis==='revisions'} onClick={()=>setAxis('revisions')}>{tr('revisions')}</button>:null}</div>
   <details className="dsv-pb-limits"><summary>{tr('limitLabel')}</summary><p className="dsv-pb-sub">{tr(axis==='facts'?'factHelp':'revHelp')}</p><p className="dsv-pb-sub" data-pb-gap="">{tr(c.factsOnly?'factsOnly':'gap')}</p>
   {c.dropped>0?<p className="dsv-pb-sub">{tr('missing')}</p>:null}{c.clockConflict?<p className="dsv-pb-sub">{tr('clock')}</p>:null}</details>
   {current.journey.latestSeq>c.originSeq?<p className="dsv-pb-sub" data-pb-new="">{tr('new')}</p>:null}
   {c.bounded?<p data-pb-bound="">{tr('oversize')}</p>:frame?<><section className="dsv-pb-controls">
    <div className="dsv-pb-row"><button className="dsv-btn" data-pb-prev="" disabled={pos===0} onClick={()=>advance(pos-1)}>{tr('prev')}</button>
    <strong aria-live="polite" data-pb-cursor="">{status}</strong><button className="dsv-btn" data-pb-next="" disabled={pos===total-1} onClick={()=>advance(pos+1)}>{tr('next')}</button></div>
    <form className="dsv-pb-row dsv-pb-jump" onSubmit={e=>{e.preventDefault();const n=Number(jump);if(Number.isSafeInteger(n)&&n>=1&&n<=total){advance(n-1);setJump('')}}}>
     <button className="dsv-btn" type="button" data-f5-first="" disabled={pos===0} onClick={()=>advance(0)}>{en?'First':'开头'}</button>
     <button className="dsv-btn" type="button" disabled={pos===0} onClick={()=>advance(pos-10)}>{en?'Back 10':'前移 10 条'}</button>
     <button className="dsv-btn" type="button" disabled={pos===total-1} onClick={()=>advance(pos+10)}>{en?'Ahead 10':'后移 10 条'}</button>
     <button className="dsv-btn" type="button" data-f5-last="" disabled={pos===total-1} onClick={()=>advance(total-1)}>{en?'Last':'末尾'}</button>
     <input type="number" required min={1} max={total} step={1} placeholder={String(pos+1)} value={jump} onChange={e=>setJump(e.currentTarget.value)} aria-label={en?'Record number':'记录序号'}/>
     <button type="submit" className="dsv-btn">{en?'Go':'跳转'}</button>
    </form>
    <input type="range"  min="0" max={total-1} step="1" value={pos} data-pb-range="" aria-label={tr('range')} aria-valuetext={status} onChange={e=>advance(Number(e.currentTarget.value))}
      onKeyDown={e=>{const z=e.key==='Home'?0:e.key==='End'?total-1:e.key==='ArrowLeft'?pos-1:e.key==='ArrowRight'?pos+1:undefined;if(z!==undefined){e.preventDefault();e.stopPropagation();advance(z)}}}/>
    <small>{axis==='facts'?v(tr('seq'),{n:frame.anchor}):tr('time')+' '+conciseTime(frame.anchor,tr('noTime'))}</small>
    <details><summary>{t('scope.title')}</summary><p role="status" data-pb-turn-summary="">{rangeLabel}</p><div className="dsv-pb-row">
    <button className="dsv-btn" data-pb-all-turns="" aria-pressed={st.turns===null} onClick={()=>setFilterScope(st.filter,null)}>{tr('allTurns')}</button>
    {c.turns.map(n=><label key={n}><input type="checkbox" data-pb-turn={n} checked={turnSet?.has(n)??false} onChange={()=>toggleTurn(n)}/>{v(tr('turn'),{n})} <span className="dsv-turn-chip-count">{counts.get(n)||0} {t((counts.get(n)||0)===1?'scope.recordWordOne':'scope.recordWordMany')}</span></label>)}</div></details>
    {axis==='facts'?<label>{tr('filter')} <select data-pb-filter="" value={st.filter} onChange={e=>setFilterScope(e.currentTarget.value as Filter,st.turns)}>{(['all','requests','results','errors','recoveries'] as Filter[]).map(f=><option key={f} value={f}>{tr(f)}</option>)}</select></label>:null}
   </section><div className="dsv-pb-grid"><section><h3>{tr('sort')}</h3><p className="dsv-pb-sub">{tr('legend')}</p>
   {rows.length?<ol className="dsv-pb-route">{rows.map(p=><li key={p.id}><button data-pb-row={p.id} data-pb-kind={p.kind} data-pb-located={p.id===st.located} aria-pressed={st.chosen===p.id} className="dsv-btn dsv-pb-record" onClick={()=>patch({chosen:st.chosen===p.id?null:p.id})}>
    <strong>{idLabel(p)} · {p.kind==='receipt'&&p.outcome==='ordinary'?tr('ordinaryShort'):summary(p)}</strong><small>{tr(p.kind==='revision'?'sourceAi':'sourceFact')}{p.category?' · '+tr('cat.'+p.category):''}{p.seq?' · '+v(tr(p.kind==='revision'?'evidenceSeq':'seq'),{n:p.seq}):''}{p.id===st.located?' · '+tr('located'):''}</small></button></li>)}</ol>:<p data-pb-zero="">{tr('zero')}</p>}
   {pages>1?<div className="dsv-pb-row"><button className="dsv-btn" disabled={page===0} onClick={()=>patch({page:page-1})}>{tr('prevPage')}</button><small>{v(tr('page'),{i:page+1,n:pages})}</small><button className="dsv-btn" disabled={page===pages-1} onClick={()=>patch({page:page+1})}>{tr('nextPage')}</button></div>:null}</section>
   <aside className="dsv-pb-detail" data-pb-detail=""><h3>{tr('detail')}</h3>{!selected?<p>{tr(st.chosen?'selHidden':'none')}</p>:<>
   <small>{tr(selected.kind==='revision'?'sourceAi':'sourceFact')}</small><p><strong>{idLabel(selected)} · {summary(selected)}</strong></p>
   {selected.kind==='request'?<p>{tr('requestDetail')}</p>:null}
   {selected.kind==='revision'&&selected.reason?<p>{tr('reason')}：{selected.reason}</p>:null}
   {selected.confirmed?.length?<p>{tr('yesFiles')}：{selected.confirmed.join(' · ')}</p>:null}{selected.failed?.length?<p>{tr('noFiles')}：{selected.failed.join(' · ')}</p>:null}
   <p>{tr('time')}：{conciseTime(selected.at,tr('noTime'))}</p><button className="dsv-btn" data-pb-locate="" onClick={()=>locate(selected)}>{tr('locate')}</button></>}
   </aside></div></>:<p data-pb-empty="">{tr('empty')}</p>}
  </div></dialog>
}
export function PlaybackControl({snapshot,t,onActiveChange}:Props){
 const [capture,setCapture]=React.useState<Capture|null>(null),opener=React.useRef<HTMLButtonElement>(null),report=React.useRef(onActiveChange);report.current=onActiveChange
 const usable=permitted(snapshot),active=!!capture&&captureCurrent(capture,snapshot)
 const close=React.useCallback(()=>{setCapture(null);report.current?.(false);opener.current?.focus({preventScroll:true})},[])
 React.useLayoutEffect(()=>{if(capture&&!active){setCapture(null);report.current?.(false)}},[capture,active])
 React.useEffect(()=>()=>{report.current?.(false)},[])
 function enter(){if(!usable||active)return;const next=makePlayback(snapshot);if(!next)return;setCapture(next);report.current?.(true)}
 return <><button type="button" className="dsv-btn dsv-pb-open" data-overlay-ui="" data-pb-open="" aria-haspopup="dialog" aria-expanded={active} disabled={!usable} title={usable?t('playback.help'):t('playback.denied')} ref={opener} onClick={enter}>{t('playback.open')}</button>
 {active&&capture?<Readback capture={capture} current={snapshot} t={t} onClose={close}/>:null}</>
}
