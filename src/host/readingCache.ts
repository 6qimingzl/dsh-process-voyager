import type {CachedJourney,SessionJourney,SavedReading,TurnJourney} from '../core/types.ts'
import type {StoryLine} from '../core/story/reading.ts'
import {safeAuthorText} from '../core/story/authorSources.ts'

// User-facing interpretations only. No provider response, original command,
// source text, ticket, private workspace, model credential or status authority.
function copyLine(l:StoryLine,t:TurnJourney):StoryLine|undefined {
 if(l?.origin!=='model'||!['purpose','change','finding','result'].includes(l.kind)||!safeAuthorText(l.text)||
   !Number.isSafeInteger(l.seq)||!Array.isArray(l.sourceRefs)||!l.sourceRefs.length)return
 const refs=l.sourceRefs.map(r=>({unitId:r.unitId,seq:r.seq,...(r.callId?{callId:r.callId}:{})}))
 if(!refs.some(r=>r.seq===l.seq)||!refs.every(r=>{
   const u=t.units.find(v=>v.unitId===r.unitId)
   return u&&Number.isSafeInteger(r.seq)&&r.seq<=l.seq&&r.seq>=u.seqRange[0]&&r.seq<=u.seqRange[1]&&
     (!r.callId||u.tools?.some(c=>c.toolCallId===r.callId&&(c.seq===r.seq||c.resultSeq===r.seq)))
 }))return
 const line:StoryLine={origin:'model',kind:l.kind,text:l.text,seq:l.seq,unitIds:[...new Set(refs.map(r=>r.unitId))],sourceRefs:refs,
   interpretation:l.interpretation==='source-selected'?'source-selected':'model-proposal'}
 if(l.heading&&safeAuthorText(l.heading))line.heading=l.heading
 if(l.sameWorkspace===true)line.sameWorkspace=true
 if(l.closeout===true&&t.endRecorded&&t.endReason==='completed')line.closeout=true
 if(l.historyOnly===true)line.historyOnly=true
 const path=l.path
 if(path?.role==='spine')line.path={role:'spine'}
 else if(path&&['support','detour','ruled_out'].includes(path.role)&&t.units.some(u=>u.unitId===path.parentUnit&&u.seqRange[1]<l.seq))
   line.path={role:path.role,parentUnit:path.parentUnit}
 return line
}
function clean(lines:StoryLine[],t:TurnJourney){
 const out:StoryLine[]=[]
 if(Array.isArray(lines))for(const l of lines){
   try{const v=copyLine(l,t);if(v)out.push(v)}catch{/* ignore a malformed row */}
 }
 return out
}
export function rememberReading(prior:SavedReading[]|undefined,j:SessionJourney,route:string,anchor:string,lines:StoryLine[]){
 const turn=j.turns.at(-1),goalSeq=turn?.publicUserGoal?.seq
 if(!turn||!goalSeq||!anchor||!route)return prior
 const next=clean(lines,turn)
 if(!next.length)return prior
 const same=(r:SavedReading)=>r.turnId===turn.turnId&&r.route===route&&r.goalSeq===goalSeq
 const old=prior?.find(same)
 const key=(l:StoryLine)=>JSON.stringify([l.kind,l.sourceRefs])
 const keys=new Set(next.map(key))
 const kept=(old?.lines??[]).filter(l=>!keys.has(key(l))).map(l=>({...l,historyOnly:true}))
 return [...(prior??[]).filter(r=>!same(r)),{turnId:turn.turnId,goalSeq,route,anchor,through:j.latestSeq,lines:[...kept,...next]}]
}

// Validate each saved prefix while the normal DSH history replay is already
// walking it. Appending a later turn never invalidates an older turn.
export function readingReplay(cache:CachedJourney|undefined,sessionId:string){
 const rows=cache?.sessionId===sessionId&&Array.isArray(cache.readings)?cache.readings:[]
 const positions=new Set(rows.map(r=>r?.through))
 const anchors=new Map<number,string>(),sources=new Map<number,string>()
 return {
  capture(seq:unknown,anchor:()=>string|undefined,source?:()=>string|undefined){
   if(typeof seq!=='number'||!positions.has(seq))return
   const digest=anchor(),eventKey=source?.()
   if(digest)anchors.set(seq,digest)
   if(eventKey)sources.set(seq,eventKey)
  },
  restore(j:SessionJourney):SavedReading[]{
   if(j.sessionId!==sessionId)return []
   const turns=new Map(j.turns.map(t=>[t.turnId,t]))
   return rows.flatMap(r=>{
     const t=turns.get(r?.turnId)
     if(!t||!r.anchor||![anchors.get(r.through),sources.get(r.through)].includes(r.anchor)||t.publicUserGoal?.seq!==r.goalSeq||
       typeof r.route!=='string'||r.through>j.latestSeq)return []
     const lines=clean(r.lines,t).filter(l=>l.seq<=r.through)
     return lines.length?[{turnId:t.turnId,route:r.route,goalSeq:r.goalSeq,through:r.through,anchor:sources.get(r.through)??r.anchor,lines}]:[]
   })
  }
 }
}
export function mergeReadingArchive(stored:SavedReading[],verified:SavedReading[]){
 const key=(r:SavedReading)=>JSON.stringify([r.turnId,r.goalSeq,r.route])
 const versions=new Map(verified.map(r=>[key(r),r.through]))
 return [...stored.filter(r=>r&&(!versions.has(key(r))||r.through>versions.get(key(r))!)),...verified]
}
export function retainedReadings(cache:Pick<CachedJourney,'sessionId'|'readings'>|undefined,j:SessionJourney,route:string,live?:StoryLine[]){
 if(!route||!cache||cache.sessionId!==j.sessionId||!cache.readings?.length)return
 const turns=new Map(j.turns.map(t=>[t.turnId,t]))
 return cache.readings.flatMap(r=>{
   const t=turns.get(r.turnId)
   if(!t?.units.length||r.route!==route||t.publicUserGoal?.seq!==r.goalSeq||r.through>j.latestSeq)return []
   const latest=t===j.turns.at(-1)
   const current=latest&&live?.length?new Set(live.map(l=>JSON.stringify([l.kind,l.sourceRefs]))):undefined
   const lines=r.lines.filter(l=>!current?.has(JSON.stringify([l.kind,l.sourceRefs])))
      .map(l=>r.through<t.units.at(-1)!.seqRange[1]&&!l.closeout?{...l,historyOnly:true}:l)
   return lines.length?[{turnId:t.turnId,lines}]:[]
 })
}
