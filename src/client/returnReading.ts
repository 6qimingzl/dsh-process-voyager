import { BUILD_ID } from '../core/buildIdentity.ts'
import { generationNoteText } from '../core/semanticNoteProof.ts'
import { safeReportedText } from '../core/taskBrief.ts'
import { completeCurrentPublicReport } from '../core/localProgress.ts'
import type { ReturnBrief } from '../core/returnBrief.ts'
import type { SnapshotResponse, SummaryLevel } from '../core/types.ts'
import { unreadUnitReadings, type AcceptedUnitReading } from './acceptedUnitReading.ts'
import { recapEvidenceResolver } from './returnEvidence.ts'

export interface ReturnReadingContext {
  sessionId: string
  fromSeq: number
  toSeq: number
  goal?: {text:string; before:boolean; excerpt?:true}
  report?: {text:string; seq:number; earlier:boolean}
  reading?: AcceptedUnitReading
}

/** Read only the displayed, current unread interval. A user goal before that
 * interval is explicitly context, not a new development. A committed public
 * note is a report, never evidence that its claims are independently true. */
export function returnReadingContext(s:SnapshotResponse,b:ReturnBrief,level:SummaryLevel,now:number):ReturnReadingContext|undefined {
  const j=s.journey, p=s.preferences, cu=j.catchUp, turn=j.turns.at(-1)
  if(!cu||!turn||!j.sessionId||!turn.turnId||s.hostBuildId!==BUILD_ID||s.hostCapabilityWarning||s.panelActive!==true||
    !p.firstRunNoticeAck||p.factsOnly||p.paused||!['smart','full'].includes(p.aiParticipation??'')||
    !s.preferenceScope?.expected||typeof s.readOnlyLaneTicket!=='string'||!/^[a-f0-9]{48}$/.test(s.readOnlyLaneTicket)||
    !Number.isFinite(now)||!Number.isFinite(s.serverNow)||s.serverNow>now+2000||now-s.serverNow>5000||
    !Number.isSafeInteger(b.fromSeq)||b.fromSeq<=0||!Number.isSafeInteger(b.toSeq)||b.fromSeq>=b.toSeq||
    b.fromSeq!==cu.fromSeq||b.toSeq!==cu.toSeq||!Number.isSafeInteger(j.latestSeq)||b.toSeq>j.latestSeq||
    j.turns.filter(t=>t.turnId===turn.turnId||t.turnIndex===turn.turnIndex).length!==1)return
  const ctx:ReturnReadingContext={sessionId:j.sessionId,fromSeq:b.fromSeq,toSeq:b.toSeq}
  const g=turn.publicUserGoal
  const scopedGoal=!!g&&g.sessionId===j.sessionId&&g.turnId===turn.turnId&&Number.isSafeInteger(g.seq)&&g.seq>0&&g.seq<=b.toSeq
  if(scopedGoal&&!b.goalNotice&&generationNoteText(g.text)){
    if(!g.truncated)ctx.goal={text:g.text,before:g.seq<=b.fromSeq}
    else if(Array.from(g.text).length===80)ctx.goal={text:g.text+'…',before:g.seq<=b.fromSeq,excerpt:true}
  }
  // A lagging acknowledgement boundary may show the source-bound task text
  // as context, but it never admits the latest public report/model reading.
  if(b.toSeq!==j.latestSeq)return ctx.goal?.excerpt?ctx:undefined
  // The primary current blocker / confirmed final outcome stays on the card.
  // At the shortest tier, keep the same compact fact/card reading contract.
  if(level==='extreme'||b.outcome)return ctx
  const f=turn.finalAnswer, d=f?.outcome, seq=f?.seq
  if(scopedGoal&&!b.needsUser&&!b.action&&!j.pendingConfirmation&&seq!==undefined&&Number.isSafeInteger(seq)&&seq>Math.max(b.fromSeq,g.seq)&&seq<=b.toSeq&&
    j.turnActive===true&&!turn.endRecorded&&turn.endedAt===undefined&&!f?.present&&
    d?.truncated===false&&d.omittedChars===0&&d.totalChars===f?.chars){
    // Reuse the same whole-quote check as the ordinary TaskBriefCard. Never
    // turn a digest fragment, a cached summary or arbitrary stdout into prose.
    const text=safeReportedText(turn,b.toSeq)||completeCurrentPublicReport(j,turn)
    if(text&&text===d.text&&text!==ctx.goal?.text){
      const earlier=turn.units.some(u=>u.sessionId===j.sessionId&&u.turnId===turn.turnId&&u.tools?.some(t=>t.sessionId===j.sessionId&&
        t.turnId===turn.turnId&&u.toolCallIds.includes(t.toolCallId)&&(t.seq>seq&&t.seq<=b.toSeq||
        Number.isSafeInteger(t.resultSeq)&&t.resultSeq!>seq&&t.resultSeq!>t.seq&&t.resultSeq!<=b.toSeq)))
      ctx.report={text,seq,earlier}
    }
  }
  if(!b.needsUser&&!b.action){
    const resolve=recapEvidenceResolver(j)
    const canonical=(text:string)=>text.trim().replace(/[。！？.!?]+$/u,'')
    const readings=unreadUnitReadings(s,{sessionId:j.sessionId,turnId:turn.turnId,fromSeq:b.fromSeq,toSeq:b.toSeq},now)
    // Latest, exact single-unit interpretation; never title the whole interval
    // with one member. Unlike the ordinary route, no broad catch-up bypass.
    ctx.reading=readings.reverse().find(r=>resolve({turnId:r.turnId,turnIndex:r.turnIndex,unitId:r.unitId,callIds:r.callIds})&&
      ![ctx.report?.text,ctx.goal?.text,b.current.text,...b.body,b.waitingLine].some(t=>t&&canonical(t)===canonical(r.text)))
  }
  return ctx.goal||ctx.report||ctx.reading?ctx:undefined
}
