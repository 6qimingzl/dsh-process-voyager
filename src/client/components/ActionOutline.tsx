import * as React from 'react'
import type {OutlineEntry} from '../../core/story/taskOutline.ts'
import type {StoryLine} from '../../core/story/reading.ts'
import {operationGroupNotice} from '../../core/story/operationRecords.ts'

export function ActionOutline({entries,en,open,note}:{
 entries:readonly OutlineEntry[]
 en:boolean
 open:(entry:OutlineEntry)=>void
 note:(line:StoryLine)=>React.ReactNode
}){
 return <ol className="dsv-action-outline" data-smart-outline="">
  {entries.map(entry=>{
   const {group,notes}=entry,first=group.members[0].call,notice=operationGroupNotice(group,en)
   return <li key={group.id} data-action-anchor={group.id}>
    <button type="button" onClick={()=>open(entry)}>
     <span dir="auto">{group.heading}{group.members.length>1?' × '+group.members.length:''}</span>
     {notice?<small>{notice}</small>:null}
     <span className="dsv-muted">#{first.seq} ›</span>
    </button>
    {notes.map((line,i)=><React.Fragment key={i}>{note(line)}</React.Fragment>)}
   </li>
  })}
 </ol>
}
