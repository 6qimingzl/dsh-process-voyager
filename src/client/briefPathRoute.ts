/** R12 C: a brief's internal reference is a navigation intent, not a new
 * saved filter or an interpretation. Never normalize/truncate opaque IDs. */
import type {BriefRef} from '../core/taskBrief.ts'
import type {SessionJourney, ToolActivity} from '../core/types.ts'
import type {FishboneNode} from '../core/fishbone.ts'
import type {TurnScope} from '../core/turnScope.ts'
import {confirmedOperationReceipt} from '../core/summarizer/receiptFacts.ts'

export type BriefPathFailure = 'turn-unavailable'|'member-unavailable'|'call-unavailable'|'ambiguous'|'node-unavailable'
export interface BriefPathCall { id:string; tool:ToolActivity }
export interface BriefPathResolution {
  turnId?:string
  turnIndex:number
  nodeId?:string
  unitId?:string
  calls:BriefPathCall[]
  reason?:BriefPathFailure
}
const exactOne=<T>(items:readonly T[]):T|undefined=>items.length===1?items[0]:undefined

/**
 * Explicit references must agree on turn identity *and index*. Validate each
 * supplied call in the member that owns it. A cropped cache or a sibling
 * member with the same title never silently becomes the target. Call-only
 * references may resolve when all IDs are uniquely owned by the same member.
 */
export function resolveBriefPath(journey:SessionJourney,nodes:readonly FishboneNode[],ref:BriefRef):BriefPathResolution{
  const missing=(reason:BriefPathFailure,turnId?:string,unitId?:string):BriefPathResolution=>({turnIndex:ref.turnIndex,...(turnId?{turnId}:{}),...(unitId?{unitId}:{}),calls:[],reason})
  const turns=journey.turns.filter(t=>t.turnId===ref.turnId)
  const turn=exactOne(turns)
  if(!turn)return missing(turns.length?'ambiguous':'turn-unavailable')
  if(turn.turnIndex!==ref.turnIndex)return missing('turn-unavailable')
  const ids=[...new Set(ref.callIds??[])]
  if(ids.some(i=>typeof i!=='string'||!i))return missing('call-unavailable',turn.turnId)
  const memberMatches=ref.unitId?turn.units.filter(u=>u.unitId===ref.unitId):[]
  let member=exactOne(memberMatches)
  if(ref.unitId&&!member)return missing(memberMatches.length?'ambiguous':'member-unavailable',turn.turnId)
  if(ids.length&&!member){
    const owners=ids.map(id=>turn.units.filter(u=>u.tools?.some(t=>t.toolCallId===id)))
    if(owners.some(us=>us.length===0))return missing('call-unavailable',turn.turnId)
    if(owners.some(us=>us.length!==1)||owners.some(us=>us[0]!==owners[0][0]))return missing('ambiguous',turn.turnId)
    member=owners[0][0]
  }
  // A genuine turn reference is useful without picking a random member.
  if(!member)return {turnId:turn.turnId,turnIndex:turn.turnIndex,calls:[]}
  const calls:BriefPathCall[]=[]
  for(const id of ids){
    const all=turn.units.flatMap(u=>(u.tools??[]).filter(t=>t.toolCallId===id).map(tool=>({u,tool})))
    if(all.length>1)return missing('ambiguous',turn.turnId,member.unitId)
    if(all.length!==1||all[0].u!==member)return missing('call-unavailable',turn.turnId,member.unitId)
    calls.push({id,tool:all[0].tool})
  }
  const matching=nodes.filter(n=>n.kind==='unit'&&n.turnIndex===turn.turnIndex&&n.unitIds.includes(member!.unitId))
  const node=exactOne(matching)
  if(!node)return missing(matching.length?'ambiguous':'node-unavailable',turn.turnId,member.unitId)
  return {turnId:turn.turnId,turnIndex:turn.turnIndex,nodeId:node.id,unitId:member.unitId,calls}
}
/** New array, never modify or reuse the saved multi-select. Missing turn is
 * intentionally expired, not ALL_TURNS. */
