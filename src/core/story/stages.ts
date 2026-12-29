import type {IntentUnit, SessionJourney, ToolActivity} from '../types.ts'
import {stageGoalSeqs} from '../presentationStages.ts'
import {toolOutcomeFacts, type ToolOutcomeFacts} from '../summarizer/narrative.ts'
import {storyRows, turnStoryEvidence, usableStoryEvidence, type StoryHostEvidence} from './stageEvidence.ts'

export interface StoryCall {
  callId:string; unitId:string; stepId:string; seq:number; resultSeq?:number
  category:ToolActivity['intentCategory']
  outcome:ToolOutcomeFacts['outcome']
  approval?:ToolOutcomeFacts['approval']
}
export interface StoryStage {
  id:string; lane:number; goalSeq:number; unitIds:string[]; from:number; through:number
  /** An evidence badge only. Never a reason to group or split work, or a user-facing purpose. */
  kind:'activity'|'change'|'check'|'decision'|'delegation'
  /** Absent for an ordinary evidence bucket. Grouping by itself does not produce a main-path node. */
  relation?:'purpose'|'linked-attempts'
  operations:StoryCall[][]
}
export interface StoryIndex {
  sessionId:string; turnId:string; turnIndex:number; revision:number; currentGoal:number; goalSeqs:readonly number[]
  /** Ephemeral call equivalence, not a recovery or purpose relation. */
  repeatOf:ReadonlyMap<string,string>
  span:ReadonlyMap<string,readonly [number,number]>
  stages:StoryStage[]; byUnit:ReadonlyMap<string,StoryStage>; unavailable:string[]
}
export interface StoryBoundaries {
  /** Already admitted same-purpose neighbors; not bare identifiers from a model. */
  joins?:ReadonlyMap<string,{prevId:string}>
  /** Explicit new goal, work object, or deliverable. */
  breaks?:ReadonlySet<string>
  evidence?:StoryHostEvidence
}
function badge(u:IntentUnit,calls:readonly ToolActivity[]):StoryStage['kind'] {
  if(u.hasUserWait||u.status==='waiting_user'||calls.some(t=>t.approval||t.intentCategory==='ask_user'))return 'decision'
  if(calls.some(t=>t.coordination||t.intentCategory==='subagent'))return 'delegation'
  if(u.fileChanges.length||calls.some(t=>t.intentCategory==='edit'))return 'change'
  if(calls.some(t=>t.intentCategory==='test'||t.intentCategory==='build'))return 'check'
  return 'activity'
}

/** Link a later *attempt* only when its whole evidence bucket points to one earlier,
 * independently identified operation. A new test on the same file is insufficient.
 * A multi-purpose edit between failure and retry remains at its own evidence address. */
function relatedAttempts(rows:ReturnType<typeof storyRows>,repeats:ReadonlyMap<string,string>) {
  const operation=(calls:readonly ToolActivity[])=>{
    const first=calls[0],key=first&&(repeats.get(first.toolCallId)??first.toolCallId)
    return key&&calls.every(t=>(repeats.get(t.toolCallId)??t.toolCallId)===key)?key:undefined
  }
  const target=new Map<string,string|null>(),incoming=new Map<string,string>()
  for(const {unit,calls} of rows){
    if(!calls||!operation(calls))continue
    const owned=new Set(calls.map(t=>t.toolCallId))
    for(const r of unit.recoveryEvidence??[]) {
      if(!r.errorToolCallId||!owned.has(r.errorToolCallId))continue
      const linked=[...(r.recoveryReceiptVersion===1&&r.recovered?r.evidenceToolCallIds:[]),
        ...(r.neutralRetry?[r.neutralRetry.toolCallId]:[])]
      for(const id of linked){const prior=target.get(id);target.set(id,prior===undefined||prior===unit.unitId?unit.unitId:null)}
    }
  }
  for(const {unit,calls} of rows){
    if(!calls?.length||!operation(calls))continue
    const id=target.get(calls[0].toolCallId)
    if(id&&calls.every(t=>target.get(t.toolCallId)===id))incoming.set(unit.unitId,id)
  }
  return incoming
}

/** No inference from tool categories, filenames, chronology or a failed command.
 * Units without a trusted relation keep their own address and can be displayed
 * together in the expandable operations record, never as guessed milestones. */
