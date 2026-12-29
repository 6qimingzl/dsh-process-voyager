import * as React from 'react'
import type {ScopedResult} from '../../core/turnScope.ts'
import type {T} from './parts.tsx'
import {pushEscapeLayer} from '../escapeStack.ts'

/** The label describes the committed intersection. Never guesses an interval
 * across skipped turns. The picker still lists every individual selected turn. */
export function rangeLabel(result:Pick<ScopedResult,'range'|'shown'|'turns'>,lang:'zh'|'en'):string {
 const en=lang==='en',ns=result.shown.map(t=>t.turnIndex)
 if(result.range.mode==='all'){
  if(result.turns.length===1)return en?'Turn '+result.turns[0].turnIndex:'第 '+result.turns[0].turnIndex+' 轮'
  return en?'All turns':'全部轮次'
 }
 if(!ns.length)return en?'No turns selected':'未选择轮次'
 if(ns.length<=3)return en?(ns.length===1?'Turn ':'Turns ')+ns.join(', '):'第 '+ns.join('、')+' 轮'
 return en?ns.length+' turns selected':'已选 '+ns.length+' 轮'
}

/** A top-layer filter sheet, NOT a second filter state. Changing a type or
 * turn is immediate. Opening or dismissing the sheet neither pans nor resets
 * selection, and it occupies no additional space in the underlying reading view. */
export function MapFilterBar({result,lang,t,onReset,children}:{
 result:ScopedResult;lang:'zh'|'en';t:T;onReset:()=>void;children:(dismiss:()=>void)=>React.ReactNode
}){
 const en=lang==='en',openLabel=en?'Filter path':'筛选步骤',closeLabel=en?'Done':'完成'
 const [open,setOpen]=React.useState(false)
 const trigger=React.useRef<HTMLButtonElement>(null),dialog=React.useRef<HTMLDialogElement>(null),title=React.useRef<HTMLHeadingElement>(null)
 const dismiss=React.useCallback(()=>{
  if(dialog.current?.open&&typeof dialog.current.close==='function')dialog.current.close()
  setOpen(false);trigger.current?.focus({preventScroll:true})
 },[])
 React.useLayoutEffect(()=>{
  if(!open)return
  const el=dialog.current,anchor=trigger.current
  if(!el||!anchor)return
  const sync=()=>{const a=anchor.getBoundingClientRect(),b=el.getBoundingClientRect(),pad=8
   const x=Math.max(pad,Math.min(a.left,window.innerWidth-b.width-pad))
   const y=a.bottom+6+b.height<=window.innerHeight-pad?a.bottom+6:Math.max(pad,Math.min(a.top-b.height-6,window.innerHeight-b.height-pad))
   el.style.left=x+'px';el.style.top=y+'px'
  }
  // Electron/Edge targets support native dialog. Leave the same keyboard
  // controls reachable in older embedding engines with an inline open dialog.
  if(typeof el.showModal==='function')el.showModal();else el.setAttribute('open','')
  sync();title.current?.focus({preventScroll:true})
  const pop=pushEscapeLayer(dismiss,'map-filters'),ro=typeof ResizeObserver==='undefined'?null:new ResizeObserver(sync)
  ro?.observe(el);window.addEventListener('resize',sync)
  return()=>{pop();ro?.disconnect();window.removeEventListener('resize',sync);if(el.open&&typeof el.close==='function')el.close()}
 },[open,dismiss])
 // Older embedded surfaces may not have a native top layer. Do not hide
 // working controls behind an opener that cannot present them.
 if(typeof HTMLDialogElement==='undefined'||typeof HTMLDialogElement.prototype.showModal!=='function')return <div className="dsv-map-legacy-filters" role="group" aria-label={openLabel} data-overlay-ui>{children(()=>{})}</div>
 const filtered=result.range.mode==='selected'||result.filter!=='all'
 const type=result.filter==='all'?(en?'All types':'全部类型'):t('filter.'+result.filter)
 const desc=rangeLabel(result,lang)+' · '+type
 return <div className="dsv-map-filterbar" data-map-filter-bar="" data-overlay-ui>
  <button type="button" className="dsv-map-filter-trigger" data-map-filter-open="" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)} ref={trigger}>
   <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round"><path d="M3 6h4m4 0h6M3 14h9m4 0h1"/><circle cx="9" cy="6" r="2"/><circle cx="14" cy="14" r="2"/></svg>
   <strong>{openLabel}</strong><span data-map-filter-summary="">{desc}</span>
  </button>
  {filtered?<button type="button" className="dsv-map-clear" data-map-clear="" onClick={()=>{trigger.current?.focus({preventScroll:true});onReset()}}>{en?'Clear filters':'清除筛选'}</button>:null}
  {open?<dialog ref={dialog} className="dsv-map-filter-sheet" data-map-filter-sheet="" aria-label={openLabel} onCancel={e=>{e.preventDefault();dismiss()}} onKeyDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(e.target!==e.currentTarget)return;const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dismiss()}}>
    <div className="dsv-map-filter-sheet-head"><h3 tabIndex={-1} ref={title}>{openLabel}</h3><button type="button" className="dsv-btn" data-map-filter-done="" onClick={dismiss}>{closeLabel}</button></div>
    <div className="dsv-map-filter-sheet-body"><strong className="dsv-map-type-heading">{en?'Which steps to include':'显示哪些步骤'}</strong>{children(dismiss)}</div>
   </dialog>:null}
 </div>
}
