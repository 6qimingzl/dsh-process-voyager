/** Native owner GET envelope. Never a model response, cache or permission.
 * No registration function for arbitrary client packets: the browser gets
 * the original bytes only from its same-origin challenge reader. */
import {reviewedForHost} from './author.ts'
import type {SnapshotResponse} from '../types.ts'
import type {StoryIndex} from './stages.ts'
import type {StoryLine,StorySourceRef} from './reading.ts'
import {safeAuthorText,authorReadScope,narrowReceipt,visibleStoryObjective,type PublicSource} from './authorSources.ts'
import {buildScopedNoteProof,matchScopedNoteProof,type SourceNote,type ScopedNoteProof} from '../semanticNoteProof.ts'
import {completeCurrentPublicReport} from '../localProgress.ts'
import {safeReportedText} from '../taskBrief.ts'
type Address=StorySourceRef & {stepId:string; source:'note'|'visible-update'|'receipt'|'intent'; stage:string; receipt?:string; visibleText?:string}
export interface ReviewedStoryDelivery {
  version:'beta5-reviewed/1'; session:string;turn:string;goal:number;objective:string;revision:number;scope:string
  build:string;nonce:string;ticket:string
  addresses:Address[]; proof?:ScopedNoteProof; lines:StoryLine[]
}
export interface HostProjection {rows:readonly Readonly<PublicSource>[];lines:StoryLine[]}
export {hasReviewedStory} from './author.ts'
const key=(r:StorySourceRef)=>JSON.stringify([r.unitId,r.seq,r.callId??null])
const nativeRefs=(p:ScopedNoteProof)=>p.notes.map(n=>({turnId:n.turnId,unitId:n.unitId,stepId:n.stepId,eventSeq:n.seq}))
const visible=(s:SnapshotResponse,uid:string,seq:number,step:string)=>{
  const j=s.journey,t=j.turns.at(-1),f=t?.finalAnswer
  if (!t || !f || f.seq!==seq || !t.publicUserGoal || f.outcome?.truncated!==false ||
      f.outcome.omittedChars!==0 || f.outcome.totalChars!==f.chars) return
  const us=t.units.filter(u=>u.seqRange[0]<=seq&&seq<=u.seqRange[1])
  if (us.length!==1 || us[0].unitId!==uid || !us[0].stepIds.includes(step) ||
      t.units.filter(u=>u.stepIds.includes(step)).length!==1) return
  const exact=safeReportedText(t,j.latestSeq)||completeCurrentPublicReport(j,t)
  return exact&&exact===f.outcome.text?exact:undefined
}
/** Slot remains empty until a trusted in-process reviewer explicitly registers
 * an adoption on this owner peer. Does not build, send or retry a request. */
