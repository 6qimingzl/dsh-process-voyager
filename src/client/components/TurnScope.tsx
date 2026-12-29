import * as React from 'react'
import type {SummaryLevel} from '../../core/types.ts'
import {ALL_TURNS,scopeKey,toggleTurnScope,type TurnScope,type ScopedResult,type TurnGap} from '../../core/turnScope.ts'
import {scopeCountLabel,scopeSummaryModel} from '../mapPresentation.ts'
import type {T} from './parts.tsx'
import {fillTemplate,pushEscapeLayer} from '../escapeStack.ts'
export function useLocalRange(sessionId:string, range?:TurnScope,onChange?:(r:TurnScope)=>void){
 const [bySession,setBySession]=React.useState<Record<string,TurnScope>>({})
 const value=range??bySession[sessionId]??ALL_TURNS
 const set=(r:TurnScope)=>{if(onChange)onChange(r);if(range===undefined)setBySession(m=>({...m,[sessionId]:r}))}
 return [value,set] as const
}
export function usePruneRange(raw:TurnScope,result:ScopedResult,set:(r:TurnScope)=>void){
 const key=scopeKey(raw), trimmed=scopeKey(result.range)
 React.useEffect(()=>{if(key!==trimmed)set(result.range)},[key,trimmed])
}
/** Path visibility is client-local. The initial density preserves the saved
 * view on first entry; after that changing words never changes the path. */
export function usePathLevel(sid:string, initial:SummaryLevel, controlled?:SummaryLevel, onChange?:(v:SummaryLevel)=>void){
 const [levels,setLevels]=React.useState<Record<string,SummaryLevel>>(()=>({[sid]:initial}))
 React.useEffect(()=>{if(controlled===undefined)setLevels(old=>old[sid]===undefined?{...old,[sid]:initial}:old)},[sid,controlled,initial])
 const update=(v:SummaryLevel)=>{onChange?.(v);if(controlled===undefined)setLevels(old=>({...old,[sid]:v}))}
 return [controlled??levels[sid]??initial,update] as const
}
export const gapText=(gap:TurnGap,t:T)=>fillTemplate(t('scope.gap'),{n:gap.skipped.join(t('scope.listSep'))})
/**
 * Native top layer: no scrolling of the chat during filtered multi-selection.
 * The chosen range belongs to the caller; this sheet owns only its search.
 */
function TurnPicker({result,picked,set,t,summary,onClose,locate}:{result:ScopedResult;picked:Set<string>;set:(s:TurnScope)=>void;t:T;summary:string;onClose:()=>void;locate?:(id:string)=>void}){
 const dlg=React.useRef<HTMLDialogElement>(null),field=React.useRef<HTMLInputElement>(null)
 const [search,setSearch]=React.useState(''),title=React.useId()
 // Return focus before dispatching a locate. A confirmation must not retain
 // a return target inside a picker that is about to be removed.
 const dismiss=React.useCallback(()=>{const el=dlg.current;if(el?.open)el.close();onClose()},[onClose])
 React.useLayoutEffect(()=>{
  const el=dlg.current;if(!el)return
  if(typeof el.showModal!=='function'){onClose();return}
  el.showModal();field.current?.focus({preventScroll:true})
  const pop=pushEscapeLayer(dismiss,'turn-picker')
  return()=>{pop();if(el.open)el.close()}
 },[onClose,dismiss])
 const query=search.trim().toLocaleLowerCase()
 const turns=result.turns.filter(v=>!query||fillTemplate(t('scope.turn'),{n:v.turnIndex}).toLocaleLowerCase().includes(query))
 return <dialog ref={dlg} className="dsv-turn-picker" data-turn-picker="" aria-labelledby={title}
  onCancel={e=>{e.preventDefault();dismiss()}} onClick={e=>{e.stopPropagation();if(e.target===dlg.current){const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dismiss()}}}
  onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
  <div className="dsv-turn-picker-head"><h3 id={title}>{t('scope.choose')}</h3>
   <button type="button" className="dsv-btn" data-turn-picker-done="" onClick={dismiss}>{t('scope.done')}</button></div>
  <label className="dsv-turn-picker-search"><input ref={field} type="search" aria-label={t('scope.search')} placeholder={t('scope.search')} value={search} onChange={e=>setSearch(e.target.value)}/></label>
  <div className="dsv-turn-picker-list">{turns.map(v=><div className="dsv-turn-picker-row" key={v.turnId}><label className="dsv-turn-picker-option">
    <input type="checkbox" data-turn-pick-id={v.turnId} checked={picked.has(v.turnId)} onChange={()=>set(toggleTurnScope(result.range,v.turnId))}/>
    <span>{fillTemplate(t('scope.turn'),{n:v.turnIndex})}</span><span className="dsv-turn-chip-count">{scopeCountLabel(result.counts[v.turnId]||0,t)}</span>
  </label>{locate?<button type="button" className="dsv-btn dsv-turn-picker-locate" data-turn-pick-locate={v.turnId} aria-label={fillTemplate(t('scope.locate'),{n:v.turnIndex})} onClick={()=>{dismiss();locate(v.turnId)}}>{t('scope.locateShort')}</button>:null}</div>)}{!turns.length?<p className="dsv-turn-picker-empty">{t('scope.noTurns')}</p>:null}</div>
  <p className="dsv-turn-picker-current" role="status">{summary}</p>
 </dialog>
}
/**
 * Shared turn multi-select + locate-note row (sidebar and panorama).
 *
 * Visible copy is self-explanatory: every chip shows `第 N 轮` (own span) plus
 * `M 项` (own secondary span), the summary names the actually selected turns,
 * and the crosshair is a sibling button that only locates. Toggle state,
 * camera/viewport marker and keyboard focus each have their own visual.
 */
