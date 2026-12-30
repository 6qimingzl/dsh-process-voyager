import type {CachedJourney,SessionJourney,SavedReading,TurnJourney} from '../core/types.ts'
import {readingIdentity,revisionRemainder,type StoryLine} from '../core/story/reading.ts'
import {safeAuthorText} from '../core/story/authorSources.ts'

// User-facing interpretations only. No provider response, original command,
// source text, ticket, private workspace, model credential or status authority.
function turnIndex(t:TurnJourney){
 type Unit=TurnJourney['units'][number]
 const units=new Map<string,Unit|null>()
 const calls=new Map<string,{unit:Unit;call:NonNullable<Unit['tools']>[number]}|null>()
 for(const unit of t.units){
   units.set(unit.unitId,units.has(unit.unitId)?null:unit)
   for(const call of unit.tools??[])
     calls.set(call.toolCallId,calls.has(call.toolCallId)?null:{unit,call})
 }
 return {units,calls,completed:t.endRecorded&&t.endReason==='completed'}
}
function copyLine(l:StoryLine,t:ReturnType<typeof turnIndex>):StoryLine|undefined {
 if(l?.origin!=='model'||!['purpose','change','finding','result'].includes(l.kind)||!safeAuthorText(l.text)||
   !Number.isSafeInteger(l.seq)||!Array.isArray(l.sourceRefs)||!l.sourceRefs.length)return
 const refs=l.sourceRefs.map(r=>({unitId:r.unitId,seq:r.seq,...(r.callId?{callId:r.callId}:{})}))
 if(!refs.some(r=>r.seq===l.seq)||!refs.every(r=>{
   const u=t.units.get(r.unitId),entry=r.callId?t.calls.get(r.callId):undefined
   return u&&Number.isSafeInteger(r.seq)&&r.seq<=l.seq&&r.seq>=u.seqRange[0]&&r.seq<=u.seqRange[1]&&
     (!r.callId||entry?.unit===u&&(entry.call.seq===r.seq||entry.call.resultSeq===r.seq))
 }))return
 const line:StoryLine={origin:'model',kind:l.kind,text:l.text,seq:l.seq,unitIds:[...new Set(refs.map(r=>r.unitId))],sourceRefs:refs,
   interpretation:l.interpretation==='source-selected'?'source-selected':'model-proposal'}
 if(l.archiveRevision!==undefined&&Number.isSafeInteger(l.archiveRevision)&&l.archiveRevision>0)line.archiveRevision=l.archiveRevision
 if(l.focusSeq!==undefined&&refs.some(r=>r.seq===l.focusSeq))line.focusSeq=l.focusSeq
 if(l.heading&&safeAuthorText(l.heading))line.heading=l.heading
 if(l.sameWorkspace===true)line.sameWorkspace=true
 if(l.closeout===true&&t.completed)line.closeout=true
 if(l.historyOnly===true)line.historyOnly=true
 const path=l.path
 if(path?.role==='spine')line.path={role:'spine'}
 else if(path&&['support','detour','ruled_out'].includes(path.role)&&(path.parentUnit===undefined||(t.units.get(path.parentUnit)?.seqRange[1]??Infinity)<(line.focusSeq??l.seq)))
   line.path={role:path.role,parentUnit:path.parentUnit}
 return line
}
function clean(lines:StoryLine[],t:TurnJourney){
 const out:StoryLine[]=[],index=turnIndex(t)
 if(Array.isArray(lines))for(const l of lines){
   try{const v=copyLine(l,index);if(v)out.push(v)}catch{/* ignore a malformed row */}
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
 // A route's last write never advances revisions of the lines it inherited.
 let revision=0
 for(const row of prior??[])if(row.turnId===turn.turnId&&row.goalSeq===goalSeq)
   for(const line of row.lines)revision=Math.max(revision,line.archiveRevision??0)
 for(const line of next)line.archiveRevision=revision+1
 const kept=revisionRemainder(old?.lines??[],next).map(l=>({...l,historyOnly:true}))
 return [...(prior??[]).filter(r=>!same(r)),{turnId:turn.turnId,goalSeq,route,anchor,through:j.latestSeq,lines:[...kept,...next]}]
}

// Validate each saved prefix while the normal DSH history replay is already
// walking it. Appending a later turn never invalidates an older turn.
export function readingReplay(cache:CachedJourney|undefined,sessionId:string){
 const rows=cache?.sessionId===sessionId&&Array.isArray(cache.readings)?cache.readings.filter(r=>
   r&&typeof r.route==='string'&&r.route.length>0&&Number.isSafeInteger(r.through)&&r.through>0&&Array.isArray(r.lines)):[]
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
// Display only. The caller supplies replay-verified rows from the owner
// runtime, never raw disk rows. Route remains provenance for generation and
// audit, not a selector for local history. The batch order breaks legacy ties.
export function retainedReadings(cache:Pick<CachedJourney,'sessionId'|'readings'>|undefined,j:SessionJourney){
 if(!cache||cache.sessionId!==j.sessionId||!cache.readings?.length)return
 const turns=new Map(j.turns.map(t=>[t.turnId,t]))
 const groups=new Map<string,SavedReading[]>()
 for(const row of cache.readings){
   const t=turns.get(row.turnId)
   if(!t?.units.length||t.publicUserGoal?.seq!==row.goalSeq||row.through>j.latestSeq||!row.lines.length)continue
   const group=groups.get(row.turnId)
   if(group)group.push(row)
   else groups.set(row.turnId,[row])
 }
 return [...groups].map(([turnId,rows])=>{
   const last=turns.get(turnId)!.units.at(-1)!.seqRange[1]
   rows.reverse().sort((a,b)=>b.through-a.through)
   // One producer has already reconciled its own revisions on write.
   // Across producers compare *line* revisions, retaining a source's siblings
   // even when only one of them has been revised since the original batch.
   const lines:StoryLine[]=[]
   const families=new Map<string,{line:StoryLine;version:number;row:number}[]>()
   rows.forEach((row,i)=>{
     for(const l of row.lines){
       const line=i>0||(row.through<last&&!l.closeout)?{...l,historyOnly:true}:l
       if(rows.length===1){lines.push(line);continue}
       const key=readingIdentity(line),family=families.get(key)??[]
       family.push({line,version:l.archiveRevision??0,row:i})
       families.set(key,family)
     }
   })
   for(const family of families.values()){
     family.sort((a,b)=>b.version-a.version||a.row-b.row)
     const sources=new Set<number>(),siblings=new Set<number>()
     for(const {row} of family){
       if(sources.has(row))siblings.add(row)
       sources.add(row)
     }
     const winner=family[0].row,selected=new Map<string,number>()
     for(const {line,row} of family){
       if(row!==winner&&!siblings.has(row))continue
       const subject=line.heading||line.text
       if(!selected.has(subject))selected.set(subject,row)
       if(selected.get(subject)===row)lines.push(line)
     }
   }
   return {turnId,lines}
 })
}