export function exportReviewedStory(s:SnapshotResponse,index:StoryIndex,peer:AbortSignal,now:number,lookup?:(id:string)=>readonly SourceNote[]):ReviewedStoryDelivery|undefined {
  const g=s.publicGoalView,ticket=s.readOnlyLaneTicket,scope=authorReadScope(s,now)
  if (!scope||!g||!ticket||peer.aborted) return
  const result=reviewedForHost(peer,s,index,now)
  if (!result?.lines.length) return
  const k={build:g.build,nonce:g.challenge,ticket}
  const permitted:SourceNote[]=[]
  // Only exact cited public statements, re-read by the owning host for this
  // response. Rebuild scope proof for every ticket. Never export uncited rows.
  for (const p of [s.semanticNoteProof,s.localReadingNoteProof]) {
    if (p?.notes?.length) permitted.push(...(matchScopedNoteProof(s,k,nativeRefs(p),p)??[]))
  }
  const sourceRows=new Map(result.rows.map(r=>[key(r),r])), maxBytes=524288
  function packetFor(candidates:StoryLine[]):ReviewedStoryDelivery|undefined {
  const cited=new Map<string,readonly SourceNote[]>()
  const addresses=new Map<string,Address>(), notes=new Map<number,SourceNote>(), lines:StoryLine[]=[]
  for (const l of candidates) {
    if (!l.sourceRefs?.length) continue
    const pending:Address[]=[], selected:SourceNote[]=[]
    for (const ref of l.sourceRefs) {
      const source=sourceRows.get(key(ref)),
        stage=index.byUnit.get(ref.unitId)
      if (!source||!stage) break
      const base={...ref,stage:stage.id,stepId:source.stepId}
      // The host verified the public description against the current event.
      // Only its address crosses to the reader, never the shell description.
      if(source.intent)pending.push({...base,source:'intent'})
      else if(source.kind==='receipt') pending.push({...base,source:'receipt',receipt:source.text})
      else {
        if(lookup&&!cited.has(ref.unitId))cited.set(ref.unitId,lookup(ref.unitId))
        const n=[...permitted,...(cited.get(ref.unitId)??[])].find(n=>n.unitId===ref.unitId&&n.stepId===source.stepId&&n.seq===ref.seq&&n.text===source.text)
        if(n){selected.push(n);pending.push({...base,source:'note'})}
        else if(visible(s,ref.unitId,ref.seq,source.stepId)===source.text)pending.push({...base,source:'visible-update',visibleText:source.text})
        else break
      }
    }
    if(pending.length!==l.sourceRefs.length)continue
    pending.forEach(a=>addresses.set(key(a),a));selected.forEach(n=>notes.set(n.seq,n));lines.push(l)
  }
  if(!lines.length)return
  const ns=[...notes.values()], proof=ns.length?buildScopedNoteProof(s,k,ns.map(n=>({turnId:n.turnId,unitId:n.unitId,stepId:n.stepId,eventSeq:n.seq})),uid=>ns.filter(n=>n.unitId===uid),true):undefined
  if(ns.length&&!proof)return
  return {version:'beta5-reviewed/1',session:index.sessionId,turn:index.turnId,goal:index.currentGoal,objective:s.journey.turns.at(-1)?.publicUserGoal?.text??'',
    revision:index.revision,scope:scope!,...k,addresses:[...addresses.values()],...(proof?{proof}:{}),lines}
  }
  // Preserve the most recent verified window if the combined history outgrows
  // this existing transport. Do not make every stage disappear or clip a quote.
  let keep=result.lines
  while(keep.length){
    const packet=packetFor(keep)
    if(packet && (s.preferences.aiParticipation==='full'||packet.lines.length<=256&&packet.addresses.length<=2048) &&
        JSON.stringify(packet).length<=maxBytes)return packet
    keep=keep.slice(Math.ceil(keep.length/2))
  }
}
/** Decode on each display, not just on network arrival. The calling module
 * obtains bytes exclusively from its authenticated GET's private capture. */