export function TurnScopeRow({result,set,onReset,t,active,locate,pickerLocate}:{result:ScopedResult;set:(r:TurnScope)=>void;onReset:()=>void;t:T;active?:ReadonlySet<number>;locate?:(id:string)=>void;pickerLocate?:(id:string)=>void}){
 const r=result.range
 const picked=new Set(r.mode==='selected'?r.ids:[])
 const summary=scopeSummaryModel({mode:r.mode,totalTurns:result.turns.length,shown:result.shown,hitCount:result.hitCount,filter:result.filter},t)
 const allHits=result.turns.reduce((n,v)=>n+(result.counts[v.turnId]||0),0)
 const stripRef=React.useRef<HTMLDivElement|null>(null)
 const [edges,setEdges]=React.useState({left:false,right:false})
 const [locateTip,setLocateTip]=React.useState<string|null>(null)
 const [slots,setSlots]=React.useState(1),[picker,setPicker]=React.useState(false),opener=React.useRef<HTMLButtonElement>(null)
 const pointer=React.useRef(false), [rail,setRail]=React.useState({fits:true,arrows:false,side:true})
 const closePicker=React.useCallback(()=>{setPicker(false);opener.current?.focus({preventScroll:true})},[])
 const turnSig=JSON.stringify(result.turns.map(v=>[v.turnId,v.turnIndex,result.counts[v.turnId]||0]))
 const syncEdges=React.useCallback(()=>{
  const el=stripRef.current;if(!el)return
  const left=el.scrollLeft>1,right=el.scrollLeft+el.clientWidth<el.scrollWidth-1
  setEdges(prev=>prev.left===left&&prev.right===right?prev:{left,right})
 },[])
 React.useLayoutEffect(()=>{
  const el=stripRef.current;if(!el)return
  // Measure real localized labels, counts and zoom; never guess a text width.
  // Read geometry once per observer batch, not on wheel events or animation frames.
  const pairs=Array.from(el.children) as HTMLElement[]
  const measure=()=>{
   const w=el.parentElement?.clientWidth;if(!w)return
   const max=pairs.reduce((v,b)=>Math.max(v,b.getBoundingClientRect().width),1)
   // Decide navigation placement from the unchanged outer width. Measuring the
   // narrower strip after adding arrows creates a resize loop at certain zooms.
   const arrows=pairs.length>Math.max(1,Math.floor((w+4)/(max+4))),side=w>=Math.ceil(max)+62
   const available=w-(arrows&&side?62:0),capacity=Math.floor((available+4)/(max+4)),fits=capacity>0
   setSlots(Math.max(1,Math.min(capacity,pairs.length)));setRail(old=>old.fits===fits&&old.arrows===arrows&&old.side===side?old:{fits,arrows,side});syncEdges()
  }
  measure();if(typeof ResizeObserver==='undefined')return
  const ro=new ResizeObserver(measure);ro.observe(el);if(el.parentElement)ro.observe(el.parentElement);pairs.forEach(p=>ro.observe(p))
  return()=>ro.disconnect()
 },[turnSig,locate!==undefined,t,syncEdges])
 React.useLayoutEffect(()=>{syncEdges()},[slots,rail,syncEdges])
 const scrollPage=(direction:-1|1,edge?:'first'|'last')=>{
  const el=stripRef.current;if(!el)return
  const step=(el.clientWidth+4)/slots,here=Math.round(el.scrollLeft/step)
  const next=edge==='first'?0:edge==='last'?result.turns.length:here+direction*slots
  el.scrollLeft=Math.max(0,next*step);syncEdges()
 }
 const arrowKeys=(e:React.KeyboardEvent<HTMLButtonElement>)=>{
  if(e.key==='End'||e.key==='Home'){e.preventDefault();scrollPage(1,e.key==='End'?'last':'first')}
 }
 const reveal=(b:HTMLElement)=>{
  // A pointer click selects a turn; it is not a request to pan the viewport.
  if(pointer.current)return
  const el=stripRef.current,pair=b.closest<HTMLElement>('.dsv-scope-pair')
  if(!el||!pair)return
  const x=pair.getBoundingClientRect(),v=el.getBoundingClientRect()
  if(x.left<v.left-.5||x.right>v.right+.5){
   const i=Array.prototype.indexOf.call(el.children,pair),step=(el.clientWidth+4)/slots
   el.scrollLeft=(x.left<v.left?i:Math.max(0,i-slots+1))*step;syncEdges()
  }
 }
 const locateLabel=(n:number)=>fillTemplate(t('scope.locate'),{n})
 return <div className="dsv-scope-controls" data-overlay-ui data-turn-scope-controls="" data-turn-controls-rev="r1149" data-hit-ids={JSON.stringify(result.hitIds)} data-context-ids={JSON.stringify(result.contextIds)}>
   <div className="dsv-scope-summary">
    <strong className="dsv-scope-title">{t('scope.title')}</strong>
    <span role="status" data-turn-scope-summary data-summary-compact={summary.compact?'true':'false'} data-summary-expired={summary.expired?'true':'false'}>{summary.text}</span>
    {summary.compact?<details className="dsv-scope-listing" data-turn-scope-listing>
      <summary data-turn-scope-listing-toggle>{fillTemplate(t('scope.listToggle'),{n:summary.selectedCount})}</summary>
      <ol className="dsv-scope-listing-list" data-turn-scope-listing-list>{summary.shownIndices.map(n=><li key={n} data-turn-listing-item={n}>{fillTemplate(t('scope.turn'),{n})}</li>)}</ol>
    </details>:null}
    <button type="button" className="dsv-btn is-quiet dsv-scope-reset" data-turn-scope-reset onClick={onReset}>{t('scope.reset')}</button>
   </div>
   <div className="dsv-turn-tools">
     <button type="button" className={'dsv-turn-chip dsv-scope-all '+(r.mode==='all'?'is-active':'')}
      data-turn-scope-all data-turn-selected={r.mode==='all'?'true':'false'} aria-pressed={r.mode==='all'}
      aria-label={fillTemplate(t('scope.allLabel'),{count:allHits})} onClick={()=>set(ALL_TURNS)}>
      <span className="dsv-turn-check" aria-hidden="true" data-turn-check="">{r.mode==='all'?'✓':''}</span>
      <span className="dsv-turn-chip-text" data-turn-chip-label="">{t('scope.all')}</span>
      <span className="dsv-turn-chip-count" data-turn-chip-count="">{scopeCountLabel(allHits,t)}</span>
     </button>
    <button type="button" ref={opener} data-turn-picker-open="" className="dsv-btn dsv-turn-picker-open" aria-haspopup="dialog" aria-expanded={picker} onClick={()=>setPicker(true)}>{t('scope.picker')}</button>
   </div>
   {picker?<TurnPicker result={result} picked={picked} set={set} t={t} summary={summary.text} onClose={closePicker} locate={pickerLocate??locate}/>:null}
   <div className="dsv-scope-stripwrap" data-has-arrows={rail.fits&&rail.arrows?'true':'false'} data-arrow-layout={rail.side?'side':'below'} data-scroll-left={edges.left?'true':'false'} data-scroll-right={edges.right?'true':'false'}
    style={rail.fits?undefined:{height:0,overflow:'hidden'}} aria-hidden={!rail.fits||undefined} inert={!rail.fits||undefined}>
    {rail.fits&&rail.arrows?<button type="button" data-turn-rail-prev="" disabled={!edges.left} aria-label={t('scope.prev')} title={t('scope.prev')} onKeyDown={arrowKeys} onClick={()=>scrollPage(-1)}>‹</button>:null}
    <div className="dsv-overlay-turns dsv-scope-strip" role="group" aria-label={t('scope.choose')} ref={stripRef} onScroll={syncEdges}
     onPointerDownCapture={()=>{pointer.current=true}} onPointerUpCapture={()=>{pointer.current=false}} onPointerCancelCapture={()=>{pointer.current=false}}
     onKeyDownCapture={()=>{pointer.current=false}} style={{'--dsv-turn-slots':slots} as React.CSSProperties}>
     {result.turns.map(v=>{const is=picked.has(v.turnId),n=result.counts[v.turnId]||0,here=!!active?.has(v.turnIndex)
      const label=fillTemplate(t('scope.turn'),{n:v.turnIndex})
      const aria=fillTemplate(t(here?'scope.turnLabelHere':'scope.turnLabel'),{n:v.turnIndex,count:n})
      const loc=locateLabel(v.turnIndex)
      return <span key={v.turnId} className={'dsv-scope-pair '+(is?'is-picked':'')} data-turn-picked={is?'true':'false'}>
       <button type="button" className={'dsv-turn-chip dsv-scope-choice '+(is?'is-active':'')+(here?' is-camera-here':'')}
        data-turn-scope-id={v.turnId} data-turn-index={v.turnIndex} data-count={n} data-camera-here={here?'true':'false'} data-turn-camera-here={here?'true':'false'} data-turn-selected={is?'true':'false'}
        aria-pressed={is} aria-label={aria} onFocus={e=>reveal(e.currentTarget)} onClick={()=>set(toggleTurnScope(r,v.turnId))}>
        <span className="dsv-turn-check" aria-hidden="true" data-turn-check="">{is?'✓':''}</span>
        <span className="dsv-turn-chip-text" data-turn-chip-label="">{label}</span>
        <span className="dsv-turn-chip-count" data-turn-chip-count="">{scopeCountLabel(n,t)}</span>
        <span className="dsv-turn-here" aria-hidden="true" data-turn-camera-dot={here?'true':'false'} />
       </button>
       {locate?<>
        <span className="dsv-scope-sep" aria-hidden="true" />
        <button type="button" className="dsv-scope-locate" data-turn-locate={v.turnId} data-turn-index={v.turnIndex}
         aria-label={loc} title={loc} onFocus={e=>{reveal(e.currentTarget);setLocateTip(loc)}} onBlur={()=>setLocateTip(null)}
         onMouseEnter={()=>setLocateTip(loc)} onMouseLeave={()=>setLocateTip(null)} onClick={()=>locate(v.turnId)}>
         <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10" cy="10" r="5"/><circle cx="10" cy="10" r="1.4" fill="currentColor" stroke="none"/><path d="M10 1v4m0 10v4M1 10h4m10 0h4"/></svg><span>{t('scope.locateShort')}</span>
        </button>
       </>:null}
      </span>})}
    </div>
    {rail.fits&&rail.arrows?<button type="button" data-turn-rail-next="" disabled={!edges.right} aria-label={t('scope.next')} title={t('scope.next')} onKeyDown={arrowKeys} onClick={()=>scrollPage(1)}>›</button>:null}
   </div>
   <div className="dsv-scope-notes">
    <span className="dsv-scope-legend" data-turn-count-note="">{t('scope.countNote')}</span>
    {locate?<span className="dsv-scope-legend" data-turn-locate-note="">{t('scope.locateNote')}</span>:null}
    {locate&&locateTip?<span className="dsv-scope-tip" role="tooltip" data-turn-locate-tip="">{locateTip}</span>:null}
    {result.gaps.map(g=><span key={g.after} data-turn-gap={g.skipped.join(',')}>{gapText(g,t)}</span>)}
    {result.sources.map(h=><span key={h.from+':'+h.to} data-turn-source={h.from}>{fillTemplate(t('scope.source'),{from:h.from,to:h.to})}</span>)}
   </div>
 </div>
}
export function ScopedEmpty({result,t,category,onTypes,onTurns,overlay}:{result:ScopedResult;t:T;category:string;onTypes:()=>void;onTurns:()=>void;overlay?:boolean}){
 const expired=!result.shown.length;const indices=result.shown.map(t=>t.turnIndex).join('、')
 return <div className={overlay?'dsv-overlay-empty dsv-scope-empty':'dsv-fish-empty dsv-scope-empty'} data-overlay-ui onPointerDown={e=>e.stopPropagation()} data-scope-empty="" data-empty-reason={expired?'scope-expired':'scope-zero'} role="status" tabIndex={-1}><strong>{expired?t('scope.expired'):fillTemplate(t('scope.none'),{n:indices,category})}</strong><div className="dsv-scope-empty-actions">
 {!expired?<button type="button" className="dsv-btn" data-scope-show-types onClick={onTypes}>{t('scope.showTypes')}</button>:null}
 <button type="button" className="dsv-btn" data-scope-show-turns onClick={onTurns}>{expired?t('scope.restore'):t('scope.showTurns')}</button></div></div>
}
