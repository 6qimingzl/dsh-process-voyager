import {filterFishboneResult, type FishboneNode, type FishboneFilter, type FishboneFilterResult} from './fishbone.ts'
import type {SummaryLevel,TurnJourney} from './types.ts'

export type TurnScope = { mode:'all' } | { mode:'selected'; ids:string[] }
export const ALL_TURNS: TurnScope = Object.freeze({mode:'all'})
export interface TurnRef {turnId:string;turnIndex:number}
export const scopeKey=(s:TurnScope)=>s.mode==='all'?'all':JSON.stringify([...s.ids].sort())
export function reconcileTurnScope(s:TurnScope, turns:readonly TurnRef[]):TurnScope {
 if(s.mode==='all')return s
 const valid=new Set(turns.map(t=>t.turnId)), ids=[...new Set(s.ids)].filter(id=>valid.has(id)).sort()
 return ids.length===s.ids.length && ids.every((v,i)=>v===s.ids[i]) ? s : {mode:'selected',ids}
}
export function toggleTurnScope(s:TurnScope, turnId:string):TurnScope{
 if(s.mode==='all')return {mode:'selected',ids:[turnId]}
 if(!s.ids.includes(turnId))return {mode:'selected',ids:[...s.ids,turnId].sort()}
 const ids=s.ids.filter(id=>id!==turnId);return ids.length?{mode:'selected',ids}:ALL_TURNS
}
export interface TurnGap {before:number;after:number;skipped:number[]}
export interface SourceHint {from:number;to:number}
export interface ScopedResult extends FishboneFilterResult {
 range:TurnScope;turns:TurnRef[];counts:Record<string,number>;shown:TurnRef[];gaps:TurnGap[];sources:SourceHint[]
}
export function scopedFishbone(nodes:FishboneNode[],turns:readonly TurnRef[],range:TurnScope,filter:FishboneFilter,level:SummaryLevel,factsOnly:boolean):ScopedResult{
 const rangeNow=reconcileTurnScope(range,turns), ordered=[...turns].sort((a,b)=>a.turnIndex-b.turnIndex)
 const byId=new Map(nodes.map(n=>[n.id,n])),byIndex=new Map(ordered.map(t=>[t.turnIndex,t]))
 const requested=rangeNow.mode==='all'?null:new Set(rangeNow.ids),shown=ordered.filter(t=>!requested||requested.has(t.turnId))
 const numbers=new Set(shown.map(t=>t.turnIndex)),full=filterFishboneResult(nodes,filter,level,factsOnly)
 const counts:Record<string,number>=Object.create(null)
 for(const t of ordered)counts[t.turnId]=0
 for(const id of full.hitIds){const n=byId.get(id),t=n&&byIndex.get(n.turnIndex);if(t)counts[t.turnId]++}
 const gaps:TurnGap[]=[];for(let i=1;i<shown.length;i++){const a=shown[i-1].turnIndex,b=shown[i].turnIndex,skipped=ordered.filter(t=>t.turnIndex>a&&t.turnIndex<b).map(t=>t.turnIndex);if(skipped.length)gaps.push({before:a,after:b,skipped})}
 const fields={range:rangeNow,turns:ordered,shown,counts,gaps,sources:[] as SourceHint[]}
 if(!requested)return {...full,...fields}
 const hitIds=full.hitIds.filter(id=>numbers.has(byId.get(id)!.turnIndex)), hits=new Set(hitIds)
 const hitNodes=hitIds.map(id=>byId.get(id)!),hitTurns=new Set(hitNodes.map(n=>n.turnIndex)),needed=new Set<string>()
 const note=(from:number,to:number)=>{if(from>0&&from!==to&&!fields.sources.some(h=>h.from===from&&h.to===to))fields.sources.push({from,to})}
 const anchors=new Map<number,FishboneNode>(),wp=new Map<number,FishboneNode>()
 for(const n of nodes){if(n.kind==='topic_reset')anchors.set(n.turnIndex,n);if(n.kind==='waypoint')wp.set(n.turnIndex,n)}
 const prev=new Map(ordered.slice(1).map((t,i)=>[t.turnIndex,ordered[i].turnIndex]))
 if(filter==='all')for(const n of full.nodes){if(numbers.has(n.turnIndex)&&n.kind!=='unit')needed.add(n.id)}
 for(const n of hitNodes){
  if(n.isBranch&&n.attachTo){const p=byId.get(n.attachTo);if(p){if(p.turnIndex===n.turnIndex)needed.add(p.id);else note(p.turnIndex,n.turnIndex)}}
  const a=anchors.get(n.turnIndex);if(a&&filter!=='all')needed.add(a.id)
  else if(!a&&prev.has(n.turnIndex)){const p=wp.get(prev.get(n.turnIndex)!);if(p&&!numbers.has(p.turnIndex))note(p.turnIndex,n.turnIndex)}
 }
 if(filter!=='all')for(const n of nodes)if(n.kind==='goal'&&hitTurns.has(n.turnIndex))needed.add(n.id)
 let visible=filter==='all'?full.nodes.filter(n=>hits.has(n.id)||needed.has(n.id)):[...hitNodes,...nodes.filter(n=>needed.has(n.id)&&!hits.has(n.id)).sort((a,b)=>a.order-b.order)]
 if(!hitIds.length)visible=[]
 const contextIds=visible.filter(n=>!hits.has(n.id)).map(n=>n.id)
 return {...full,...fields,nodes:visible,hitIds,orderedHitIds:[...hitIds],hitCount:hitIds.length,contextIds,
  ...(filter==='error'?{errorReview:filterFishboneResult(hitNodes,filter,level,factsOnly).errorReview}:{})}
}
export const gapSeparates=(gaps:TurnGap[],a:number,b:number)=>gaps.some(g=>Math.min(a,b)<=g.before&&Math.max(a,b)>=g.after)

export function withExpandedMatches(result:ScopedResult, extras:ReadonlySet<string>, visible:FishboneNode[]):ScopedResult{
 if(result.filter!=='all'||!extras.size)return result
 const counts={...result.counts}, byIndex=new Map(result.shown.map(t=>[t.turnIndex,t.turnId]))
 const hitIds=visible.filter(n=>n.kind==='unit').map(n=>n.id)
 for(const n of visible){const id=byIndex.get(n.turnIndex);if(id&&extras.has(n.id))counts[id]=(counts[id]||0)+1}
 return {...result,nodes:visible,hitIds,orderedHitIds:hitIds,hitCount:hitIds.length,counts}
}

/** Overlay lane statistics describe matching actions only. Same-turn parents may be visible context but do not contribute. */
export function turnMatchMetrics(turns:readonly TurnJourney[],nodes:readonly FishboneNode[],r:ScopedResult) {
 const selected=new Set(r.shown.map(t=>t.turnId)),ids=new Set(r.hitIds),units=new Set(nodes.filter(n=>ids.has(n.id)).flatMap(n=>n.unitIds))
 return turns.filter(t=>selected.has(t.turnId)).map(t=>{
  const matched=t.units.filter(u=>units.has(u.unitId))
  return {turnId:t.turnId,turnIndex:t.turnIndex,units:matched,stats:{stepCount:new Set(matched.flatMap(u=>u.stepIds??[])).size,
   toolCount:new Set(matched.flatMap(u=>u.toolCallIds??[])).size,errorCount:matched.reduce((v,u)=>v+Math.max(0,u.errorCount||0),0)}}
 })
}