export function checkStoryDelivery(bytes:string,s:SnapshotResponse,index:StoryIndex,now:number):StoryLine[] {
 try{
  if(!bytes||bytes.length>524288)return []
  const p=JSON.parse(bytes) as ReviewedStoryDelivery,g=s.publicGoalView,scope=authorReadScope(s,now)
  if(!p||!g||!scope||p.scope!==scope||p.version!=='beta5-reviewed/1'||p.ticket!==s.readOnlyLaneTicket||
    p.nonce!==g.challenge||p.build!==g.build||p.session!==s.journey.sessionId||p.turn!==index.turnId||
    p.session!==index.sessionId||p.goal!==index.currentGoal||p.revision!==index.revision||p.revision!==g.latestSeq||
    !Array.isArray(p.lines)||!Array.isArray(p.addresses)||(s.preferences.aiParticipation!=='full'&&(p.lines.length>256||p.addresses.length>2048)))return []
  const refs=p.addresses.filter(a=>a.source==='note').map(a=>({turnId:p.turn,unitId:a.unitId,stepId:a.stepId,eventSeq:a.seq}))
  if(refs.length?!matchScopedNoteProof(s,p,refs,p.proof,true):p.proof!==undefined)return []
  const t=s.journey.turns.at(-1),checked=new Map<string,Address>()
  if(!t||t.turnId!==p.turn||!t.publicUserGoal||t.publicUserGoal.text!==p.objective||t.publicUserGoal.seq!==p.goal)return []
  for(const a of p.addresses){
    const stage=index.byUnit.get(a.unitId),units=t.units.filter(u=>u.unitId===a.unitId)
    if(!stage||stage.id!==a.stage||stage.goalSeq!==p.goal||!Number.isSafeInteger(a.seq)||units.length!==1||
      !units[0].stepIds.includes(a.stepId)||t.units.filter(u=>u.stepIds.includes(a.stepId)).length!==1||
      a.seq<units[0].seqRange[0]||a.seq>units[0].seqRange[1]||checked.has(key(a)))return []
    if(a.source==='receipt'||a.source==='intent'){
      const calls=(units[0].tools??[]).filter(v=>v.toolCallId===a.callId&&v.stepId===a.stepId&&
        v.sessionId===p.session&&v.turnId===p.turn&&(v.unitId===undefined||v.unitId===a.unitId))
      if(calls.length!==1)return []
      const v=calls[0],full=s.preferences.aiParticipation==='full'
      if(a.source==='intent'){
        if(!full||v.publicIntent!==true||v.seq!==a.seq||v.unitId!==a.unitId||a.receipt!==undefined)return []
      }else{
        const matches=v.resultSeq===a.seq&&v.endedAt!==undefined||full&&v.resultSeq===undefined&&v.endedAt==null&&v.seq===a.seq
        if(!matches||narrowReceipt(v,full)!==a.receipt)return []
      }
    }else if(a.source==='visible-update'){
      if(typeof a.visibleText!=='string'||visible(s,a.unitId,a.seq,a.stepId)!==a.visibleText)return []
    }else if(a.source!=='note')return []
    checked.set(key(a),a)
  }
  return p.lines.flatMap(l=>{
    if(!l||!safeAuthorText(l.text)||!['purpose','finding','change','result','blocker','next','context'].includes(l.kind)||
       l.origin!=='model'&&l.origin!=='reported'&&l.origin!=='fact'||!Array.isArray(l.sourceRefs)||!l.sourceRefs.length||
       !Array.isArray(l.unitIds)||new Set(l.unitIds).size!==l.unitIds.length||
       l.sourceRefs.some(r=>!checked.has(key(r))||!l.unitIds.includes(r.unitId))||
       l.unitIds.some(uid=>!l.sourceRefs!.some(r=>r.unitId===uid))||l.seq!==Math.max(...l.sourceRefs.map(r=>r.seq)))return []
    if(l.interpretation!==undefined&&(l.origin!=='model'||
        (l.interpretation!=='source-selected'&&(l.interpretation!=='model-proposal'||s.preferences.aiParticipation!=='full')) ||
        (l.interpretation==='model-proposal'&&(l.kind==='context'||l.kind==='blocker'||l.kind==='next'))))return []
    if(l.origin==='fact'&&(l.kind!=='purpose'||l.text!==visibleStoryObjective(s)||l.sourceRefs.some(r=>checked.get(key(r))?.source!=='receipt')))return []
    if(l.origin==='reported'){
       if(l.kind!=='context'||l.sourceRefs.length!==1)return []
       const a=checked.get(key(l.sourceRefs[0]))!
       const exact=a.source==='note'?p.proof?.notes.find(n=>n.seq===a.seq)?.text:a.source==='visible-update'?visible(s,a.unitId,a.seq,a.stepId):undefined
       if(exact!==l.text)return []
    }
    const sourceNotes=l.origin==='model'?l.sourceRefs.flatMap(r=>{
      const a=checked.get(key(r))!
      const text=a.source==='note'?p.proof?.notes.find(n=>n.seq===a.seq&&n.unitId===a.unitId&&n.stepId===a.stepId)?.text:
        a.source==='visible-update'?visible(s,a.unitId,a.seq,a.stepId):undefined
      return text&&safeAuthorText(text)?[{unitId:a.unitId,seq:a.seq,text}]:[]
    }):[]
    // No arbitrary claim replacement or current-state/approval authority can
    // be smuggled in with the generated text. 
    const path=l.origin==='model'?l.path:undefined
    const parent=path&&path.role!=='spine'&&path.parentUnit?index.byUnit.get(path.parentUnit):undefined
    const focus=l.origin==='model'&&s.preferences.aiParticipation==='full'?l.focusSeq:undefined
    const located=l.sourceRefs.find(r=>r.seq===(focus??l.seq))
    if(!located)return []
    const anchor=index.byUnit.get(located.unitId)
    const link=path?.role==='spine'?path:path&&['support','detour','ruled_out'].includes(path.role)&&
      (path.parentUnit===undefined ? s.preferences.aiParticipation==='full' :
       parent&&anchor&&parent.goalSeq===anchor.goalSeq&&parent.through<anchor.from&&
       (parent.lane===anchor.lane||l.sameWorkspace&&s.preferences.aiParticipation==='full'||l.closeout&&t.endRecorded&&t.endReason==='completed'))?path:undefined
    return [{kind:l.kind,text:l.text,origin:l.origin,seq:l.seq,...(focus!==undefined&&{focusSeq:focus}),unitIds:[...l.unitIds],
      ...(l.origin==='model'&&l.sameWorkspace===true&&s.preferences.aiParticipation==='full'?{sameWorkspace:true}:{}),
      ...(l.origin==="model"&&safeAuthorText(l.heading)?{heading:l.heading}:{}),...(link?{path:link}:{}),...(l.closeout===true&&l.origin==='model'&&t.endRecorded&&t.endReason==='completed'?{closeout:true}:{}),
      sourceRefs:l.sourceRefs.map(r=>({unitId:r.unitId,seq:r.seq,...(r.callId?{callId:r.callId}:{})})),...(l.interpretation&&{interpretation:l.interpretation}),...(sourceNotes.length&&{sourceNotes}),...(l.historyOnly?{historyOnly:true}:{})}]
  })
 }catch{return []}
}
