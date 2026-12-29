import type {IntentUnit, SessionJourney, ToolActivity, TurnJourney} from '../types.ts'
import {getToolRecoveryIdentity, sameExecutionScope, sameRecoveryOperation} from '../facts.ts'
import {stageGoalSeqs} from '../presentationStages.ts'
import {control} from '../coordination.ts'

/** Request-local witnesses only. No command, arguments, path, identity digest, text,
 * implicit success, or permission to read the tools behind these IDs. Never cached. */
export interface StoryHostEvidence {
  sessionId:string
  revision:number
  turns:StoryTurnEvidence[]
}
export interface StoryTurnEvidence {
  turnId:string
  /** Adjacent unit IDs with an identical executor, workspace and goal. Not a purpose link. */
  neighbors:[string,string][]
  /** Groups of exact original call IDs. A different execution always has its own ID. */
  repeats:string[][]
}
interface Row {unit:IntentUnit; calls:ToolActivity[]|undefined; goal:number; isolated:boolean}
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0

function sameObservedOwner(a:ToolActivity,b:ToolActivity) {
  return a.parentSessionId===b.parentSessionId && a.runId===b.runId && sameExecutionScope(a,b)
}

// The reducer can carry several lifecycle observations for one call. Identity
// collisions are left in the ordinary evidence view; they cannot contribute a multiplier.
function ownedCalls(u:IntentUnit) {
  const ids=new Set(u.toolCallIds),steps=new Set(u.stepIds),calls=new Map<string,ToolActivity>()
  for(const t of u.tools??[]) {
    if(!t.toolCallId || !ids.has(t.toolCallId) || !steps.has(t.stepId) ||
       t.sessionId!==u.sessionId || t.turnId!==u.turnId || (t.unitId!==undefined&&t.unitId!==u.unitId) ||
       !positive(t.seq)||t.seq<u.seqRange[0]||t.seq>u.seqRange[1] ||
       (t.resultSeq!==undefined&&(!positive(t.resultSeq)||t.resultSeq<=t.seq||t.resultSeq>u.seqRange[1])))return
    const prev=calls.get(t.toolCallId)
    if(prev&&(prev.stepId!==t.stepId||prev.seq!==t.seq||prev.toolName!==t.toolName||
       prev.intentCategory!==t.intentCategory||!sameObservedOwner(prev,t)||
       (prev.resultSeq!==undefined&&t.resultSeq===prev.resultSeq&&prev.isError!==undefined&&
         t.isError!==undefined&&prev.isError!==t.isError)))return
    if(!prev||(t.resultSeq??t.seq)>(prev.resultSeq??prev.seq)||
       (t.resultSeq===prev.resultSeq&&t.endedAt!==undefined))calls.set(t.toolCallId,t)
  }
  if(calls.size===ids.size)return [...calls.values()].sort((a,b)=>a.seq-b.seq)
}

export function storyRows(j:SessionJourney,turn:TurnJourney,cuts=stageGoalSeqs(j,turn)):Row[] {
  const duplicates=new Set<string>(),seen=new Set<string>(),owners=new Map<string,string>()
  for(const u of turn.units) {
    if(seen.has(u.unitId))duplicates.add(u.unitId)
    seen.add(u.unitId)
    for(const id of u.toolCallIds) {
      const prev=owners.get(id)
      if(prev!==undefined&&prev!==u.unitId){duplicates.add(prev);duplicates.add(u.unitId)}
      owners.set(id,u.unitId)
    }
  }
  let cut=0
  return [...turn.units].sort((a,b)=>a.seqRange[0]-b.seqRange[0]).map(unit=>{
    const [start,end]=unit.seqRange
    while(cut<cuts.length&&cuts[cut]<=start)cut++
    const valid=unit.unitId&&!duplicates.has(unit.unitId)&&unit.sessionId===j.sessionId&&unit.turnId===turn.turnId&&
      positive(start)&&positive(end)&&end>=start&&end<=j.latestSeq&&!(cuts[cut]<=end)
    const calls=valid?ownedCalls(unit):undefined
    const first=calls?.[0]
    const isolated=!first||unit.hasUserWait||unit.status==='waiting_user'||calls!.some(t=>{
      // A passive status query belongs to its caller. Complete subjects/args
      // are still required to count exact repeats; a launch/send or consent
      // request is a separate branch or decision and is never compacted as polling.
      const c=control(t),poll=c==='query'||c==='wait'||c==='timeout'
      return t.isBackground||!!t.approval||((!!t.coordination||t.intentCategory==='subagent')&&!poll)||
        t.intentCategory==='ask_user'||!sameObservedOwner(first,t)
    })
    return {unit,calls,goal:cuts[cut-1]??0,isolated}
  })
}
function mayContinue(prev:Row|undefined,row:Row):boolean {
  return !!prev&&!prev.isolated&&!row.isolated&&prev.goal===row.goal&&
    prev.unit.seqRange[1]<row.unit.seqRange[0]&&
    !!prev.calls?.length&&!!row.calls?.length&&sameObservedOwner(prev.calls[0],row.calls[0])
}

