import {completionOutcomeSummary} from '../core/liveView.ts'
import type {SnapshotResponse} from '../core/types.ts'
/** Same latest-round, complete-scope, active-panel acceptance used by narrow
 * fishbone. No model request, raw receipt fetch, historical borrow or new grant. */
export function authorizedMapCompletionHeadline(s:SnapshotResponse,turn:number,units:ReadonlySet<string>):string|undefined {
  const j=s.journey,last=j.turns.at(-1)
  if(last&&last.turnIndex===turn&&!j.turnActive&&last.endedAt!==undefined&&last.finalAnswer?.present&&
     s.panelActive&&!s.hostCapabilityWarning&&!s.preferences.factsOnly&&!s.preferences.paused&&s.preferences.firstRunNoticeAck&&
     !j.pendingConfirmation&&!j.catchUp&&units.size&&last.units.every(u=>units.has(u.unitId))){
    return completionOutcomeSummary(last,{fallbackStatus:j.activeStatus})?.headline.text
  }
}
