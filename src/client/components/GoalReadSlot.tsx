import * as React from 'react'
import type {SnapshotResponse} from '../../core/types.ts'
import {decisionGoalDeadline} from '../../core/summarizer/semanticRequest.ts'
import {currentReadingCommit} from '../useLiveReadingGrant.ts'
import type {currentDecisionGoal} from '../decisionGoal.ts'
import {measuredGoalSlot,beginGoalSlotGap,type MeasuredGoalSlot} from '../decisionGoalLayout.ts'
type Request=ReturnType<typeof currentDecisionGoal>
type Props={snapshot:SnapshotResponse;request:Request;shown:readonly {turnId:string;turnIndex:number}[];enabled:boolean;mode:'narrow'|'panorama';lang:'zh'|'en'}
/** React renders authorized text only from the existing live reader. When that
 * read loses authority during renewal, its text and active marker are removed,
 * not hidden. The same mount may briefly keep ONLY the already measured blank
 * box. A new ungranted snapshot or another scope keeps no previous box. A weak
 * key cannot keep the source snapshot alive, and values are numeric only. */
export function GoalReadSlot({snapshot:s,request,shown,enabled,mode,lang}:Props){
 const dimensions=React.useRef(new WeakMap<SnapshotResponse,MeasuredGoalSlot>())
 const box=React.useRef<HTMLElement|null>(null),[,paint]=React.useState(0)
 const j=s.journey,turn=j.turns.at(-1),p=s.preferences
 const eligible=!!(enabled&&s.panelActive===true&&j.turnActive&&turn&&!turn.endRecorded&&turn.endedAt===undefined&&!j.catchUp&&!s.hostCapabilityWarning&&
    p.firstRunNoticeAck&&!p.factsOnly&&!p.paused&&shown.some(t=>t.turnId===turn.turnId&&t.turnIndex===turn.turnIndex)&&
    typeof document!=='undefined'&&document.visibilityState!=='hidden')
 const real=eligible&&request&&request.turnId===turn!.turnId&&request.turn===turn!.turnIndex&&decisionGoalDeadline(s)!==undefined?request:undefined
 const now=performance.now(),stored=dimensions.current.get(s),gap=eligible&&!real?beginGoalSlotGap(stored,now):undefined
 // Freeze the numeric-only cutoff as soon as the first gap is projected.
 // An unrelated render cannot restart it. No old text belongs to this record.
 if(gap&&stored!==gap&&stored?.gapUntil===undefined)dimensions.current.set(s,gap)
 React.useLayoutEffect(()=>{
  if(!eligible){dimensions.current.delete(s);return}
  if(real){
   const r=box.current?.getBoundingClientRect(),m=r&&measuredGoalSlot(r.width,r.height,decisionGoalDeadline(s),performance.now())
   if(m)dimensions.current.set(s,m);else dimensions.current.delete(s)
   return
  }
  if(!gap){dimensions.current.delete(s);return}
  const remove=()=>{dimensions.current.delete(s);const commit=currentReadingCommit();if(commit)commit(()=>paint(v=>v+1));else paint(v=>v+1)}
  const hide=()=>{if(document.visibilityState==='hidden')remove()}
  document.addEventListener('visibilitychange',hide)
  globalThis.addEventListener?.('pagehide',remove,{once:true})
  // Losing the prior read already removed its authority listener. The blank
  // geometry has its own presentation-only visibility cleanup.
  const timer=setTimeout(()=>paint(v=>v+1),Math.max(1,Math.ceil(gap.gapUntil!-performance.now())))
  return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',hide);globalThis.removeEventListener?.('pagehide',remove)}
 })
 if(!real&&!gap)return null
 const style:React.CSSProperties=mode==='panorama'?{whiteSpace:'normal',overflowWrap:'anywhere'}:{}
 const ref=(node:HTMLElement|null)=>{box.current=node}
 if(gap&&!real){
  const blank:React.CSSProperties={...style,boxSizing:'border-box',minHeight:gap.height,height:gap.height,visibility:'hidden',pointerEvents:'none',...(mode==='panorama'?{width:gap.width}:{})}
  // No live/source/turn data attributes, no labels, no text nodes, no chance to
  // be copied or focused. Keeping geometry is not a renewal of the old ticket.
  return mode==='panorama'?<span className="dsv-overlay-sub" data-p027-goal-gap="" aria-hidden="true" style={blank}/>:<p className="dsv-map-phase-summary" data-p027-goal-gap="" aria-hidden="true" style={blank}/>
 }
 if(!real)return null
 // Preserve the complete user text, including its own change marker.
 const label=real.kind==='new-direction'&&/^(?:需求变更[：:，,]|new requirement\b)/iu.test(real.text)
   ?(lang==='en'?'Turn '+real.turn:'第 '+real.turn+' 轮'):real.label
 const content=<><span className="dsv-p027-goal-label" style={{fontWeight:650,marginInlineEnd:4}}>{label}</span>{' '}<span>{real.text}</span></>
 return mode==='panorama'?<span ref={ref} className="dsv-overlay-sub" data-map-turn-request={real.turn} data-p027-goal-direction={real.kind} style={style}>{content}</span>:
   <p ref={ref} className="dsv-map-phase-summary" data-map-turn-request={real.turn} data-p027-goal-direction={real.kind}>{content}</p>
}
