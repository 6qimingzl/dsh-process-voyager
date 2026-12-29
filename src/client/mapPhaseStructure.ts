import type {FishboneNode} from '../core/fishbone.ts'
import {resolveTurnOutcome,type SessionJourney} from '../core/types.ts'
export type PhaseTurnMarker={turn:number;turnId:string;kind:'interrupted'|'aborted'|'failed'|'incomplete';text:string;textEn:string;anchorId:string}
type TurnRef={turnId:string;turnIndex:number}
/** Only actual visible terminal structures within the selected turn scope
 * license an extra reading marker. Never borrow a neighboring waypoint or
 * cached AI narrative; an abnormal earlier turn is independent of what a
 * later command, retry or turn reports. This is not an additional category
 * hit and doesn't expose a goal, command, response body, or hidden text. */
export function mapPhaseTurnMarkers(journey:SessionJourney,shown:readonly TurnRef[],visible:readonly FishboneNode[]):Map<number,PhaseTurnMarker>{
 const out=new Map<number,PhaseTurnMarker>()
 // Keep duplicates ambiguous, including two refs sharing only their number.
 function unique<T,K>(rows:readonly T[],key:(row:T)=>K){
  const index=new Map<K,T|null>()
  for(const row of rows){const k=key(row);index.set(k,index.has(k)?null:row)}
  return index
 }
 const scopedIds=unique(shown,t=>t.turnId),scopedTurns=unique(shown,t=>t.turnIndex)
 const ids=unique(journey.turns,t=>t.turnId),turns=unique(journey.turns,t=>t.turnIndex)
 const anchors=unique(visible,n=>n.id)
 for(const ref of shown){
  if(!ref.turnId||!Number.isSafeInteger(ref.turnIndex)||ref.turnIndex<1||
     scopedIds.get(ref.turnId)!==ref||scopedTurns.get(ref.turnIndex)!==ref)continue
  const turn=ids.get(ref.turnId)
  if(!turn||turns.get(ref.turnIndex)!==turn)continue
  const expected=journey.turns.at(-1)===turn?'goal':'waypoint'
  const id=expected+':'+turn.turnId,anchor=anchors.get(id)
  if(!anchor||anchor.kind!==expected||anchor.turnIndex!==ref.turnIndex||anchor.unitIds.length!==0)continue
  const r=resolveTurnOutcome(turn,journey)
  const base={turn:ref.turnIndex,turnId:ref.turnId,anchorId:id}
  switch(r.state){
   case 'interrupted':out.set(ref.turnIndex,{...base,kind:'interrupted',text:'本轮已中断',textEn:'This turn was interrupted'});break
   case 'aborted':out.set(ref.turnIndex,{...base,kind:'aborted',text:'本轮已中止',textEn:'This turn was stopped'});break
   case 'failed':out.set(ref.turnIndex,{...base,kind:'failed',text:'本轮未完成',textEn:'This turn ended without completion'});break
   case 'incomplete':out.set(ref.turnIndex,{...base,kind:'incomplete',text:'本轮结束状态未记录（未确认完成）',textEn:'This turn has no verified completion'});break
  }
 }
 return out
}

