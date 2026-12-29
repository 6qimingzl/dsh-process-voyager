import type {SessionJourney} from '../core/types.ts'
import {currentMapRequest} from './mapTurnRequest.ts'
type Ref={turnId:string;turnIndex:number}
export type GoalBoundary='updated-request'|'repeated-request'
/** Public user statements, not model-inferred intent. Never use filenames,
 * summaries or task keywords as evidence that a requirement changed. A repeated
 * statement is only about literal wording; it does not resume/finish older work. */
export function scopedGoalBoundaries(j:SessionJourney,shown:readonly Ref[]):Map<number,GoalBoundary>{
 const out=new Map<number,GoalBoundary>()
 if(!j.sessionId||!Number.isSafeInteger(j.latestSeq)||!Array.isArray(j.publicGoalTrail))return out
 // Only the bounded host trail is eligible. A gap, ambiguity or hidden round
 // breaks the chain. Never copy text from a hidden round into the reading index.
 const trail=j.publicGoalTrail
 if(trail.length>16)return out
 const byId=new Map(j.turns.map(t=>[t.turnId,t])),byScope=new Map(shown.map(t=>[t.turnId,t]))
 if(byId.size!==j.turns.length||new Set(j.turns.map(t=>t.turnIndex)).size!==j.turns.length||byScope.size!==shown.length||new Set(shown.map(t=>t.turnIndex)).size!==shown.length)return out
 const seen=new Map<string,number>();let previous:string|undefined,lastSeq=0,lastTurn:number|undefined
 for(const entry of trail){
  if(!entry||typeof entry.seq!=='number'||!Number.isSafeInteger(entry.seq)||entry.seq<=lastSeq||entry.seq>j.latestSeq||entry.sessionId!==j.sessionId||entry.truncated)return new Map()
  lastSeq=entry.seq
  const turn=byId.get(entry.turnId),ref=byScope.get(entry.turnId),g=turn?.publicUserGoal
  if(!turn||!ref||ref.turnIndex!==turn.turnIndex||!g||g.seq!==entry.seq||g.text!==entry.text||g.sessionId!==entry.sessionId||g.turnId!==entry.turnId){seen.clear();previous=undefined;lastTurn=undefined;continue}
  const verified=currentMapRequest(j,[ref]);if(!verified){seen.clear();previous=undefined;lastTurn=undefined;continue}
  if(lastTurn!==undefined&&turn.turnIndex!==lastTurn+1){seen.clear();previous=undefined}
  if(seen.has(verified.text)&&verified.text!==previous)out.set(turn.turnIndex,'repeated-request')
  else if(turn.units.some(u=>u.sessionId===j.sessionId&&u.turnId===turn.turnId&&
   (u.tools??[]).some(c=>c.sessionId===j.sessionId&&c.turnId===turn.turnId&&(c.unitId===undefined||c.unitId===u.unitId)&&Number.isSafeInteger(c.seq)&&c.seq>0&&c.seq<entry.seq)))out.set(turn.turnIndex,'updated-request')
  seen.set(verified.text,turn.turnIndex);previous=verified.text;lastTurn=turn.turnIndex
 }
 return out
}
