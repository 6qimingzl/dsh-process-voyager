import type {SnapshotResponse} from '../core/types.ts'
import {taskBriefForJourney} from '../core/taskBrief.ts'
import {publicOverviewNote} from './liveOverview.ts'

/** A separately authorized quotation, never a source of an AI conclusion or an inferred goal.
 * Keep the actual append sequence to distinguish earlier orientation from a later observation. */
export function mapTurnQuote(s:SnapshotResponse,now:number){
 const j=s.journey,turn=j.turns.at(-1)
 if(!turn||!s.panelActive||!j.turnActive||!s.preferences.firstRunNoticeAck||s.preferences.paused||s.preferences.factsOnly||s.hostCapabilityWarning||j.catchUp||
 !Number.isFinite(now)||!Number.isFinite(s.serverNow)||now-s.serverNow>=Math.max(45000,3*(s.preferences.refreshIntervalSec??15)*1000)||
 j.turns.filter(t=>t.turnId===turn.turnId||t.turnIndex===turn.turnIndex).length!==1)return
 // A source sequence is a necessary condition for publicOverviewNote.
 // A no-reply snapshot may have thousands of actions, but no amount of
 // recomputing its task brief can yield this turn-scoped public statement.
 const sourceSeq=turn.finalAnswer?.seq
 if(!Number.isSafeInteger(sourceSeq)||!sourceSeq||sourceSeq<1||sourceSeq>j.latestSeq||(turn.publicUserGoal?.seq??0)>sourceSeq)return
 const b=taskBriefForJourney(j,{turnId:turn.turnId,factsOnly:false,now})
 const items=b.reported.filter(i=>publicOverviewNote(s,b,i,now,false,false));if(items.length!==1)return
 const note=items[0],seq=note.ref.eventSeq!
 // Turn-scoped append. Never infer an owning action from chronology, overlapping unit ranges,
 // filenames, matching words or a neighboring tool call.
 const later=turn.units.some(v=>v.sessionId===j.sessionId&&v.turnId===turn.turnId&&(v.tools??[]).some(t=>t.sessionId===j.sessionId&&t.turnId===turn.turnId&&(t.unitId===undefined||t.unitId===v.unitId)&&v.toolCallIds.includes(t.toolCallId)&&((Number.isSafeInteger(t.seq)&&t.seq>seq&&t.seq<=j.latestSeq)||(Number.isSafeInteger(t.resultSeq)&&t.resultSeq!>seq&&t.resultSeq!>t.seq&&t.resultSeq!<=j.latestSeq))))
 return {text:note.text,ref:note.ref,earlier:later}
}