export function temporaryBriefScope(resolution:BriefPathResolution):TurnScope{
 return {mode:'selected',ids:resolution.turnId?[resolution.turnId]:[]}
}
/** Entry guard for "locate on the path". A valid turn-only brief reference
 * opens the temporary overlay with no fabricated action selection; only a
 * reference with neither a unit nor a turn is ignored. */
export function briefPathEntry(ref:BriefRef):{selectedId:string|null;pathRef:BriefRef}|undefined{
 if(!ref.unitId&&!ref.turnId)return
 return {selectedId:ref.unitId??null,pathRef:ref}
}
export function briefPathKey(ref:BriefRef):string{
 return JSON.stringify([ref.turnId,ref.turnIndex,ref.unitId??null,ref.callIds??[]])
}

/** Internal IDs belong to one and only one member. This is independent of
 * display redaction and also prevents a same-name action impersonating proof. */
export function exactCallOwners(journey:SessionJourney):ReadonlyMap<string,{unitId:string;tool:ToolActivity}>{
 const found=new Map<string,{unitId:string;tool:ToolActivity}>(),duplicates=new Set<string>()
 for(const turn of journey.turns)for(const unit of turn.units)for(const tool of unit.tools??[]){
  const id=tool.toolCallId;if(!id||duplicates.has(id))continue
  if(found.has(id)){duplicates.add(id);found.delete(id)}else found.set(id,{unitId:unit.unitId,tool})
 }
 return found
}
export interface BriefLinkedReceipt { unitId:string; callId:string; role:'receipt'|'success'; relatedIds:string[] }
/** Only an existing error-review relation may expose a retry from a brief's
 * exact failed call. Confirmed receipts and unknown returns remain separate.
 * IDs are validated in the whole current journey (cross-turn explicit links
 * are possible); ambiguity or stale/missing hard evidence never gets a link. */
export function briefLinkedReceipts(journey:SessionJourney,nodes:readonly FishboneNode[],resolution:BriefPathResolution):BriefLinkedReceipt[]{
 if(resolution.reason||!resolution.nodeId||!resolution.unitId)return []
 const node=nodes.find(n=>n.id===resolution.nodeId)
 const ids=new Set(resolution.calls.map(c=>c.id)), links:BriefLinkedReceipt[]=[]
 const owners=exactCallOwners(journey),ownerOf=(id:string)=>owners.get(id)
 const add=(x:BriefLinkedReceipt)=>{if(!links.some(y=>y.unitId===x.unitId&&y.callId===x.callId&&y.role===x.role))links.push(x)}
 for(const item of node?.errorReview??[]){
  const failed=item.toolCallId??item.evidenceRef?.toolCallId
  if(!failed||!ids.has(failed)||item.unitId!==resolution.unitId)continue
  if(item.recovery==='recovered'){
   for(const id of item.evidenceToolCallIds??[]){if(id===failed)continue;const owner=ownerOf(id);if(owner&&confirmedOperationReceipt(owner.tool))add({unitId:owner.unitId,callId:id,role:'success',relatedIds:[failed,id]})}
  }else if(item.neutralRetry&&item.neutralRetry.toolCallId!==failed){
   const owner=ownerOf(item.neutralRetry.toolCallId)
   if(owner&&owner.unitId===item.neutralRetry.unitId)add({unitId:owner.unitId,callId:item.neutralRetry.toolCallId,role:'receipt',relatedIds:[item.neutralRetry.toolCallId]})
  }
 }
 return links
}

/** The initial automatic focus is part of the brief navigation itself, not
 * an additional user-opened detail layer. Ordinary map escape stays the same. */
export function nextBriefPathEscape(input:{outside:boolean;selected:boolean;autoSelected:boolean;overview:boolean}):'cancel-locate'|'clear-selection'|'return-overview'|'close'{
 if(input.outside)return 'cancel-locate'
 if(input.selected&&!input.autoSelected)return 'clear-selection'
 if(input.overview)return 'return-overview'
 return 'close'
}
