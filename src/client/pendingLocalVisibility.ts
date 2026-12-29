import type {SnapshotResponse} from '../core/types.ts'
import {computeAlerts,pickPrimaryAlert} from '../core/alerts.ts'
import {computeCatchUp} from '../core/catchup.ts'
import {presentationFactsOnly} from './components/taskDecisions.ts'
/** A failed/pending local downgrade is a client safety hold, not a persisted
 * preference. Do not feed stale model text, role indices or derived summary
 * into the reader; keep real factsOnly independent so AI-only filters can
 * remain selected but disabled/empty while waiting for host confirmation. */
type SnapshotWithDisplayRoute=SnapshotResponse&{summaryProvenanceDestination?:string}
export function pendingLocalSnapshot(s:SnapshotWithDisplayRoute):SnapshotWithDisplayRoute {
 const j=structuredClone(s.journey)
 for(const turn of j.turns){
  for(const unit of turn.units)delete unit.ai
  turn.stats.ruledOutCount=0;turn.stats.detourCount=0;turn.stats.tangentCount=0
  if(turn.waypoint?.isAiGenerated)turn.waypoint=undefined
  turn.isTopicReset=false;delete turn.topicResetReason;delete turn.topicResetCoveredSeq;delete turn.shiftFromPrev
 }
 if(j.rootGoal.isAiRefined)j.rootGoal={text:j.turns[0]?.userPromptBrief??'',isAiRefined:false,updatedAt:j.rootGoal.updatedAt}
 delete j.semanticNarrative;delete j.activeHeadlineProvenance;delete j.activeHeadline;delete j.activeDetail;delete j.activeNext;delete j.activeHeadlineUpdatedAt;delete j.activeHeadlineCoveredSeq
 j.activeHeadlineSource='fact'
 const alerts=computeAlerts(j,s.serverNow);j.alerts=alerts;j.activeAlert=pickPrimaryAlert(alerts)
 if(j.catchUp)j.catchUp=computeCatchUp(j,j.catchUp.fromSeq,j.catchUp.awayMs,s.serverNow)
 return {...s,journey:j,preferences:{...s.preferences,aiParticipation:'local-only',factsOnly:presentationFactsOnly(s.preferences)},panelActive:false,
  semanticDelivery:undefined,semanticTrialOnce:undefined,semanticNoteProof:undefined,localReadingDelivery:undefined,localReadingNoteProof:undefined,
  publicGoalView:undefined,commandView:undefined,readOnlyLaneTicket:undefined,summaryProvenanceDestination:undefined,children:undefined}
}
export function r4CopyFactsGuard(s:SnapshotWithDisplayRoute,now:number):boolean{
 if(s.preferences.aiParticipation===undefined)return false
 return s.preferences.aiParticipation==='local-only'||s.panelActive!==true||!!s.hostCapabilityWarning||!s.summaryProvenanceDestination||
   typeof s.readOnlyLaneTicket!=='string'||!/^[a-f0-9]{48}$/.test(s.readOnlyLaneTicket)||!Number.isFinite(s.serverNow)||s.serverNow>now+2000||now-s.serverNow>5000
}
