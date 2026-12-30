import type {BriefItem,BriefRef} from '../core/taskBrief.ts'
import type {SessionJourney,ToolActivity} from '../core/types.ts'
import {confirmedOperationReceipt,operationFailureOf} from '../core/summarizer/receiptFacts.ts'
import {coordinationNotices} from '../core/coordination.ts'
import type {EvidenceOpenOptions} from './components/EvidenceDrawer.tsx'

type Entry={unitId:string;tool:ToolActivity}
export interface BriefEvidenceIndex{turnId:string;turnIndex:number;units:Set<string>;calls:Map<string,Entry[]>;complete?:boolean;latestSeq?:number}
export type BriefEvidenceHit={id:string;options?:EvidenceOpenOptions}
export function indexBriefEvidence(journey:SessionJourney,turnId?:string):BriefEvidenceIndex|null{
 const turns=journey.turns.filter(t=>t.turnId===turnId);if(turns.length!==1)return null
 const turn=turns[0],units=new Set<string>(),ambiguous=new Set<string>(),calls=new Map<string,Entry[]>()
 let complete=true
 for(const u of turn.units){if(units.has(u.unitId))ambiguous.add(u.unitId);units.add(u.unitId)
  const ids=u.toolCallIds??[],actual=(u.tools??[]).map(t=>t.toolCallId)
  const declared=new Set(ids)
  if(declared.size!==ids.length||actual.length!==ids.length||actual.some(id=>!declared.has(id)))complete=false
  for(const tool of u.tools??[]){const list=calls.get(tool.toolCallId)??[];list.push({unitId:u.unitId,tool});calls.set(tool.toolCallId,list)
   if(tool.sessionId!==journey.sessionId||tool.turnId!==turn.turnId)ambiguous.add(u.unitId)}}
 for(const id of ambiguous)units.delete(id)
 return {turnId:turn.turnId,turnIndex:turn.turnIndex,units,calls,latestSeq:journey.latestSeq,complete:complete&&!ambiguous.size&&[...calls.values()].every(v=>v.length===1)}
}
export function targetBriefRef(ix:BriefEvidenceIndex|null,ref:BriefRef):BriefEvidenceHit|null{
 if(!ix||!ref.unitId||!ix.units.has(ref.unitId)||ix.turnId!==ref.turnId||ix.turnIndex!==ref.turnIndex)return null
 const ids=[...new Set(ref.callIds??[])];if(ids.length!==ref.callIds?.length&&ref.callIds)return null
 const hits=ids.map(id=>ix.calls.get(id));if(hits.some(h=>!h||h.length!==1||h[0].unitId!==ref.unitId))return null
 if(ref.coordinationNoticeSeq!==undefined){
  if(ids.length!==1||ref.eventSeq!==ref.coordinationNoticeSeq||!Number.isSafeInteger(ix.latestSeq)||ref.coordinationNoticeSeq>ix.latestSeq!)return null
  const tool=hits[0]![0].tool,rows=coordinationNotices(tool)
  if(rows[0]?.activationSeq!==tool.resultSeq||!rows.some(n=>n.seq===ref.coordinationNoticeSeq))return null
  return {id:ref.unitId,options:{toolCallId:ids[0],coordinationNoticeSeq:ref.coordinationNoticeSeq}}
 }
 if(ids.length===1){const tool=hits[0]![0].tool;if(ref.eventSeq!==undefined&&coordinationNotices(tool).some(n=>n.seq===ref.eventSeq))return null;return {id:ref.unitId,options:{toolCallId:ids[0],evidenceRole:tool.isError||operationFailureOf(tool)?'error':'receipt',evidenceToolCallIds:ids}}}
 return {id:ref.unitId,...(ids.length?{options:{evidenceToolCallIds:ids}}:{})}
}
/** A claim about recovery points to that receipt, not a neighboring passing
 * call or the failure that prompted it. Ambiguous or cropped proof is not a
 * success link. This is navigation only: all success/failure predicates are shared with B. */
export function targetBriefItem(ix:BriefEvidenceIndex|null,item:BriefItem):BriefEvidenceHit|null{
 if(item.code!=='linked-recovery'||item.confidence!=='confirmed')return targetBriefRef(ix,item.ref)
 if(!targetBriefRef(ix,item.ref)||!ix)return null
 const options=new Map<string,BriefEvidenceHit>()
 for(const r of item.related??[])for(const cid of r.callIds??[]){
  if(item.ref.unitId===r.unitId&&item.ref.callIds?.includes(cid))continue
  const hit=targetBriefRef(ix,{...r,callIds:[cid]});if(!hit)continue
  const tool=ix.calls.get(cid)![0].tool;if(confirmedOperationReceipt(tool))options.set(JSON.stringify([r.unitId,cid]),{id:hit.id,options:{toolCallId:cid,evidenceRole:'success',evidenceToolCallIds:[cid]}})
 }
 return options.size===1?[...options.values()][0]:null
}