/** Build at the snapshot boundary, before JSON discards the host's nonenumerable
 * scope/operation metadata. Grouping uses the native receipt identity comparer;
 * even a complete repeated operation is not itself evidence of recovery. */
export function turnStoryEvidence(turnId:string,rows:Row[]):StoryTurnEvidence {
  const neighbors:[string,string][]=[],repeats:string[][]=[]
  let prev:Row|undefined
  const ops=new Map<string,{first:ToolActivity;ids:string[]}>()
  for(const row of rows) {
    const fullyScoped=!!row.calls?.length&&row.calls.every(t=>!!getToolRecoveryIdentity(t))
    const next=fullyScoped&&mayContinue(prev,row)&&prev!.calls!.every(t=>!!getToolRecoveryIdentity(t))
    if(next)neighbors.push([prev!.unit.unitId,row.unit.unitId])
    else ops.clear()
    // Independent or ambiguous actors never have a repeated-operation claim.
    if(fullyScoped&&!row.isolated)for(const t of row.calls!) {
      const identity=getToolRecoveryIdentity(t)!
      if(!identity.complete)continue
      // This private transient key is never placed on a public record.
      const key=JSON.stringify([t.intentCategory,identity])
      const group=ops.get(key)
      if(group&&sameObservedOwner(group.first,t)&&sameRecoveryOperation(group.first,t)){
        group.ids.push(t.toolCallId)
        if(group.ids.length===2)repeats.push(group.ids)
      } else ops.set(key,{first:t,ids:[t.toolCallId]})
    }
    prev=row
  }
  return {turnId,neighbors,repeats}
}

export function snapshotStoryEvidence(j:SessionJourney):StoryHostEvidence {
  return {sessionId:j.sessionId,revision:j.latestSeq,turns:j.turns.flatMap(t=>{
    const part=turnStoryEvidence(t.turnId,storyRows(j,t))
    return part.neighbors.length||part.repeats.length?[part]:[]
  })}
}

/** Restrict wire handles to this precise, current projection. Do not reconstruct
 * identity from filenames or the client-side default sameExecutionScope. */
export function usableStoryEvidence(rows:Row[],part?:StoryTurnEvidence) {
  const neighbors=new Map<string,string>(),repeats=new Map<string,string>()
  if(!part||!Array.isArray(part.neighbors)||!Array.isArray(part.repeats))return {neighbors,repeats}
  const claims=new Map<string,string>()
  for(const pair of part.neighbors){
    if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||typeof pair[1]!=='string'||claims.has(pair[1]))return {neighbors:new Map<string,string>(),repeats:new Map<string,string>()}
    claims.set(pair[1],pair[0])
  }
  const allowed=new Map<string,{t:ToolActivity;lane:number}>()
  let lane=0,prev:Row|undefined
  for(const row of rows){
    if(mayContinue(prev,row)&&claims.get(row.unit.unitId)===prev!.unit.unitId)neighbors.set(row.unit.unitId,prev!.unit.unitId)
    else lane++
    if(!row.isolated)for(const t of row.calls??[])allowed.set(t.toolCallId,{t,lane})
    prev=row
  }
  for(const group of part.repeats){
    if(!Array.isArray(group)||group.length<2||group.length>allowed.size)continue
    const first=allowed.get(group[0]),seen=new Set<string>()
    if(!first||!group.every(id=>{
      const curr=allowed.get(id)
      if(!curr||seen.has(id)||repeats.has(id)||curr.lane!==first.lane||
          curr.t.toolName!==first.t.toolName||curr.t.intentCategory!==first.t.intentCategory)return false
      seen.add(id);return true
    }))continue
    for(const id of group)repeats.set(id,group[0])
  }
  return {neighbors,repeats}
}
