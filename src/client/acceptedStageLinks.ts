import type {SnapshotResponse} from '../core/types.ts'
import {admissibleStagePair,stageGoalSeqs,type StageDisplayLink} from '../core/presentationStages.ts'
import {safeUnitNarrative} from '../core/displayNarrative.ts'
import {acceptedUnitReadings} from './acceptedUnitReading.ts'

/** Only current, fully admitted readings can authorize a display-stage title.
 * This creates no new permission, model request, cache field or receipt. */
export function acceptedStageLinks(snapshot:SnapshotResponse,visible:boolean,now=Date.now()):ReadonlyMap<string,StageDisplayLink>{
 const j=snapshot.journey,p=snapshot.preferences,t=j.turns.at(-1),out=new Map<string,StageDisplayLink>()
 if(!visible||!t||p.paused||p.factsOnly||p.aiParticipation!=='full'||j.pendingConfirmation)return out
 const goals=stageGoalSeqs(j,t)
 const accepted=new Map(acceptedUnitReadings(snapshot,t.turnId,now).map(x=>[x.unitId,x]))
 for(let i=1;i<t.units.length;i++){
  const prev=t.units[i-1],u=t.units[i],a=accepted.get(prev.unitId),b=accepted.get(u.unitId),ai=u.ai
  if(!a||!b||!ai?.groupTitle||!ai.groupWithPrevId||a.coveredSeq!==b.coveredSeq||
     a.coveredSeq!==ai.coveredSeq||prev.ai?.coveredSeq!==a.coveredSeq)continue
  if(safeUnitNarrative(ai.groupTitle,u)!==ai.groupTitle||safeUnitNarrative(ai.groupTitle,prev)!==ai.groupTitle)continue
  const link={prevId:ai.groupWithPrevId,title:ai.groupTitle}
  if(admissibleStagePair(prev,u,link,goals))out.set(u.unitId,link)
 }
 return out
}
