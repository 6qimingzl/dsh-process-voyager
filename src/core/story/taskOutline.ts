import type {StoryIndex} from './stages.ts'
import type {Reading,StoryLine} from './reading.ts'
import type {TurnJourney} from '../types.ts'
import {operationRecordIndex,projectStoryOperations,type OperationGroup} from './operationRecords.ts'

export interface OutlineEntry {
 group:OperationGroup
 notes:StoryLine[]
}

// Built from the authorized turn reading on every new snapshot. No independent
// prose cache or provider request. A citation can explain several operations,
// but it is displayed once, at its last cited action in this turn.
export function taskOutline(index:StoryIndex,reading:Reading,turn:TurnJourney,en:boolean,smart:boolean){
 const actions=operationRecordIndex(turn,index,en)
 if(!smart)return {index,reading,turn,actions}
 const entries:OutlineEntry[]=projectStoryOperations(index,index.byUnit.keys(),actions,{en}).map(group=>({group,notes:[]}))
 const byCall=new Map<string,OutlineEntry>(),byUnit=new Map<string,OutlineEntry[]>()
 for(const entry of entries)for(const {call} of entry.group.members){
   byCall.set(call.callId,entry)
   const list=byUnit.get(call.unitId)??[]
   if(list.at(-1)!==entry)list.push(entry)
   byUnit.set(call.unitId,list)
 }
 for(const chapter of reading.chapters)for(const line of chapter.lines){
   if(!line.sourceRefs?.length||line.origin==='fact')continue
   const last=line.sourceRefs.reduce((a,b)=>a.seq>b.seq?a:b)
   // A unit-scoped public update must not migrate to an operation
   // appended later in the same unit.
   const owner=last.callId?byCall.get(last.callId):byUnit.get(last.unitId)?.slice().reverse().find(e=>
     e.group.members.some(r=>r.call.unitId===last.unitId&&r.call.seq<=last.seq))
   if(owner)owner.notes.push(line)
 }
 return {index,reading,turn,actions,entries}
}