export function indexStory(j:SessionJourney,turnId:string,options:StoryBoundaries={}):StoryIndex|undefined {
  const turns=j.turns.filter(t=>t.turnId===turnId)
  if(turns.length!==1)return
  const turn=turns[0],cuts=stageGoalSeqs(j,turn),rows=storyRows(j,turn,cuts)
  const host=options.evidence
  const parts=host?.sessionId===j.sessionId&&host.revision===j.latestSeq&&Array.isArray(host.turns)
    ?host.turns.filter(t=>t.turnId===turnId):[]
  const part=host===undefined?turnStoryEvidence(turnId,rows):parts.length===1?parts[0]:undefined
  const {neighbors,repeats}=usableStoryEvidence(rows,part),attempts=relatedAttempts(rows,repeats)
  const byUnit=new Map<string,StoryStage>(),span=new Map<string,readonly [number,number]>()
  const result:StoryIndex={sessionId:j.sessionId,turnId,turnIndex:turn.turnIndex,revision:j.latestSeq,
    currentGoal:cuts.at(-1)??0,goalSeqs:cuts,span,repeatOf:repeats,stages:[],byUnit,unavailable:[]}
  const groups=new Map<StoryStage,Map<string,StoryCall[]>>()
  let prev:IntentUnit|undefined,lane=0
  for(const {unit:u,calls,goal,isolated} of rows) {
    if(!calls){result.unavailable.push(u.unitId);prev=undefined;continue}
    const [start,end]=u.seqRange,previous=prev&&byUnit.get(prev.unitId)
    const neighbor=!!prev&&neighbors.get(u.unitId)===prev.unitId
    const boundary=!!options.breaks?.has(u.unitId)
    if(!neighbor||boundary)lane++
    const joined=!boundary&&!isolated&&previous&&neighbor&&options.joins?.get(u.unitId)?.prevId===prev!.unitId
    const attempt=attempts.get(u.unitId),earlier=attempt?byUnit.get(attempt):undefined
    let stage=joined?previous:undefined
    if(stage)stage.relation='purpose'
    // Same scope and no intervening explicit break are necessary but never sufficient.
    if(!stage&&earlier&&!isolated&&earlier.lane===lane&&
      earlier.goalSeq===goal&&earlier.through<start){
      stage=earlier;stage.relation??='linked-attempts'
    }
    if(!stage){
      stage={id:JSON.stringify([j.sessionId,turnId,goal,u.unitId]),kind:badge(u,calls),goalSeq:goal,lane,
        from:start,through:end,unitIds:[],operations:[]}
      result.stages.push(stage);groups.set(stage,new Map())
    }
    stage.through=end;stage.unitIds.push(u.unitId);byUnit.set(u.unitId,stage);span.set(u.unitId,[start,end])
    const counts=groups.get(stage)!
    for(const t of calls) {
      const {outcome,approval}=toolOutcomeFacts(t),key=repeats.get(t.toolCallId)??t.toolCallId
      const call:StoryCall={callId:t.toolCallId,unitId:u.unitId,stepId:t.stepId,seq:t.seq,
        ...(t.resultSeq===undefined?{}:{resultSeq:t.resultSeq}),category:t.intentCategory,outcome,...(approval?{approval}:{})}
      const group=counts.get(key)
      if(group)group.push(call)
      else{const members=[call];counts.set(key,members);stage.operations.push(members)}
    }
    prev=u
  }
  return result
}

/** Optional neutral operations drawer. The caller passes only visible, selected
 * records not already represented by a semantic chapter. Equal IDs may compress
 * into a multiplier because each invocation remains navigable, not because these
 * actions had a shared purpose. Never merge across unselected or meaningful work. */
export function foldedStoryRecords(index:StoryIndex,rawOnly:ReadonlySet<string>):StoryCall[][] {
  const out:StoryCall[][]=[]
  const groups=new Map<string,StoryCall[]>()
  let lane:number|undefined,goal:number|undefined
  const ordered=[...index.byUnit.entries()].sort(([a],[b])=>index.span.get(a)![0]-index.span.get(b)![0])
  const calls=new Map<string,StoryCall[]>()
  for(const s of index.stages)for(const run of s.operations)for(const t of run){
    let list=calls.get(t.unitId)
    if(!list){list=[];calls.set(t.unitId,list)}
    list.push(t)
  }
  for(const [id,s] of ordered){
    if(!rawOnly.has(id)){groups.clear();lane=undefined;continue}
    if(lane!==s.lane||goal!==s.goalSeq)groups.clear()
    lane=s.lane;goal=s.goalSeq
    const items=calls.get(id)??[]
    items.sort((a,b)=>a.seq-b.seq)
    for(const t of items){
      const key=index.repeatOf.get(t.callId)??t.callId,found=groups.get(key)
      if(found)found.push(t)
      else{const set=[t];groups.set(key,set);out.push(set)}
    }
  }
  return out
}
