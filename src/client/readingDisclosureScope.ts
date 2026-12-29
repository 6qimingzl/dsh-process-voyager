import type {SnapshotResponse} from '../core/types.ts'
import type {SemanticReadingLine} from '../core/summarizer/semanticTypes.ts'
function sourceRef(r:SemanticReadingLine['segments'][number]['ref']){
 return [r.turnId,r.turnIndex,r.unitId,r.stepId??null,r.eventSeq??null,r.callIds??[]]
}
export function readingDisclosureScope(snapshot:SnapshotResponse,turnId:string|undefined,mode:string,allowed:boolean):string|undefined{
 const j=snapshot.journey,p=snapshot.preferences,g=snapshot.publicGoalView
 if(!allowed||!turnId||snapshot.hostCapabilityWarning||snapshot.panelActive!==true||p.firstRunNoticeAck!==true||p.factsOnly!==false||p.paused!==false||
    !j.turnActive||j.catchUp||j.turns.at(-1)?.turnId!==turnId||!g||g.v!==1||g.sessionId!==j.sessionId||g.latestSeq!==j.latestSeq||g.build!==snapshot.hostBuildId||
    typeof snapshot.readOnlyLaneTicket!=='string'||!/^[a-f0-9]{48}$/.test(snapshot.readOnlyLaneTicket)||!/^[a-f0-9]{32}$/.test(g.ownerEpoch))return
 // Challenge/expiry necessarily differ on a normal new read. The actual
 // verified owner, session, turn, exact covered sequence and scope do not.
 return JSON.stringify([g.build,j.sessionId,turnId,j.latestSeq,g.ownerEpoch,snapshot.readOnlyLaneTicket,mode])
}
export function readingDisclosureKey(scope:string,line:SemanticReadingLine):string{
 // Do not retain any prose, source text, or comparison terms across tickets.
 return JSON.stringify([scope,line.source,line.relation,line.boundary??null,line.segments.map(s=>[s.at,s.role,s.source,s.confidence,sourceRef(s.ref)]),line.focus?[sourceRef(line.focus.question),sourceRef(line.focus.scope),line.focus.compare.asked.start,line.focus.compare.asked.end,line.focus.compare.reported.start,line.focus.compare.reported.end]:null])
}
