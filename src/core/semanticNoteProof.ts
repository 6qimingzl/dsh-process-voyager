/** P025: independent, bounded witnesses for individual human-surface append events.
 * Ordinary snapshots, old caches and provider response bodies cannot mint these.
 * Call the reader only inside the existing same-origin, checked-build live read.
 * A proof is presentation data, not a capability or a history lookup.
 */
import type {SessionJourney,SnapshotResponse} from './types.ts'
import type {SemanticPublicNote} from './summarizer/semanticTypes.ts'
import {safeSemanticText} from './summarizer/semanticTypes.ts'
import {containsPrivateTargetText,containsPrivatePlaceholder} from './privateTarget.ts'

export type NoteRef={turnId:string;unitId:string;stepId?:string;eventSeq?:number}
export type SourceNote=SemanticPublicNote & {time:number;goalSeq:number;stepSeq:number}
export type NoteReadScope={build:string;nonce:string;ticket:string}
export type ScopedNoteProof={v:1;sessionId:string;turnId:string;goalSeq:number;coveredSeq:number;ownerEpoch:string;build:string;nonce:string;ticket:string;remainingMs:number;notes:SourceNote[]}
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const exactKeys=(o:Record<string,unknown>,ks:string[])=>Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k))
const kNotes=['sessionId','turnId','unitId','stepId','seq','text','time','goalSeq','stepSeq']
const kProof=['v','sessionId','turnId','goalSeq','coveredSeq','ownerEpoch','build','nonce','ticket','remainingMs','notes']
const named=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=320
export function admissibleSourceText(x:unknown):x is string{
 return typeof x==='string'&&!!x&&safeSemanticText(x,144)===x&&!containsPrivateTargetText(x)&&!containsPrivatePlaceholder(x)
}
function sourceTurn(j:SessionJourney,story=false){
 const t=j?.turns?.at(-1),goal=t?.publicUserGoal
 const live=j?.turnActive===true&&!t?.endRecorded&&t?.endedAt===undefined
 const closed=story&&j?.turnActive===false&&t?.endRecorded===true&&Number.isFinite(t.endedAt)
 if(!j||!t||!(live||closed)||j.turns.filter(v=>v.turnId===t.turnId).length!==1||
    !named(j.sessionId)||!named(t.turnId)||!integer(j.latestSeq)||!goal||goal.sessionId!==j.sessionId||goal.turnId!==t.turnId||!integer(goal.seq)||goal.seq>j.latestSeq)return
 return {t,goal}
}
function readContext(s:SnapshotResponse,k:NoteReadScope,story=false){
 if(!s||!k||s.hostCapabilityWarning||s.panelActive!==true||s.preferences?.paused!==false||s.preferences?.factsOnly!==false||
    s.preferences?.firstRunNoticeAck!==true||!integer(s.serverNow)||!/^R12-[a-f0-9]{16}$/.test(k.build)||
    !/^[a-f0-9]{32}$/.test(k.nonce)||!/^[a-f0-9]{48}$/.test(k.ticket)||s.readOnlyLaneTicket!==k.ticket)return
 const g=s.publicGoalView,a=sourceTurn(s.journey,story)
 if(!a||!g||g.v!==1||g.build!==k.build||g.challenge!==k.nonce||g.sessionId!==s.journey.sessionId||g.latestSeq!==s.journey.latestSeq||
    !/^[a-f0-9]{32}$/.test(g.ownerEpoch)||!integer(g.remainingMs)||g.remainingMs===0||g.remainingMs>120000)return
 return {t:a.t,goal:a.goal,view:g}
}
// Generation accepts a longer *whole* public update, never an excerpt from
// a rejected block. Proofs and the public snapshot retain the old ceiling.
export function generationNoteText(x:unknown):x is string{
 return typeof x==='string'&&!!x&&safeSemanticText(x,288)===x&&!containsPrivateTargetText(x)&&!containsPrivatePlaceholder(x)
}
export function scopedSourceNote(j:SessionJourney,r:NoteRef,n:unknown):n is SourceNote{
 return scopedNote(j,r,n,admissibleSourceText)
}
// Within the 864-character full live request budget, admit
// only a complete, multi-sentence public update; never an excerpt or a proof.
export function wholeStageUpdate(x:unknown):x is string{
 if(typeof x!=='string'||x.length>1280||Array.from(x).length<=288||!/\p{Sentence_Terminal}$/u.test(x)||
   !/\p{Sentence_Terminal}\s*[\p{L}\p{N}*]/u.test(x)||safeSemanticText(x,640)!==x)return false
 return !containsPrivateTargetText(x)&&!containsPrivatePlaceholder(x)
}
// R1 only. Never use a clipped prefix as proof or extend the legacy trial protocol.
export function storyNoteText(x:unknown):x is string {
 return typeof x==='string'&&!!x&&safeSemanticText(x,x.length)===x&&!containsPrivateTargetText(x)&&!containsPrivatePlaceholder(x)
}
export function scopedStoryNote(j:SessionJourney,r:NoteRef,n:unknown):n is SourceNote{
 return scopedNote(j,r,n,storyNoteText)
}
export function scopedStageNote(j:SessionJourney,r:NoteRef,n:unknown):n is SourceNote{
 return scopedNote(j,r,n,v=>generationNoteText(v)||wholeStageUpdate(v))
}
export function scopedGenerationNote(j:SessionJourney,r:NoteRef,n:unknown):n is SourceNote{
 return scopedNote(j,r,n,generationNoteText)
}
function scopedNote(j:SessionJourney,r:NoteRef,n:unknown,admit:(x:unknown)=>boolean):n is SourceNote{
 if(!obj(n)||!exactKeys(n,kNotes)||!r||typeof r!=='object'||!named(r.unitId)||!named(r.stepId)||!integer(r.eventSeq)||!admit(n.text))return false
 const ctx=sourceTurn(j,admit===storyNoteText)
 if(!ctx)return false
 const {t,goal}=ctx
 if(n.sessionId!==j.sessionId||r.turnId!==t.turnId||n.turnId!==t.turnId||n.unitId!==r.unitId||n.stepId!==r.stepId||n.seq!==r.eventSeq||n.goalSeq!==goal.seq||
    !integer(n.stepSeq)||!integer(n.time)||n.time<t.startedAt||!integer(n.seq)||n.seq<=n.stepSeq||n.seq<=goal.seq||n.seq>j.latestSeq)return false
 if(integer(j.lastEventAt)&&n.time>j.lastEventAt)return false
 // A name or an overlapping seq range cannot identify a step: require a single owning unit.
 const us=t.units.filter(u=>u.stepIds.includes(r.stepId!))
 if(us.length!==1)return false
 const u=us[0]
 return u.unitId===r.unitId&&u.sessionId===j.sessionId&&u.turnId===t.turnId&&
   Array.isArray(u.seqRange)&&n.seq>=u.seqRange[0]&&n.seq<=u.seqRange[1]
}
function wanted(rs:readonly NoteRef[],tid:string,story=false):boolean{
 return Array.isArray(rs)&&rs.length>0&&(story||rs.length<=12)&&rs.every(r=>r&&r.turnId===tid&&named(r.unitId)&&named(r.stepId)&&integer(r.eventSeq))&&
   new Set(rs.map(r=>r.eventSeq)).size===rs.length&&new Set(rs.map(r=>r.stepId)).size===rs.length
}
/** Export only statements actually cited by an already host-validated adoption. No enumeration API in the HTTP layer. */
export function buildScopedNoteProof(s:SnapshotResponse,k:NoteReadScope,refs:readonly NoteRef[],forUnit:(uid:string)=>readonly SourceNote[],story=false):ScopedNoteProof|undefined{
 const ctx=readContext(s,k,story);if(!ctx||!wanted(refs,ctx.t.turnId,story))return
 const notes:SourceNote[]=[]
 for(const r of refs){
  const xs=forUnit(r.unitId).filter(n=>(story?scopedStoryNote:scopedSourceNote)(s.journey,r,n));if(xs.length!==1)return
  notes.push({...xs[0]})
 }
 return {v:1,sessionId:s.journey.sessionId,turnId:ctx.t.turnId,goalSeq:ctx.goal.seq,coveredSeq:s.journey.latestSeq,
   ownerEpoch:ctx.view.ownerEpoch,build:k.build,nonce:k.nonce,ticket:k.ticket,remainingMs:ctx.view.remainingMs,notes}
}
/** Pure matching, not authorization. The caller must keep its current owner/nonce read alive and invalidate immediately on revocation. */
export function matchScopedNoteProof(s:SnapshotResponse,k:NoteReadScope,refs:readonly NoteRef[],raw:unknown,story=false):SourceNote[]|undefined{
 const ctx=readContext(s,k,story);if(!ctx||!wanted(refs,ctx.t.turnId,story)||!obj(raw)||!exactKeys(raw,kProof)||
  raw.v!==1||raw.sessionId!==s.journey.sessionId||raw.turnId!==ctx.t.turnId||raw.goalSeq!==ctx.goal.seq||raw.coveredSeq!==s.journey.latestSeq||
  raw.ownerEpoch!==ctx.view.ownerEpoch||raw.build!==k.build||raw.nonce!==k.nonce||raw.ticket!==k.ticket||raw.remainingMs!==ctx.view.remainingMs||
  !Array.isArray(raw.notes)||raw.notes.length!==refs.length)return
 const notes:SourceNote[]=[]
 for(const [i,r] of refs.entries()){const n=raw.notes[i];if(!(story?scopedStoryNote:scopedSourceNote)(s.journey,r,n))return;notes.push({...n})}
 return notes
}
