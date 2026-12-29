import type {BriefRef} from '../core/taskBrief.ts'
import type {SessionJourney} from '../core/types.ts'
import {indexBriefEvidence,targetBriefRef,type BriefEvidenceIndex,type BriefEvidenceHit} from './briefEvidence.ts'

/** A recap item may address only its own exact whole-turn evidence. Navigation is
 * not a valid reason to fall back to a stale raw call ID or a nearby source. */
export function recapEvidenceResolver(journey:SessionJourney){
 // Host evidence is addressed by unitId within a session, not by turn. A
 // duplicate unit ID elsewhere in the same authorized journey must fail closed.
 let owners:Map<string,number>|undefined
 const turns=new Map<string,BriefEvidenceIndex|null>()
 return (ref?:BriefRef,call?:string):BriefEvidenceHit|null=>{
  if(!ref||!ref.turnId||call&&(!ref.callIds||ref.callIds.length!==1||ref.callIds[0]!==call))return null
  if(!ref.unitId)return null
  if(!owners){owners=new Map();for(const t of journey.turns)for(const u of t.units)owners.set(u.unitId,(owners.get(u.unitId)??0)+1)}
  if(owners.get(ref.unitId)!==1)return null
  if(!turns.has(ref.turnId))turns.set(ref.turnId,indexBriefEvidence(journey,ref.turnId))
  const index=turns.get(ref.turnId)??null,hit=targetBriefRef(index,ref)
  if(!hit||ref.coordinationNoticeSeq===undefined&&ref.eventSeq!==undefined&&(ref.callIds?.length!==1||index?.calls.get(ref.callIds[0])?.[0]?.tool.resultSeq!==ref.eventSeq))return null
  return hit
 }
}
