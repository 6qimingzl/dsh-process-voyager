import {BUILD_ID} from '../core/buildIdentity.ts'
import type {SnapshotResponse} from '../core/types.ts'
import {safeUnitNarrative} from '../core/displayNarrative.ts'
import {P028_GENERATION_PROMPT_VERSION,P028_LIGHT_PROMPT_VERSION,P028_LIGHT2_PROMPT_VERSION} from '../core/summarizer/prompts.ts'
export interface AcceptedUnitReading {unitId:string;turnId:string;turnIndex:number;text:string;title?:string;callIds:string[];coveredSeq:number}
/** Ordinary R4 summaries are separate from one-time semantic deliveries. A
 * current active owner snapshot can show a fully covered, native, validated
 * per-unit summary as attributed interpretation — never as a receipt. */
export function acceptedUnitReadings(snapshot:SnapshotResponse,turnId:string|undefined,now=Date.now()):AcceptedUnitReading[]{
 return scopedReadings(snapshot,turnId,now,false)
}
/** For an older, closed turn only. Never inject archived prose into current
 * judgments. Retain owner, model, source, scope and per-receipt checks. */
export function historyReadings(snapshot:SnapshotResponse,turnId:string,now:number):AcceptedUnitReading[]{
 if(snapshot.preferences.paused||snapshot.journey.turns.at(-1)?.turnId===turnId)return []
 return scopedReadings(snapshot,turnId,now,true)
}
export interface UnreadReadingRange{sessionId:string;turnId:string|undefined;fromSeq:number;toSeq:number}
/** Display only: attribute a previously accepted unit to this exact unread
 * interval. Neither its receipt nor its generation batch may cross the end.
 * Ordinary and historical callers still decline all unread snapshots. */
export function unreadUnitReadings(snapshot:SnapshotResponse,range:UnreadReadingRange,now=Date.now()):AcceptedUnitReading[]{
 const j=snapshot.journey,cu=j.catchUp,turn=j.turns.at(-1)
 if(!cu||!turn||!range.turnId||range.sessionId!==j.sessionId||range.turnId!==turn.turnId||
    snapshot.preferences.paused||(snapshot.routePauses??(snapshot.routePause?[snapshot.routePause]:[])).some(r=>r.protocol==='summary'&&r.paused)||
    range.fromSeq!==cu.fromSeq||range.toSeq!==cu.toSeq||
    !Number.isSafeInteger(range.fromSeq)||range.fromSeq<=0||!Number.isSafeInteger(range.toSeq)||
    range.fromSeq>=range.toSeq||range.toSeq!==j.latestSeq)return []
 return scopedReadings(snapshot,turn.turnId,now,false,range)
}
function scopedReadings(snapshot:SnapshotResponse,turnId:string|undefined,now:number,history:boolean,unread?:UnreadReadingRange):AcceptedUnitReading[]{
 const {journey:j,preferences:p,modelStatus:m}=snapshot
 const destination=(snapshot as SnapshotResponse&{summaryProvenanceDestination?:string}).summaryProvenanceDestination
 if(!turnId||snapshot.hostBuildId!==BUILD_ID||snapshot.hostCapabilityWarning||snapshot.panelActive!==true||
    !p.firstRunNoticeAck||p.factsOnly||!['smart','full'].includes(p.aiParticipation??'')||
    !snapshot.preferenceScope?.expected||typeof snapshot.readOnlyLaneTicket!=='string'||!/^[a-f0-9]{48}$/.test(snapshot.readOnlyLaneTicket)||
    !Number.isFinite(now)||!Number.isFinite(snapshot.serverNow)||snapshot.serverNow>now+2000||now-snapshot.serverNow>5000||
    (j.catchUp&&!unread)||!m?.ok||!m.provider||!m.model||!destination||(!history&&j.turns.at(-1)?.turnId!==turnId))return []
 const turns=j.turns.filter(t=>t.turnId===turnId)
 if(turns.length!==1)return []
 const turn=turns[0]!,selection=p.summaryModel??{mode:'follow'}
 if(history&&(!turn.endRecorded||!Number.isFinite(turn.endedAt)))return []
 const out:AcceptedUnitReading[]= []
 const unitCounts=new Map<string,number>(),callCounts=new Map<string,number>(),stepCounts=new Map<string,number>()
 for(const u of turn.units){unitCounts.set(u.unitId,(unitCounts.get(u.unitId)??0)+1);for(const step of u.stepIds??[])stepCounts.set(step,(stepCounts.get(step)??0)+1);for(const t of u.tools??[])callCounts.set(t.toolCallId,(callCounts.get(t.toolCallId)??0)+1)}
 // Evidence opens by session/unit, not by turn. An ID also owned by an
 // earlier turn is ambiguous even if today's call set happens to match.
 if(unread)for(const t of j.turns)if(t!==turn)for(const u of t.units)if(unitCounts.has(u.unitId))unitCounts.set(u.unitId,2)
 for(const u of turn.units){
  const ai=u.ai,pr=ai?.provenance
  if(!ai||!pr||ai.coverageDeferred||!Number.isSafeInteger(ai.coveredSeq)||(history?(ai.sourceModel!==pr.provider+'/'+pr.model||ai.coveredSeq!>j.latestSeq):ai.coveredSeq!==j.latestSeq)||pr.coveredSeq!==ai.coveredSeq||
    ![P028_GENERATION_PROMPT_VERSION,P028_LIGHT_PROMPT_VERSION,P028_LIGHT2_PROMPT_VERSION].includes(pr.promptVersion)||pr.promptVersion!==ai.promptVersion||
    pr.source!==selection.mode||pr.provider!==m.provider||pr.model!==m.model||pr.destination!==destination||
    (selection.mode==='configured'&&(selection.provider!==pr.provider||selection.model!==pr.model))||
    (selection.mode==='local'&&selection.model!==pr.model)||u.sessionId!==j.sessionId||u.turnId!==turnId||unitCounts.get(u.unitId)!==1||
    !Number.isFinite(ai.generatedAt)||ai.generatedAt>snapshot.serverNow+2000||!Number.isSafeInteger(u.seqRange?.[0])||!Number.isSafeInteger(u.seqRange?.[1])||u.seqRange[0]<1||u.seqRange[0]>u.seqRange[1]||u.seqRange[1]>ai.coveredSeq)continue
  const tools=u.tools??[],ids=u.toolCallIds??[]
  if(unread&&(u.seqRange[0]<=unread.fromSeq||u.seqRange[1]>unread.toSeq||tools.some(t=>
     (t.unitId!==undefined&&t.unitId!==u.unitId)||!Number.isFinite(t.endedAt)||!Number.isSafeInteger(t.resultSeq))))continue
  if(!ids.length||new Set(ids).size!==ids.length||ids.length!==tools.length||tools.some(t=>t.turnId!==turnId||t.sessionId!==j.sessionId||!ids.includes(t.toolCallId)||
    callCounts.get(t.toolCallId)!==1||!u.stepIds?.includes(t.stepId)||stepCounts.get(t.stepId)!==1||
    !Number.isSafeInteger(t.seq)||t.seq<u.seqRange[0]||t.seq>u.seqRange[1]||
    (t.endedAt!==undefined&&(!Number.isSafeInteger(t.resultSeq)||t.resultSeq!<=t.seq||t.resultSeq!>u.seqRange[1]))||Math.max(t.seq,t.resultSeq??0)>ai.coveredSeq))continue
  const text=safeUnitNarrative(ai.mediumSummary,u)
  if(!text||text===u.factTitle)continue
  const title=safeUnitNarrative(ai.extremeTitle,u)
  out.push({turnId,turnIndex:turn.turnIndex,unitId:u.unitId,text,
    ...(title&&title!==text&&title!==u.factTitle&&!/[，、；：并和与及或但而将把在]|[.]{3}$/u.test(title.slice(-1))?{title}:{}),callIds:[...ids],coveredSeq:ai.coveredSeq})
 }
 return out
}
